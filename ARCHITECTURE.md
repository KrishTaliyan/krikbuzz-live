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
        AI[AI services<br/>moderation · commentary · ask]
        SC[Prediction scorer]
    end

    DB[(MongoDB Atlas<br/>users · balls · predictions · chat)]
    LLM[[LLM provider<br/>any OpenAI-compatible API]]

    UI -- HTTPS JSON --> API
    UI <-- WSS live events --> WS
    SIM -- 1. store ball --> DB
    SIM -- 2. publish ball --> WS
    SIM -- ball event --> SC
    SC -- score overs, leaderboard --> DB
    SC -- leaderboard --> WS
    API --> DB
    WS -- replay missed balls --> DB
    SIM -- ball event --> AI
    AI --> LLM
    AI -- facts, lines on balls --> DB
    AI -- commentary --> WS
```

The REST API, WebSocket hub and simulator run in **one Node.js process** that shares one HTTP
server and port. That keeps deployment simple (one persistent service) while the code stays split
into separate modules. It can also run as several instances that share events through Redis (section 7).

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
| `server/src/websocket` | Connection registry, fan-out and reconnect replay |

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
| `balls` | `matchId`, `seq`, `game`, `innings`, `over` (0-based), `ball` (1–6), `battingTeam`, `bowlingTeam`, `batter`, `nonStriker`, `bowler`, `runs` (off the bat), `extras`, `extraType` (`wide` \| `noball` \| `bye` \| `legbye` \| null), `wicket`, `wicketType`, `dismissedBatter`, `freeHit`, `scoreAfter` {runs, wickets, legalBalls, overs, runRate, target, batters at the crease (striker first), bowler figures}, `commentary` (the line under the ball, only after it passed its checks; null until then), `commentarySource` (`ai` \| `template` \| null: an AI line may replace a template line, never the reverse), `createdAt` | **unique** `(matchId, seq)`: the database refuses a reused seq; `(matchId, game, seq)` for loading one game in order |
| `predictions` | `matchId`, `userId`, `game` (set by the server), `innings`, `over` (0-based, like balls), `bucket` (`0-5` \| `6-10` \| `11+`), `status` (`pending` \| `scored` \| `void`), and, written only by the scorer: `points`, `actualRuns`, `actualBucket`, `scoredAt`; `createdAt` | **unique** `(matchId, userId, game, innings, over)`: one prediction per fan per over even under concurrent requests; `(matchId, status)` for the scorer and the leaderboard; TTL on `createdAt` (7 days) |
| `alertsubscriptions` | `matchId`, `userId`, `endpoint` (the browser's push service URL), `keys` {`p256dh`, `auth`}, `lastAlertAt`, timestamps | **unique** `(matchId, endpoint)`: one subscription per device; `(matchId, lastAlertAt)` to find devices due an alert; `userId` for the 5-device limit; TTL on `updatedAt` (30 days, renewed on every visit) |
| `inningssummaries` | `matchId`, `game`, `innings`, `battingTeam`, `score`, `headline`, `highlights` (exactly 3: `text` and the `facts` it was built from), `source` (`ai` \| `template`: an AI summary may replace ours, never the reverse), `createdAt` | **unique** `(matchId, game, innings)`: one per innings; TTL on `createdAt` (2 days) |
| `chatmessages` | `matchId`, `userId`, `userName` (at the time of posting), `text` (≤ 280), `status` (`visible` \| `held` \| `rejected` \| `expired`), `moderation` {`source`: `blocklist` \| `ai`, `category`}, `createdAt` | `(matchId, status, createdAt)` for chat history; `(status, createdAt)` for the held-message retry; TTL on `createdAt` (3 days) |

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
   next tick retries the same seq. If a save actually succeeded but its reply was lost (a network drop
   during database maintenance), the retry hits the unique index; the simulator then reloads from
   MongoDB and announces the stored ball it never announced, so live fans do not skip it.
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

MongoDB returns a large result in batches, so a replay that starts in the oldest stored game can
overlap the moment that game is deleted. Stored seqs are always contiguous, so a gap inside one read
can only mean this happened; `getBallsSince` then returns only the unbroken run up to the newest ball
(exactly what the same request a moment later would return). The soak test found this case.

## 7. Real-time delivery and reconnect replay (implemented)

`websocket/matchHub.js` shares the HTTP server's port: `GET /ws?matchId=demo&since=<seq>` upgrades
to a WebSocket. Each match has a "room" (a `Set` of connections). When the simulator emits a ball,
the hub serialises it **once** and writes the same string to every socket in the room.

Messages from server to client:

| `type` | When | Fields |
| --- | --- | --- |
| `ball` | Every delivery (replayed or live) | the full ball, including the integer `seq` |
| `replay_complete` | After the missed balls have been sent | `replayed` (how many), `lastSeq` |
| `presence` | At most every 2 s when the audience changes | `watching` (connected fans) |

Only `ball` messages carry a `seq` field, so a client that orders messages by `seq` cannot be
confused by other message types.

### How a reconnecting fan gets every missed ball

The client remembers the `seq` of the last ball it received and reconnects with `since=<that seq>`.

```mermaid
sequenceDiagram
    participant F as Fan (since=100)
    participant H as Hub
    participant D as MongoDB
    participant S as Simulator
    F->>H: connect /ws?matchId=demo&since=100
    H->>H: 1. register fan, replaying = true
    H->>D: 2. find balls seq > 100, sorted
    S-->>H: ball 106 (saved, then emitted)
    H->>H: buffer ball 106 for this fan
    D-->>H: balls 101…106
    H->>F: 3. send 101…106 (lastSentSeq = 106)
    H->>H: 4. drain buffer: 106 ≤ lastSentSeq → skipped
    H->>F: replay_complete
    H->>H: 5. replaying = false
    S-->>H: ball 107
    H->>F: 107 (live)
