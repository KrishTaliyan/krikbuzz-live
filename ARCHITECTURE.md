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
into separate modules. Scaling to more than one process is covered in section 6.

## 2. Responsibilities

| Part | Responsibility |
| --- | --- |
| `client/` | Rendering, user input, keeping a WebSocket open, remembering the last ball `seq` it saw |
| `server/src/routes` | Map URLs to controllers |
| `server/src/controllers` | Read the request, call a service, send the response. No business logic |
| `server/src/services` | Business logic: auth, scoring, predictions, chat, AI calls |
| `server/src/models` | Mongoose schemas and the indexes that enforce data rules |
| `server/src/middleware` | Cross-cutting concerns: errors, authentication, validation |
| `server/src/simulator` | Generates deliveries for the `demo` match _(planned)_ |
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
| `balls` | _planned (M2)_ | unique `(matchId, seq)` |
| `predictions` | _planned (M4)_ | unique `(matchId, userId, innings, over)` |
| `chatmessages` | _planned (M5)_ | `(matchId, createdAt)` |

`ensureIndexes()` builds every model's indexes at startup, before the server accepts traffic, so the
database-level rules hold from the first request.

## 6. Real-time delivery and reconnect replay _(planned)_

## 7. Scaling strategy _(planned)_

## 8. Security considerations

- Secrets (`MONGODB_URI`, `JWT_SECRET`, AI keys) live only in environment variables; `.env` files
  are git-ignored and only `.env.example` templates are committed.
- `helmet` sets standard security headers; CORS only allows the configured frontend origins.
- Every request body is validated with Zod before it reaches a controller; unknown fields are dropped.
- Roles are enforced only on the server (see section 4).
- React escapes all rendered text, so user-supplied names cannot inject HTML.
- Known gap: there is no login attempt throttling yet. It must not block the challenge's load test,
  which may sign up many users from one IP, so it will be keyed by email and count failures only.

## 9. Technical trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| One Node process for API + WebSocket + simulator | Simple to deploy and reason about | A single instance is a single point of failure until G1 (Redis) is added |
| Node's built-in `--env-file` instead of `dotenv` | One fewer dependency | Requires Node 22+ |
| `mongodb-memory-server` for tests | Tests run anywhere without a shared database and never touch real data | First run downloads a MongoDB binary |
| Role looked up from MongoDB on every authenticated request | Role changes and deletions apply instantly; the token never carries authority | One indexed `findById` per request |
| JWT in `localStorage` (not an httpOnly cookie) | Matches the required bearer-token contract; no CSRF exposure | A successful XSS could read the token. Mitigated by React's escaping and no raw HTML rendering |
| React Router 7.18 instead of 8.x | v8 requires Node ≥ 22.22; v7 is stable and has the same declarative API | Not on the newest major |
