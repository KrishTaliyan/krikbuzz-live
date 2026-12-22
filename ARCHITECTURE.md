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

## 4. Data model _(planned)_

Users, balls, predictions and chat messages are stored in MongoDB. The detailed schemas and the
indexes that protect them (unique ball sequence per match, one prediction per fan per over) are
documented here as each model is implemented.

## 5. Real-time delivery and reconnect replay _(planned)_

## 6. Scaling strategy _(planned)_

## 7. Security considerations

- Secrets (`MONGODB_URI`, `JWT_SECRET`, AI keys) live only in environment variables; `.env` files
  are git-ignored and only `.env.example` templates are committed.
- `helmet` sets standard security headers; CORS only allows the configured frontend origins.

## 8. Technical trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| One Node process for API + WebSocket + simulator | Simple to deploy and reason about | A single instance is a single point of failure until G1 (Redis) is added |
| Node's built-in `--env-file` instead of `dotenv` | One fewer dependency | Requires Node 22+ |
| `mongodb-memory-server` for tests | Tests run anywhere without a shared database and never touch real data | First run downloads a MongoDB binary |
