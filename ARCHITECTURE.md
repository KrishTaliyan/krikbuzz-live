# Krikbuzz Live — Architecture

This document describes how Krikbuzz Live is built and why. It is updated as each milestone lands;
sections for features that are not built yet are marked _planned_.

## 1. System overview

```mermaid
flowchart LR
    subgraph Browser["Fan's browser (React, Vercel)"]
        UI[Match centre UI]
    end

    subgraph Server["Node.js server (Express 5 + ws)"]
        API[REST API<br/>/api/*]
        WS[WebSocket hub<br/>/ws]
        SIM[Ball simulator<br/>match 'demo']
        AI[AI services<br/>commentary · ask · moderation]
    end

    DB[(MongoDB Atlas<br/>users · balls · predictions · chat)]
    LLM[[LLM provider<br/>Gemini / Groq]]

    UI -- HTTPS JSON --> API
    UI <-- WSS live events --> WS
    SIM -- 1. store ball --> DB
    SIM -- 2. publish ball --> WS
    API --> DB
    WS -- replay missed balls --> DB
    AI --> LLM
    AI --> DB
```

The REST API, WebSocket hub and simulator run in **one Node.js process** that shares one HTTP
server and port. That keeps deployment simple (one persistent service) while the code stays split
into separate modules. Scaling to more than one process is covered in section 8.

## 2. Responsibilities

| Part | Responsibility |
| --- | --- |
| `client/` | Rendering, user input, keeping a WebSocket open, remembering the last ball `seq` it saw |
| `server/src/routes` | Map URLs to controllers |
| `server/src/controllers` | Read the request, call a service, send the response. No business logic |
| `server/src/services` | Business logic: auth, scoring, predictions, chat, AI calls |
| `server/src/models` | Mongoose schemas and the indexes that enforce data rules |
| `server/src/middleware` | Cross-cutting concerns: errors, authentication, validation |
| `server/src/simulator` | Generates, stores and announces deliveries for the `demo` match |
| `server/src/websocket` | Connection registry, fan-out and reconnect replay _(planned)_ |

## 3. Request handling (implemented)

- `src/app.js` builds the Express app; `src/index.js` connects to MongoDB, then starts the HTTP
  server. Keeping them apart lets the tests call routes with Supertest without opening a port.
- Express 5 forwards errors thrown inside async handlers to the error handler automatically, so
  handlers do not need `try/catch`.
- Services throw `HttpError(status, message)`; `middleware/errorHandler.js` turns it into
  `{ "error": "..." }` with the right status. Unexpected errors become a generic 500 so internal
  details (stack traces, database messages) never reach clients.
- Request bodies are limited to 10 KB and must be valid JSON (malformed JSON → 400).
- All configuration is read from environment variables in `config/env.js`; the server refuses to
  start if `MONGODB_URI` or `JWT_SECRET` is missing.

## 4. Authentication and roles (implemented)

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant D as MongoDB
    C->>A: POST /api/auth/login {email, password}
    A->>D: find user by email (+passwordHash)
    A->>A: bcrypt.compare(password, hash)
    A-->>C: { token: JWT{sub: userId}, user }
    C->>A: GET /api/... Authorization: Bearer <token>
    A->>A: jwt.verify (HS256 only, checks expiry)
    A->>D: load user by id → current role
    A-->>C: 200, or 401 / 403
```

- **Passwords** are hashed with bcrypt (cost 10). Passwords longer than 72 bytes are rejected because
  bcrypt would silently ignore everything after byte 72.
- **The token carries only the user id** (`sub`). `requireAuth` loads the user from MongoDB on every
  request, so the role always comes from the database, a demoted or deleted user loses access
  immediately, and no client-side value can grant a role.
- **Nobody can sign up as admin.** The signup validator strips unknown fields such as `role`, and the
  service hard-codes `role: 'fan'`. The only admin is the demo admin, upserted at startup from
  environment variables (`services/demoUsers.service.js`).
- `requireRole('admin')` runs after `requireAuth` and answers **401** for anonymous requests and
  **403** for logged-in users without the role.
- Login gives the same error for an unknown email and a wrong password, so the API does not reveal
  which emails are registered.
- The JWT algorithm is pinned to HS256 when verifying, which rejects forged `alg: none` tokens.

On the client, `AuthContext` keeps `{ user, token }`, stores the token in `localStorage` and calls
`GET /api/auth/me` on page load to restore the session. `RequireAuth` redirects visitors to `/login`
and brings them back afterwards. It only improves the experience: the server still checks every
protected request.

## 5. Data model

| Collection | Fields | Indexes and rules |
| --- | --- | --- |
| `users` | `name`, `email`, `passwordHash` (never selected by default), `role` (`fan` \| `admin`), timestamps | **unique** `email` (stored lower-case), so two concurrent signups with the same email cannot both succeed |
| `balls` | `matchId`, `seq`, `game`, `innings`, `over` (0-based), `ball` (1–6), `battingTeam`, `bowlingTeam`, `batter`, `nonStriker`, `bowler`, `runs` (off the bat), `extras`, `extraType` (`wide` \| `noball` \| `bye` \| `legbye` \| null), `wicket`, `wicketType`, `dismissedBatter`, `freeHit`, `scoreAfter` {runs, wickets, legalBalls, overs, runRate}, `commentary`, `createdAt` | **unique** `(matchId, seq)`: the database refuses a reused seq; `(matchId, game, seq)` for loading one game in order |
| `predictions` | _planned (M4)_ | unique `(matchId, userId, innings, over)` |
| `chatmessages` | _planned (M5)_ | `(matchId, createdAt)` |

`ensureIndexes()` builds every model's indexes at startup, before the server accepts traffic, so the
database-level rules hold from the first request.

## 6. Ball simulator and scoreboard (implemented)

```mermaid
flowchart LR
    T[Timer every 2.5 s] --> Q[One queue]
    A[Admin POST /simulate] --> Q
    Q --> N[describeNextDelivery<br/>who bats, who bowls, over.ball]
    N --> G[generateOutcome<br/>random runs / extras / wicket]
    G --> C[applyBall on a copy<br/>→ scoreAfter]
    C --> S[(1. Ball.create)]
    S --> E[2. emit 'ball']
    E --> WS[WebSocket hub, AI commentary]