```

1. **Register first.** The fan joins the room *before* the database is read, so live balls start
   collecting in that fan's buffer straight away.
2. **Read the database.** Load every stored ball with `seq > since`, ascending.
3. **Send the replay** in order.
4. **Drain the buffer**, skipping any `seq ≤ lastSentSeq` (the ball was already in the replay).
5. **Go live.** Steps 4 and 5 run with no `await` in between, so no ball can slip in between
   draining and switching.

**Why this can't miss a ball:** the simulator saves a ball *before* it emits it. A ball emitted
before step 1 is already in MongoDB when step 2 runs; a ball emitted after step 1 is in the buffer.
Every ball is in at least one of them. **Why there are no duplicates or reordering:** each connection
tracks `lastSentSeq` and never sends a `seq` at or below it. Seq is assigned by a single writer in
strictly increasing order, so "greater than the last one sent" is enough.

The naive approach of querying the database and then subscribing loses any ball that arrives between
the two. Tests cover both overlap cases: balls arriving before the query runs (in both the buffer and
the result, so they must be deduplicated) and after it ran (only in the buffer, so they must be
drained). Breaking the dedupe, the buffering or the register-first order each makes a test fail.

### On the fan's device

`client/src/hooks/useLiveMatch.js` runs the live connection. It is opened once by `layouts/MatchLayout.jsx`, which wraps every page of the match (live score, predictions, leaderboard, fan zone), so moving between those pages keeps the same connection and loses no balls:

1. **Load over HTTP.** `GET /api/matches/:id` returns the match, the full scoreboard and the last 12
   balls. The newest ball's `seq` becomes `lastSeq`.
2. **Open the WebSocket with `since=lastSeq`**, so the server sends anything bowled between the HTTP
   response and the socket opening. Each `ball` with `seq ≤ lastSeq` is ignored, so a ball is never
   applied twice, even if a message is repeated.
3. **Update from each ball alone.** Every ball carries a `scoreAfter` snapshot (score, overs, run
   rate, target, batters, bowler), so the screen never needs to replay history or re-request the
   score. The full scorecard is re-fetched only when an innings or game changes, or when the fan
   opens the Scorecard tab.
4. **Reconnect by itself.** On close it retries after 1 s, 2 s, 4 s… up to 10 s, each multiplied by a
   random factor between 0.5 and 1 so that thousands of fans who dropped together do not reconnect
   together. It waits for the browser's `online` event when the device is offline, and reconnects
   straight away when a suspended phone tab becomes visible again. Every attempt uses the latest
   `lastSeq`, and after the replay the screen shows "Back online · caught up on N missed balls" and
   a "While you were away" section (`components/match/MissedBalls.jsx`): every missed ball as a
   chip, the latest six in words, and the score before and after. It is built from the balls the
   replay just delivered (the replay's `lastSeq` and count), so it needs nothing extra from the server.
5. **Celebrate only live moments.** FOUR/SIX/WICKET animations and screen-reader announcements fire
   only for balls with `seq` after the replay's `lastSeq`, never for balls caught up after a reconnect.
6. **Pause in the background.** A tab that has been in the background for a minute closes its
   connection (the badge says "Paused"), and so does a tab opened in the background. A connected tab
   costs the server about 1.5 MB of outbound traffic an hour (a ~780-byte ball message every 2.5 s,
   which includes the ball's template line, plus the AI line when it arrives), which counts against Render's 5 GB monthly allowance, and it counts as
   a viewer for the AI commentary budget. Coming back reconnects at once with the last seq: the replay
   fills the gap, and chat, the leaderboard and predictions reload as after any reconnect. A short
   switch to another tab (under a minute) changes nothing.
7. **Open offline.** A service worker (`client/src/serviceWorker.js`, written to `/sw.js` at build
   time with the list of that build's files) keeps the app's files on the device and saves the last
   copy of the public match data (`GET /api/matches` and `/api/matches/:id`; nothing sent with a
   login token). Live data always comes from the network first; the saved copy is used only when
   the server cannot be reached, and it is marked with the time it was saved, so the screen says
   "No connection. Showing the scorecard saved on this device at 21:42" instead of passing old data
   off as live. A saved copy never replaces a newer scoreboard already on screen. When the
   connection comes back, the socket replays every ball since the saved one and the full scorecard
   is fetched again. Each deploy installs a new service worker, which downloads the new files and
   deletes the old ones; the app is also installable (manifest and icons).
8. **Match insights, worked out on the device.** The score chart reads the current game's balls once
   from the existing `GET /balls?since=` endpoint (`hooks/useGameBalls.js`) and then adds live balls,
   so it never needs a new API and always matches the scorecard. The win predictor
   (`utils/winPredictor.js`) is a small formula on each ball's `scoreAfter`, not an AI call: expected
   runs still to come from balls left and wickets in hand, and a logistic curve of that against the
   runs needed. Its six numbers were fitted to 1,500 games played by the server's own simulator
   (about 110,000 match states); on those games, when it says 70–80% the batting side won 75% of the
   time. It costs the server nothing, because every fan's device works it out from the ball it
   already has. Audio commentary uses the browser's own speech, also at no server or AI cost.

### Wicket alerts (Web Push)

A fan who is logged in can turn on wicket alerts on the match screen. The browser asks for
permission, subscribes at its own push service (Google's for Chrome, Mozilla's for Firefox,
Microsoft's for Edge, Apple's for Safari) with the server's public key, and the app sends that
subscription to `POST /api/matches/:id/alerts`.

```mermaid
sequenceDiagram
    participant Sim as Simulator
    participant Alerts as AlertService
    participant DB as MongoDB
    participant Push as Browser push service
    participant SW as Service worker (phone)
    Sim->>Alerts: 'ball' event (already stored)
    Alerts->>Alerts: wicket? otherwise stop
    Alerts->>DB: devices for this match not alerted in the last 10 min
    Alerts->>DB: mark them alerted now
    Alerts->>Push: encrypted alert, signed with the private key (20 at a time)
    Push->>SW: push event, even with the app closed
    SW->>SW: show "WICKET · Team 30/1 (3.4 ov)"
