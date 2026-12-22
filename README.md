# Krikbuzz Live

**Your Match. Your Moment. Live.**

Krikbuzz Live is a mobile-first, real-time cricket match centre. Fans watch a live scoreboard and
ball-by-ball feed, predict the runs in the next over, compete on a leaderboard, chat with other fans
and ask an AI assistant questions about the match. An always-running demo match (`demo`) is driven by
a built-in ball simulator, so the app never depends on an external cricket API.

> Status: in active development for the India AI Open Round 2 build (21–27 Dec).
> The feature table below is kept honest: only items marked ✅ are implemented and tested.

## Live links

| What | URL |
| --- | --- |
| Frontend | _not deployed yet_ |
| Backend health | _not deployed yet_ |

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, React Router, Fetch API |
| Backend | Node.js 22, Express 5 (ES modules), native WebSockets (`ws`) |
| Auth | JWT bearer tokens, bcrypt password hashing |
| Database | MongoDB (Atlas in production), Mongoose |
| AI | Gemini or Groq, configured through environment variables |
| Tests | Vitest, Supertest, mongodb-memory-server |
| Hosting | Vercel (frontend), persistent Node host (backend), MongoDB Atlas |

## Feature status

| ID | Feature | Status |
| --- | --- | --- |
| — | Project foundation: Express server, MongoDB connection, `GET /api/health` | ✅ Done |
| — | Client foundation: dark theme, responsive app shell, live server status, 404 page | ✅ Done |
| M1 | Auth and roles: signup, login, bcrypt, JWT bearer auth, fan/admin enforced on the server, login/signup/profile pages | ✅ Done (admin-only route arrives with `/simulate` in M2) |
| M2 | Ball simulator, sequenced deliveries, scoreboard | ⏳ Planned |
| M3 | WebSocket fan-out and reconnect replay | ⏳ Planned |
| M4 | Over predictions and leaderboard | ⏳ Planned |
| M5 | Fan chat with rate limit and AI moderation | ⏳ Planned |
| M6 | AI commentary and grounded "Ask the match" | ⏳ Planned |
| M7 | Responsive, accessible UI with loading, empty and error states | ⏳ Planned |
| G1 | WebSocket hub across 2 instances with Redis pub/sub | ⏳ Planned |
| G2 | AI innings summary | ⏳ Planned |

## Repository layout

```
.
├── client/            React + Vite web app
├── server/            Express API, WebSocket hub, ball simulator
│   ├── src/
│   │   ├── config/        environment config and database connection
│   │   ├── controllers/   thin HTTP handlers
│   │   ├── middleware/    error handling, auth, validation
│   │   ├── models/        Mongoose schemas
│   │   ├── routes/        URL → controller mapping
│   │   ├── services/      business logic
│   │   ├── simulator/     demo match ball generator
│   │   ├── websocket/     WebSocket hub
│   │   └── utils/
│   └── tests/
├── README.md
└── ARCHITECTURE.md
```

## Running locally

### Prerequisites

- Node.js 22 or newer
- MongoDB: either a local `mongod` (default `mongodb://127.0.0.1:27017`) or a MongoDB Atlas connection string

### Backend

```bash
cd server
npm install
cp .env.example .env      # then edit .env: set MONGODB_URI and a long random JWT_SECRET
npm run dev               # starts on http://localhost:4000 and restarts on file changes
```

Check it is running:

```bash
curl http://localhost:4000/api/health
# {"status":"ok"}
```

### Frontend

In a second terminal (the backend must be running):

```bash
cd client
npm install
npm run dev               # opens on http://localhost:5173
```

In development Vite forwards `/api` and `/ws` to `http://localhost:4000`, so no frontend env file is
needed. In production set `VITE_API_URL` to the public backend URL (see
[`client/.env.example`](client/.env.example)).

### Environment variables (server)

See [`server/.env.example`](server/.env.example).

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | no | HTTP port, default `4000` |
| `MONGODB_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | Secret used to sign login tokens |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `7d` |
| `CLIENT_ORIGIN` | no | Comma-separated browser origins allowed by CORS, default `http://localhost:5173` |
| `DEMO_ADMIN_EMAIL` / `DEMO_ADMIN_PASSWORD` | no | Demo admin account, created or reset at startup when both are set |
| `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD` | no | Demo fan account, created or reset at startup when both are set |

## Test logins

Signup always creates a **fan**. The only admin is the demo admin, created by the server from
environment variables at startup.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@krikbuzz.example` | _added here once the live site is deployed_ |
| Fan | `fan@krikbuzz.example` | _added here once the live site is deployed_ |

Locally, use the passwords you put in `server/.env`, or sign up for a new fan account.

## Tests

```bash
cd server
npm test
```

Tests never touch your real database: each test file starts its own in-memory MongoDB through
`mongodb-memory-server` (the first run downloads a MongoDB binary, so it is slower).

## API

All responses are JSON. Errors always have the shape `{ "error": "message", "details": [...] }`
(`details` only appears for validation errors).

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | — | Returns `{ "status": "ok" }` |
| POST | `/api/auth/signup` | — | `{ name, email, password }` → `201 { token, user }`. Always creates a `fan` |
| POST | `/api/auth/login` | — | `{ email, password }` → `200 { token, user }` |
| GET | `/api/auth/me` | Bearer | `{ user }` for the token's owner (used to restore a session) |

`user` is always `{ id, name, email, role }`; the password hash is never returned.
Authenticated requests send `Authorization: Bearer <token>`.

| Status | When |
| --- | --- |
| 400 | Validation failed (invalid email, password shorter than 8 characters, missing name…) |
| 401 | Missing, invalid or expired token; wrong email or password |
| 403 | Logged in but the role is not allowed (e.g. a fan calling an admin route) |
| 409 | Signup with an email that already has an account |

More endpoints are added to this table as they are implemented.

## AI usage log

AI tool used: **Claude Code (Claude Opus 5.5)**, as a pair-programming assistant. Every AI-assisted
change is reviewed, run and tested before it is committed.

| Date | Task | What the AI did | How it was verified |
| --- | --- | --- | --- |
| 23 Dec | Project foundation | Proposed the repository layout and wrote the Express app, config loading, MongoDB connection, error handler and health endpoint | `npm test` (3 tests passing: health contract, JSON 404, malformed JSON → 400); started the server against local MongoDB and called `/api/health` with curl |
| 23 Dec | Client foundation | Wrote the Vite/Tailwind setup, design tokens, app layout, fetch wrapper and server status card | `npm run build` succeeds; ran the dev server, confirmed the `/api` proxy returns `{"status":"ok"}`; checked screenshots at 390 px and 1280 px widths |
| 23 Dec | M1 auth and roles | Wrote the User model, validators, auth service, `requireAuth`/`requireRole` middleware, demo account seeding, auth tests, and the login/signup/profile UI | `npm test` (27 tests passing, incl. role escalation, duplicate email race, forged/expired/`alg:none` tokens, fan → 403); exercised every endpoint with curl against local MongoDB and checked the stored hashes; drove the UI in headless Edge (13 checks: redirect to login, wrong password alert, login, session restore on reload, logout, duplicate signup) |