```

**The scoreboard is never stored.** `services/scoreboard.service.js` is a small rules engine:
`applyBall(scoreboard, ball)` applies one delivery, and `buildScoreboard(balls)` replays a game's
stored balls through it in seq order. The API and the simulator use the same functions, so the score
on screen, the score in the database and the simulator's idea of "who bats next" cannot disagree.

Cricket rules it implements (each covered by a unit test with hand-checked numbers):

- Wides and no-balls are not legal deliveries: they add to the total but not to the over count.
  Overs and run rate use legal balls only (`overs = floor(legal / 6) + "." + legal % 6`,
  `runRate = runs × 6 / legal`).
- Team total = runs off the bat + all extras. Batters get only runs off the bat; a no-ball counts as
  a ball faced, a wide does not. Bowlers are charged for wides and no-balls but not byes or leg byes;
  run outs are not credited to the bowler.
- Strike changes on odd runs actually run and at the end of every over. A free hit follows a no-ball
  (and survives a wide); no wicket can fall on it.
- Five bowlers rotate, so each bowls 4 overs and nobody bowls two in a row.
- An innings ends at 10 wickets or 20 overs; the chase ends as soon as the target is passed.
  The result is "won by N wickets", "won by N runs" or "Match tied".

**The simulator** (`simulator/matchSimulator.js`) guarantees:

1. **Store before announce.** A ball is emitted only after `Ball.create` succeeds, so anything a fan
   has seen can always be replayed from MongoDB.
2. **One writer, strictly ordered seq.** The timer and the admin endpoint push ticks onto one promise
   queue, so ticks never overlap and seq goes 1, 2, 3… with no gaps or repeats. The unique
   `(matchId, seq)` index is the last line of defence.
3. **Failure-safe.** The next state is calculated on a copy; if saving fails, nothing advances and the
   next tick retries the same seq.
4. **Restart-safe.** On startup it reloads the latest game's balls and rebuilds the scoreboard, so a
   crash or redeploy continues the same match (tested by hard-killing the server).
5. **At least one ball every 3 s.** The interval is 2.5 s and the time a tick takes is subtracted
   from the wait, so gaps stay near 2.5 s instead of drifting.
6. **Loops forever.** When a game ends the next tick starts game N+1 (teams alternate batting first).
   `seq` keeps increasing across games.

**Storage is bounded.** At one ball every 2.5 s the demo produces about 35,000 balls a day. Running
until 31 Jan would outgrow MongoDB Atlas's 512 MB free tier, so when game N+1 starts the simulator
deletes games older than N. At most about two games (~520 balls) are stored at any time. A fan who
reconnects after more than a full game away receives every ball that is still available.

## 7. Real-time delivery and reconnect replay _(planned)_

## 8. Scaling strategy _(planned)_

## 9. Security considerations

- Secrets (`MONGODB_URI`, `JWT_SECRET`, AI keys) live only in environment variables; `.env` files
  are git-ignored and only `.env.example` templates are committed.
- `helmet` sets standard security headers; CORS only allows the configured frontend origins.
- Every request body is validated with Zod before it reaches a controller; unknown fields are dropped.
- Roles are enforced only on the server (see section 4).
- React escapes all rendered text, so user-supplied names cannot inject HTML.
- Known gap: there is no login attempt throttling yet. It must not block the challenge's load test,
  which may sign up many users from one IP, so it will be keyed by email and count failures only.

## 10. Technical trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| One Node process for API + WebSocket + simulator | Simple to deploy and reason about | A single instance is a single point of failure until G1 (Redis) is added |
| Node's built-in `--env-file` instead of `dotenv` | One fewer dependency | Requires Node 22+ |
| `mongodb-memory-server` for tests | Tests run anywhere without a shared database and never touch real data | First run downloads a MongoDB binary |
| Role looked up from MongoDB on every authenticated request | Role changes and deletions apply instantly; the token never carries authority | One indexed `findById` per request |
| JWT in `localStorage` (not an httpOnly cookie) | Matches the required bearer-token contract; no CSRF exposure | A successful XSS could read the token. Mitigated by React's escaping and no raw HTML rendering |
| React Router 7.18 instead of 8.x | v8 requires Node ≥ 22.22; v7 is stable and has the same declarative API | Not on the newest major |
| Scoreboard rebuilt from balls instead of stored totals | One source of truth; impossible for totals to drift from the deliveries | Replays up to ~260 balls per request (well under a millisecond of work) |
| `scoreAfter` snapshot stored on each ball | Any single ball, live or replayed, carries the current score, so clients never need the full history | Small duplication, written once by the same rules engine |
| Keep only the current and previous game | Storage stays bounded on the 512 MB Atlas free tier, and replay responses stay small | A fan away for more than a full game (~11 min) cannot replay the oldest balls |
| Teams and players defined in code (`demoMatch.js`), not a `matches` collection | Only one always-live match is required | Adding real fixtures later would need a collection and an admin API |