```

- **Not too often.** At most one alert per device every 10 minutes
  (`WICKET_ALERT_MIN_GAP_MS`). Devices are marked before the send, so two wickets on consecutive
  balls can never both get through. Each alert has the same tag, so a newer one replaces an older
  one still on screen.
- **Off the match's path.** Alerts listen to the same event as the WebSocket hub, after the ball is
  stored, and work through a queue of their own. A slow or failing push service never delays a ball
  and never throws into the match loop.
- **Cleanup.** A push service answering 404 or 410 means the subscription is gone (the fan
  unsubscribed in browser settings, or reinstalled); it is deleted. Every visit renews the
  subscription, and those not renewed for 30 days expire.
- **Safe to receive.** The server only accepts endpoints at the known push services, so a fan cannot
  make it send requests to another address. Up to 5 devices per fan. Removing a subscription needs
  the fan's own token.
- **Cost.** One small encrypted request (a few kilobytes, an estimate, not measured) per device per
  alert, and with the 10-minute gap at most six alerts an hour, so even 1,000 subscribed devices
  cost only a few MB of Render's bandwidth an hour. The keys live only in environment variables;
  without them the feature is off and the app does not offer it.
- **iPhone.** Safari only allows Web Push for apps added to the Home Screen, so on an iPhone the
  card explains that step instead of a button that cannot work.

### Several instances (G1)

```mermaid
flowchart LR
    SIM[Simulator] -- 1. store ball --> DB[(MongoDB)]
    subgraph A["Instance A (bowls)"]
        SIM -- "2. ball" --> HA[Hub A]
        SIM -- "2. ball" --> RA[Relay A]
    end
    RA -- 3. publish --> R[(Redis pub/sub)]
    subgraph B["Instance B (serves fans)"]
        RB[Relay B] -- 'remote_ball' --> HB[Hub B]
    end
    R --> RB
    RB -. skipped seq, or Redis down .-> DB
    HA --> FA[Fans on A]
    HB --> FB[Fans on B]
```

`services/matchRelay.js` carries balls, and every other fan message (chat, reactions, leaderboard,
commentary, summaries), between instances. It works in both directions, so chat posted on B reaches A.

- **Redis carries the news, MongoDB is the truth.** Redis pub/sub keeps nothing: a message sent while an
  instance is disconnected is gone. Every ball is stored before it is announced, so an instance that
  sees a skipped `seq`, gets its subscription back, or hears nothing for 4 s reads the missing balls
  from MongoDB. While Redis is down it asks once a second. Local fans never wait for Redis.
- **Work is done once.** What arrives from Redis is emitted as `remote_ball` / `remote_broadcast`, which
  only the hub listens to. Prediction scoring, wicket alerts, AI commentary and summaries listen to
  `ball`, so they run only on the instance that bowled it.
- **Any instance can serve any fan.** Replay reads MongoDB, so a fan can leave A with `seq` 40 and
  continue on B from 41. The client picks a server at random (`VITE_WS_URLS`) and tries the next one
  when a connection fails.
- **Audience.** Instances share their fan counts (on change, and every 10 s); one that stops reporting
  is forgotten after 30 s. The total decides whether AI commentary runs.
- **What an outage does cost:** chat and reactions sent while Redis is down reach only fans on the
  sender's instance until they reload; chat is stored, so it is in the history.
- **Not shared yet:** the chat, Ask, reaction and login limits are counted per instance, so with two a
  fan could use both and get twice the limit. A counter in Redis is the fix. Only one instance may
  bowl; if it stops, the match pauses until it restarts (section 11 describes a lease).

### Protecting the server

- **Slow consumers.** If more than 1 MB is waiting unsent in a fan's socket, the hub disconnects that
  fan (close code 1013) instead of holding ever more memory. The fan's app reconnects with its last
  seq and the replay fills the gap, so nothing is lost and one bad connection cannot slow down
  everyone else. The same applies if more than 2,000 live balls pile up during a replay.
- **A failed replay never goes live with a hole.** If the database read fails, the socket is closed
  with code 1011 and the client retries.
- **Dead connections.** A ping every 30 s; sockets that did not answer the previous ping are
  terminated and removed from the room (phones that lose signal often never send a close frame).
- **Input.** Clients never need to send data; incoming frames are capped at 4 KB. `matchId` and
  `since` are validated during the upgrade (400/404 before any WebSocket is created).

### Measured

`npm run loadtest` (in `server/`) mirrors the challenge's test: 50 fans connect, every fan must get
every ball in order, then 10 fans drop off, miss balls and must catch up exactly. Locally:
server → fan p95 **13 ms**, fan-out spread max **9 ms**, max gap between balls **2.5 s**, all
reconnecting fans caught up with no gaps or duplicates.

Against the **live** backend, the same test runs from a GitHub datacenter (the manual "Live check"
workflow, `.github/workflows/live-check.yml`). On 26 Dec: 50 fans connected in 1.4 s, every fan got
every ball in order, server → fan p50 **165 ms** (p95 180 ms, max 371 ms), fan-out spread max
**206 ms**, and the 10 reconnecting fans caught up exactly. Run from a home connection in India the
same day, opening 50 secure connections at once to Render's US servers took 18–79 s and stalled
some fans for seconds, while 10 fans from there were fine (spread 376 ms) and the code locally gave
a 9 ms spread. That is why the live check runs from a datacenter.

A scripted headless-browser run of the live match screen switched the browser offline for 8 s while
the match continued. On reconnect it showed "caught up on 3 missed balls", and the balls on screen
matched the server's stored balls exactly, with no gaps or duplicates.

## 8. Predictions and leaderboard (implemented)

Before each over, a signed-in fan picks how many runs it will produce: `0-5`, `6-10` or `11+`
(all runs count, including extras). The right bucket earns 10 points, a neighbouring bucket 3,
otherwise 0 (`0-5` and `11+` are not neighbours).

```mermaid
sequenceDiagram
    participant F as Fan
    participant API as POST /predictions
    participant DB as MongoDB
    participant SIM as Simulator
    participant SC as Prediction scorer
    participant HUB as WebSocket hub
    F->>API: { innings, over, bucket }
    API->>DB: newest stored ball
    Note over API: refuse (409) if the innings is over<br/>or any ball of this over exists
    API->>DB: insert (game set by the server)
    Note over DB: unique (matchId, userId, game, innings, over)<br/>a second insert fails → 409
    API-->>F: 201 prediction (pending)
    SIM->>DB: store the over's 6th legal ball
    SIM-->>SC: ball event
    SC->>DB: runs of every decided over, from stored balls
    SC->>DB: pending → scored (points), one update per bucket
    SC->>DB: leaderboard aggregation
    SC-->>HUB: broadcast { type: "leaderboard", settledOvers, leaderboard }
    HUB-->>F: to every fan of the match
```

**When an over locks.** The request reads the newest stored ball. A ball is stored before any fan is
told about it (section 6), so if a fan has seen the first ball of an over, the server has too, and
the prediction is refused. An over locks on its first delivery, even a wide or no-ball. The request
does not carry a game number: the demo match loops, so the server attaches the game being played.

**On the fan's device** the prediction card offers the over after the one being bowled, worked out
from the latest ball with the same rule as the server (`utils/predictions.js` mirrors
`nextPredictableOver`). The server's check is the one that counts: if a pick is refused, the card
shows the server's message and reloads the fan's predictions. Points shown on screen always come
from the server. When a `leaderboard` message arrives, the card and the leaderboard page update at
once; each signed-in fan then fetches their own points and rank after a random delay of up to 2 s,
so thousands of fans do not all call the server in the same instant.

**One prediction per fan per over** is enforced by a unique index, not by a "has this fan already
predicted?" query, which two simultaneous requests could both pass. A test sends 10 requests from the
same fan at once: exactly one is stored, the other nine get 409.

**Scoring** never slows the ball feed. The scorer reacts to the simulator's ball event after the ball
is stored and sent, in the background, one run at a time per match. A run settles every pending
prediction whose over is now decided, using only the stored balls:

| Situation | Outcome |
| --- | --- |
| Six legal balls bowled | Scored on the over's runs |
| The innings ends part-way through the over (all out, target reached) | Scored on the runs of the balls bowled |
| The innings ends before the over begins | `void`: 0 points and not counted on the leaderboard |
| A prediction reaches the database after its over was scored (slow insert) | Scored by the next run |
| A run fails (database briefly unreachable) or the server restarts | The predictions stay pending; the next over's run, or the run at startup, settles them |

Each update only matches predictions that are still `pending`, and the result depends only on
stored balls, so running the scorer twice can never score a prediction twice.

**The leaderboard** is added up by MongoDB from the stored, server-scored predictions on every
request: total points, exact hits, near misses, ranked by points then exact hits, with tied fans
sharing a rank. Nothing the browser sends can change points (unknown fields such as `points` are
dropped by validation). After each settled over the top 10 is pushed to every fan over the
WebSocket. Predictions are kept for 7 days (a TTL index deletes older ones), so the leaderboard
covers the last week of play and storage stays bounded.

**Levels, streaks and badges** (`server/src/services/rewards.service.js`) are worked out from the
fan's stored, scored predictions in the order the overs were bowled, every time they are asked for:
points decide the level (Rookie 0, Club player 25, State player 75, National player 200, Legend 500),
the streak counts scoring picks in a row, and each badge is a rule on that record (e.g. Hat-trick: 3
scoring picks in a row; Maiden reader: picked 0–5 for an over that went for 0). Nothing is stored
for them and nothing comes from the browser, so a badge can't be claimed without the scored picks
behind it. The app compares each reload of the fan's predictions with the previous one: a pick that
was pending and is now scored with points, a new badge or a new level plays a short celebration
(confetti is skipped for fans who ask for reduced motion).

**At 100,000 fans** the first thing to slow down here is the leaderboard aggregation after every
over, which reads every scored prediction. The fix is to keep running totals instead: the scorer
increments each fan's total as it scores (a `$inc` on a totals collection, or a Redis sorted set),
so the top 10 and any fan's rank are an index lookup. The lock check (one read of the newest ball per
request) would move to the simulator's in-memory position.

## 9. Chat and AI moderation (implemented)

```mermaid
flowchart TD
    P[POST /chat with text] --> A{Logged in,<br/>1–280 characters?}
    A -- no --> E1[401 / 400]
    A -- yes --> R{Under 5 messages<br/>in the last 10 s?}
    R -- no --> E2[429 + Retry-After]
    R -- yes --> W{Local word list<br/>finds clear abuse?}
    W -- yes --> E3[422, stored as rejected]
    W -- no --> M{AI moderation}
    M -- rejects --> E3
    M -- approves --> V[stored as visible → 201<br/>sent to every fan]
    M -- cannot answer --> H[stored as held → 202<br/>shown to nobody]
    H -- retried every 15 s --> M2{AI moderation}
    M2 -- approves --> V2[visible, sent to every fan]
    M2 -- rejects --> X[rejected]
    H -- still unchecked after 10 min --> X2[expired]
```

- **The rate limit comes before moderation.** Every attempt that passes validation counts, including
  messages moderation then rejects. Otherwise a fan could send unlimited abusive messages (each one
  "free" because it was rejected) and use the server to flood the AI provider. The limiter is a
  sliding window per user, held in memory: checking and recording happen in one synchronous step,
  so 10 simultaneous requests let exactly 5 through (tested). With several instances each counts on
  its own; a shared limit needs a Redis counter (section 7).
- **Two moderation layers.** A short local word list rejects unambiguous abuse (English and Hindi
  written in Latin letters) instantly and for free, and keeps working when the AI is down. The AI
  judges everything else in context: banter about a player's form is fine, insulting a person is not.
- **The AI is a classifier, not a gatekeeper that can be talked round.** The system prompt treats
  the message as data and asks for JSON only (`{"allowed": true}` or `{"allowed": false,
  "category": …}`). Any reply that is not a clear yes/no counts as "could not decide".
- **Safe fallback: hold, never fail open.** When the AI cannot answer (no key, outage, quota, timeout,
  unreadable reply) the message is stored as `held` and published only after a later check approves
  it. The update that publishes a held message only matches documents still `held`, so a message
  can never be published twice. Held messages expire after 10 minutes. The trade-off is that chat
  pauses during an AI outage, which is better than publishing unchecked messages.
- **One AI client for every AI feature** (`services/llmClient.js`): any OpenAI-compatible API, chosen
  by environment variables, with a timeout and a pause after failures (as long as the provider asks
  on a 429), so an outage fails fast instead of making every request wait. Every failed request is
  logged with the provider's own error text (trimmed, key removed: Render's logs are private), and
  `/api/status` shows only a short reason and the time, because a provider's error text can name
  the account's project.
- Chat history is public like the scoreboard; posting needs a login. Messages are deleted after 3
  days (TTL index). React escapes message text, so a message cannot inject HTML.
- **Live reactions** (`services/reaction.service.js`): a logged-in fan taps 🔥 👏 😮 😢
  (`POST /api/matches/:id/reactions`, 5 taps per 3 s). Taps are not stored and not sent one by one:
  each match adds them up and sends `{ type: 'reactions', counts }` once a second, and nothing in a
  quiet second. Fan-out per tap would grow with taps × fans; this grows only with fans, so a burst
  of 1,000 taps costs one message per fan.

## 10. AI commentary and "Ask the match" (implemented)

All AI features share one client (`services/llmClient.js`) and one rule: **the AI phrases, our code
decides.** Facts come from MongoDB through our own code, and nothing the AI writes reaches a fan
without the server checking it first.

### Commentary

```mermaid
sequenceDiagram
    participant S as Simulator
    participant DB as MongoDB
    participant H as WebSocket hub
    participant C as Commentator
    participant AI as LLM provider
    S->>DB: store ball (seq n) with its template line
    S->>H: 'ball' event → every fan gets the ball and its template line
    S->>C: same event → queued, returns at once
    Note over C: waits for its budget; balls that<br/>arrive meanwhile join the same call
    C->>AI: facts of the queued balls
    AI-->>C: one line per ball (JSON)
    C->>C: check each line against its ball's facts
    C->>DB: AI line replaces the template line on ball n (only if it has no AI line)
    C->>H: { type: 'commentary', ballSeq: n, text, source: 'ai' }
    Note over C,H: AI unavailable, over budget, nobody watching<br/>or a failed check → the ball keeps its template line
```

- **Separate from the feed.** The commentator listens to the same event as the hub but only queues
  the ball; the AI call runs later from a timer. A slow or hanging provider cannot delay a ball
  (tested with an AI call that never returns).
- **Store before send**, the same rule as for balls: replayed balls include their `commentary`.
  Non-ball messages are not held back during a replay, so a line can reach a fan before its ball;
  the app keeps lines by `ballSeq` until the ball is there.
- **Checks** (`checkCommentary`): every number, in digits or words, must be in that ball's facts;
  every name must be a player on that ball or a team (another real player, or an unknown name in the
  middle of a sentence, fails); no wicket words on a ball without a wicket, and the right kind of
  dismissal on a wicket; "six", "four" and "boundary" only on such balls. A failing line is never
  shown; it is counted in `/api/status` and the ball keeps its template line.
- **Budget**: calls only while at least one fan is connected, evenly spaced
  (`AI_COMMENTARY_PER_MINUTE`, default 4: at 24 balls a minute each call covers about 6 balls) and
  capped per day (`AI_COMMENTARY_PER_DAY`, default 250). When a fan connects, up to 6 balls from
  the previous 2 minutes are commented too (at most once a minute).
- **Template line first, AI line after**: AI lines come in batches 3 to 17 s after their ball, so
  the simulator stores every ball with a line written by our code (`commentaryTemplates.js`) and it
  goes out inside the ball message: fans never see a ball without commentary. A few phrasings per
  kind of ball (wicket by type, six, four, dot, extras), plus the context that matters (a fifty or
  hundred, the chase at the end of an over or after a wicket, the result on the last ball), filled
  only from that ball's stored data. It is stored with `source: 'template'` and shown without the
  "AI" tag. If the line cannot be built, the ball is still stored and sent (and the commentator
  writes the template line later). The AI line, when it passes its checks, replaces it and fades in
  with its "AI" tag. The database write enforces the order: an AI line only goes to a ball without
  an AI line, a template only to a ball with no line, so a late template can never overwrite an AI line.
- **Failure**: the ball keeps its template line; nothing else changes for fans.

### Ask the match

```mermaid
flowchart LR
    Q[Question] --> L{Within the fan's<br/>limit?}
    L -- no --> E429[429]
    L -- yes --> R[Retrieval<br/>current game's balls<br/>once per new ball]
    R --> S[Statistics<br/>scoreboard + numbered facts<br/>matchFacts.js]
    S --> C{Same question,<br/>same ball?}
    C -- cached --> A[Answer + facts used]
    C -- new --> P[Facts for this question<br/>player lines only if named]
    P --> M[AI drafts answer<br/>with placeholders]
    M --> V{No number of its own,<br/>known facts, known names?}
    V -- yes --> F[Server fills in the values] --> A
    V -- no, first time --> M
    V -- no, again --> U[Could not check: says so]
    M -- facts don't cover it --> RF[Fixed refusal]
```

- **Three separate layers**: retrieval (`match.service.js`), statistics (`matchFacts.js`, pure
  functions, no AI) and answer generation (`ask.service.js`).
- **Why placeholders**: a check that every number in a free-text answer "appears somewhere in the
  facts" would still let the AI attach a real number to the wrong player. With placeholders the AI
  only chooses which fact answers the question; the value always comes from our code. Fact labels
  never contain digits (tested), so any digit outside a placeholder is the AI's own and is rejected,
  as are number words, unknown placeholders and names that are not in the match.
- **Refusing**: the AI is told the facts are complete and must answer `{"answerable": false}` when
  they do not cover the question; the fan then gets a fixed refusal written by us.
- **Prompt injection**: the question is passed as data between delimiters. Even if a question talks
  the AI into writing something, its draft still has to pass the checks (tested with a model that
  obeys the injected instruction: the fan gets "could not check", never the made-up number).
- **Unavailable AI**: `503` with `Retry-After`; the app shows the message and counts down.
- **Readable answers**: a draft is also sent back if it uses a placeholder twice, writes a unit after
  a value that already ends in words ("{F7} runs per over" when F7 is "7.71 runs per over"), or
  repeats a name the value starts with. These came from testing the real model; the stand-in AI
  never made them.
- **Real model**: Gemini 3.5 Flash-Lite on the free tier with `reasoning_effort: low`, about 1.5 s
  a call instead of 4–5 s at its default level; the 10 s timeout covers the slowest replies seen.
  Google sometimes answers `503` (overloaded), which is handled like any outage.

**At 100,000 fans:** commentary costs the same for 1 fan or 100,000: one AI call per batch of
balls, one MongoDB write and one broadcast per line. Ask builds the facts once per ball, not per
question, and the same question about the same ball is answered once for everyone. Per-fan limits
and a global cap (`AI_ASK_PER_MINUTE`) keep the provider within its quota; beyond that fans get a
`429` "busy" instead of a slow server. The first limit hit is the provider quota for *different*
questions. The fixes are a paid tier, or answering the most common questions straight from the facts
without an AI call. The limits and the cache live in memory, one per instance; sharing them needs Redis.

### Innings summary

`services/inningsSummary.service.js` listens for the ball that ends an innings and works in the
background, one summary at a time:

1. Rebuild the scoreboard from the stored balls and keep that innings' facts from the Ask fact sheet.
2. Store and send a summary our code writes from them (`source: "template"`).
3. If a fan is watching and the budget allows, ask the AI for a headline and 3 highlights in
   placeholders, and check them: the Ask checks (no own numbers, only known facts, no unknown names),
   no player name written by the AI, exactly 3 highlights, each with its own fact. Up to 3 drafts.
4. Replace the stored one only where `source` is still `template`, then send it.

At startup the last finished innings gets a summary if the server missed its end (a deploy at that
moment). Remaining risk: the checks prove every number and name, not the tone of the words between
them, which is why the prompt keeps each highlight to introducing one fact.

## 11. Scaling strategy

Today the live link runs one Node process on Render's free plan (0.1 CPU, 512 MB RAM) with Atlas's
free cluster. That is enough for the demo and for the challenge's 50-fan test. This section says what
was measured, what gives out first as the audience grows, and how each part would scale to 100,000
fans.

### Measured

| Test | Result |
| --- | --- |
| Size of one ball message | about 740 bytes (the full ball with its score snapshot) |
| Laptop, local MongoDB: memory per connected fan | about 30–45 KB in the server process (runs with 1,000, 5,000 and 10,000 fans) |
| Laptop: 1,000 fans | every fan had each ball within 48–137 ms of it being stored |
| Laptop: 5,000 fans | all connected in 18 s; every fan had each ball within 116–196 ms. An earlier run, started straight after another test, left 966 fans unconnected after 2 minutes; the repeat with error counting connected all 5,000 |
| Laptop: 10,000 fans | not a valid result: the laptop ran the server and 10,000 test sockets at once and dropped connections on both sides |
| Live free server: 300 fans | all connected; each ball reached the last fan 57–352 ms after the first |
| Live free server: 1,000 fans | all connected in 16 s and the match kept bowling; each ball reached the last fan 0.5 s after the first once connections settled, up to 2.8 s just after the burst of new connections |
| Page loads (`GET /api/matches/demo`, ~200 balls bowled, 100 at a time) | before: 37 a second, 2.6 s each, because every request read the whole game from MongoDB. After building the scoreboard once per new ball (below): 416 a second, 0.22 s, with byte-for-byte the same response |

### What gives out first, as the audience grows

1. **Chat moderation, at a handful of chatters.** Every message that passes the word list needs an AI
   call, and the free tier allows about 15 a minute, shared with Ask and commentary. Beyond that,
   messages are held and published late, or expire; nothing unmoderated is ever shown.
2. **The single free instance, at a few thousand fans.** At 1,000 fans the last fan already gets each
   ball about half a second after the first (2.8 s right after a burst of connections), with 2.5 s
   between balls; 512 MB at 30–45 KB per fan is about 10,000 fans. This is the answer to "what breaks first at
   100,000": the one process doing every fan's WebSocket sends, long before 100,000.
3. **Atlas's free cluster, at about 100 requests a second.** It allows 100 operations a second and 500
   connections. A page load is one small query and a reconnect one replay query, so a reconnect
   storm after a deploy is the risk; the client's random 0.5–10 s back-off spreads it out.
4. **Render's monthly bandwidth, by total watching time.** Of the 5 GB a month, the server's own
   database and AI traffic may take roughly 2.5–3 GB when it runs all month (section 14), leaving about
   1,300 fan-hours at about 1.5 MB per fan-hour; 100,000 fans would use all 5 GB in about two minutes,
   after which Render suspends the free service until the next month.

### Already in place

- **Seq and store-before-emit**: any instance can replay any fan from MongoDB, so fans do not need to
  return to the same server.
- **Several instances through Redis** (G1, section 7): built and tested with two; the live link runs one.
- **Bounded per-fan cost**: slow consumers are disconnected instead of buffered for (section 7), and
  reconnects are spread out with random back-off.
- **Page loads**: the scoreboard is built once per new ball and shared by every request until the
  next one; only the last 12 balls are read per request, so late commentary still shows.
- **Costs that do not grow with fans**: AI commentary is one call per batch of balls whoever is
  watching; Ask answers each question once per ball for everyone (section 10).
- **Background tabs pause** after a minute, so idle tabs use no bandwidth and no AI budget.

### To 100,000 fans

```mermaid
flowchart LR
    F[100,000 fans] --> LB[Load balancer]
    LB --> I1[API + WebSocket<br/>instance 1]
    LB --> I2[instance 2]
    LB --> IN[instance N]
    SIM[Simulator<br/>one writer, holds a lease] -- 1. store ball --> DB[(MongoDB<br/>replica set)]
    SIM -- 2. publish ball --> R[(Redis<br/>pub/sub + recent balls)]
    R --> I1
    R --> I2
    R --> IN
```

- **WebSocket instances**: 1 CPU / 2 GB instances at an estimated 20,000 fans each (memory: 30–45 KB
  per fan; the laptop sent a ball to 5,000 fans in under 0.2 s), so five or six behind a load balancer. Each subscribes to a Redis
  channel per match and sends every ball to its own fans; each message is encoded once per instance,
  not once per fan (G1).
- **One writer for seq**: only the instance holding a lease (a Redis key or MongoDB document that
  expires) runs the simulator. If it dies, another takes the lease and resumes from MongoDB exactly
  as a restart does today.
- **Replay from memory**: the last ~500 balls are kept in Redis, so a reconnect storm after a deploy
  reads memory instead of MongoDB.
- **Page loads at the edge**: the match JSON can be cached by a CDN for a second. That is safe for the
  same reason the HTTP + WebSocket start-up is: the client asks the socket for every ball after the
  newest one it has.
- **Predictions**: 100,000 fans can predict in the same few seconds before an over. Picks go to Redis
  first (one key per fan per over keeps one pick each) and are written to MongoDB in batches; scoring
  keeps running totals in a sorted set, so the leaderboard is a lookup (section 8).
- **Chat**: one room of 100,000 is unreadable and cannot be moderated one AI call at a time. Fans are
  split into rooms of a few thousand, with slow mode, and a dedicated moderation model checks
  messages first, the general model only the unclear ones.
- **Bandwidth**: 100,000 fans × 740 bytes every 2.5 s is about 30 MB/s. Sending only what changed
  (runs, extras, wicket, seq: about 150 bytes) instead of the full snapshot, plus compression, cuts
  that by four to five times. A paid plan is needed either way.
- **Database**: a dedicated replica set. Writes stay small (one ball every 2.5 s, batched predictions,
  chat); reads come off the caches above.

## 12. Security considerations

- Secrets (`MONGODB_URI`, `JWT_SECRET`, AI keys) live only in environment variables; `.env` files
  are git-ignored and only `.env.example` templates are committed.
- `helmet` sets standard security headers; CORS only allows the configured frontend origins.
- Every request body is validated with Zod before it reaches a controller; unknown fields are dropped.
- Roles are enforced only on the server (see section 4).
- React escapes all rendered text, so user-supplied names and chat messages cannot inject HTML.
- Chat: 5 messages per user per 10 s, two moderation layers, and nothing published without passing
  moderation (section 9). The AI key lives only in the server's environment.
- Commentary and Ask: questions and ball facts are given to the AI as data between delimiters, and
  nothing the AI writes reaches a fan without the server's checks (section 10).
- Wicket alerts: the private VAPID key is only in the server's environment; subscriptions are only
  accepted for the browsers' push services, at most 5 per fan, and removed only with the fan's own
  token (section 7).
- Password guessing: at most 10 login attempts per email per client address in 15 minutes (429
  with `Retry-After` after that, even for the right password); a successful login clears the count.
  Keyed by email and address together, because the demo fan's password is public: a per-email lock
  would let anyone lock every judge out of it by failing on purpose. Attempts are counted before the
  password check, so a burst of simultaneous guesses gets no extra tries. Signup is never limited,
  so the challenge's load test can sign up many fans from one address. On Render the address comes
  from `CF-Connecting-IP`, set by Cloudflare in front of Render (a client cannot forge it); Render's
  own proxies vary per request, so `X-Forwarded-For` did not give a stable address there (found by
  testing the live server). Without Cloudflare, Express's `req.ip` is used (`TRUST_PROXY_HOPS`).
  The count lives in memory, like the chat limit, and moves to Redis with several instances.

## 13. Technical trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| One Node process for API + WebSocket + simulator | Simple to deploy and reason about | The instance that bowls is a single point of failure for new balls; extra instances (section 7) keep serving fans, chat and replay |
| Node's built-in `--env-file` instead of `dotenv` | One fewer dependency | Requires Node 22+ |
| `mongodb-memory-server` for tests | Tests run anywhere without a shared database and never touch real data | First run downloads a MongoDB binary |
| Role looked up from MongoDB on every authenticated request | Role changes and deletions apply instantly; the token never carries authority | One indexed `findById` per request |
| JWT in `localStorage` (not an httpOnly cookie) | Matches the required bearer-token contract; no CSRF exposure | A successful XSS could read the token. Mitigated by React's escaping and no raw HTML rendering |
| React Router 7.18 instead of 8.x | v8 requires Node ≥ 22.22; v7 is stable and has the same declarative API | Not on the newest major |
| Scoreboard rebuilt from balls instead of stored totals | One source of truth; impossible for totals to drift from the deliveries | Reading the whole game (up to ~260 balls) is the expensive part, so it is done once per new ball and shared by every page load (section 11) |
| `scoreAfter` snapshot stored on each ball | Any single ball, live or replayed, carries the current score, batters and bowler, so clients never need the full history or a second request | Small duplication, written once by the same rules engine |
| Replay from MongoDB on every reconnect | Simple and always correct; MongoDB is the single source of truth | A reconnect storm (many fans at once) means many identical queries. An in-memory cache of recent balls is the first fix (section 11) |
| Disconnect slow consumers instead of queueing for them | Server memory stays bounded; replay already guarantees catch-up | A fan on a very poor network reconnects more often |
| Keep only the current and previous game | Storage stays bounded on the 512 MB Atlas free tier, and replay responses stay small | A fan away for more than a full game (~11 min) cannot replay the oldest balls |
| Teams and players defined in code (`demoMatch.js`), not a `matches` collection | Only one always-live match is required | Adding real fixtures later would need a collection and an admin API |
| Prediction lock read from the newest stored ball, not from a timer | The lock follows the real match, and store-before-announce makes it fair: no fan can see an over start and still predict it | One small indexed read per prediction |
| Leaderboard aggregated from stored predictions after each over and on each request | Always exactly what the stored predictions add up to; nothing to drift | Cost grows with the number of predictions; running totals are the fix at scale (section 8) |
| Chat messages held, not published, when the AI cannot moderate | Nothing unmoderated ever reaches other fans | Chat pauses during an AI outage; held messages expire after 10 minutes |
| Chat rate limit kept in memory | Exact and race-free in one process; no extra service | Resets on restart; counted per instance when there are several |
| Redis pub/sub with MongoDB as the fallback, instead of Redis Streams | The balls are already stored in order in MongoDB, so a second durable log would only duplicate them | After a lost message a fan on another instance gets the ball about a second late |
| Ask answers written with placeholders the server fills in | The AI cannot put a wrong number in front of a fan, even if it misreads the facts or is talked round | A question that needs arithmetic not already in the facts is refused; a small model sometimes needs its second try |
| Commentary checked with simple rules (numbers, names, wicket and boundary words) | Catches the inventions that matter without a second AI call | Can reject a harmless line (e.g. "four" used in another sense); that ball gets a template line |
| A template line with every ball, replaced by the AI line when it arrives | Every ball has commentary the moment it lands, even with no key, no quota or nobody watching; it is labelled, never passed off as AI | Fans briefly see the plainer line before the AI one fades in; template lines repeat their phrasing more than an AI would |
| Commentary only while fans watch, within per-minute and per-day budgets | Fits free-tier quotas and leaves room for moderation and Ask | Balls bowled with nobody watching (beyond the 2-minute catch-up) keep their template line |
| Gemini 3.5 Flash-Lite with a low reasoning level | Free, about 1.5 s a reply, and it passed our own checks when four models were compared | A free tier: about 15 calls a minute and 500 a day shared by moderation, commentary and Ask; Google may use free-tier prompts (match facts, fan questions, chat messages being moderated) to improve its products |
| Ask works without logging in, with one small shared quota | The contract does not require a token for Ask | Fans who are not logged in compete for 10 questions a minute |
| Predictions kept 7 days (TTL index) | Storage stays bounded while the demo match runs for weeks | The leaderboard covers the last 7 days, not all time |
| Wicket alerts capped at one per device every 10 minutes | A fall of wickets stays one notification, and the cost stays bounded however many wickets fall | A fan may miss a wicket alert during a collapse; the app shows every ball when opened |
| Render free plan kept awake by an uptime pinger, instead of a paid always-on instance | Free, as the challenge requires, and supports WebSockets | A Render restart drops every socket (clients reconnect and replay); if the pinger stops, the server sleeps after 15 min and the match pauses |

## 14. Running unattended until 31 Jan

The live link has to keep working, without anyone watching it, for about five weeks after
submission. What could stop it, and what handles each case:

| Risk | What handles it |
| --- | --- |
| Render's free plan sleeps after 15 min without inbound traffic | UptimeRobot calls `/api/status` every 5 min. Render's 750 free hours a month cover exactly one always-on service (31 × 24 = 744 h), so it is the only free service in the workspace |
| Render restarts or redeploys the server | The simulator resumes from MongoDB (same score, next seq); clients reconnect with their last seq and replay what they missed |
| A short database outage or failover | Each failed tick leaves the state untouched and the next one retries; the driver reconnects by itself; disconnects and reconnects are logged |
| A save that succeeded but reported an error | The simulator announces the recovered ball (section 6), so live fans never skip it |
| A query hanging on a half-open connection | `socketTimeoutMS: 45000` turns it into an error instead of a frozen match |
| The match loop stuck for any other reason | A watchdog checks every 30 s; if the database is reachable but no ball for 2 min, the process exits and Render restarts it. A database outage is waited out instead, since restarting would not help |
| A stalled match on a server that still answers | `/api/status` returns 503 when the last ball is over 15 s old, so the uptime monitor emails an alert |
| Storage filling up | Only the current and previous games are kept (~520 balls). Predictions are deleted after 7 days and chat after 3 days by TTL indexes |
| Memory slowly leaking | Soak test: 150 games (about a day of balls) with 27,000+ fan sessions; heap stayed flat (22.6 → 22.8 MB) and no connection was left behind |
| Render's free plan includes 5 GB of outbound traffic a month, WebSocket messages included; with no card on file, going over suspends the free services until the next month | The server's own traffic counts too: Render's billing page on 25 Dec showed 9 MB of service-initiated traffic (database and AI requests) after 2.4 instance hours, which would be roughly 2.5–3 GB for a month awake. That leaves about 2 GB for fans: a connected tab uses about 1.5 MB an hour, so about 1,300 hours of watching. A tab left in the background closes its connection after a minute (section 7), so forgotten tabs cost nothing. Usage is on Render's Billing page (Monthly Included Usage) and is re-checked once the server has run a full day |
| Atlas free-cluster limits: 100 operations a second, 500 connections, 10 GB out per rolling 7 days (throttled beyond) | The scoreboard is built once per new ball (section 11), so a page load costs one small query (about 10 KB) instead of reading the whole game (about 200 KB); a replay reads only the missed balls |
| A broken commit reaching the live link | GitHub Actions runs the tests and the client build on every push; Render deploys only after they pass (`autoDeployTrigger: checksPass`) |

`/api/health` stays exactly `{ "status": "ok" }` because the challenge's tests depend on that shape;
the richer checks live on `/api/status`.
