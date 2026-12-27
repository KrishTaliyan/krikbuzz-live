# Krikbuzz Live

**Your Match. Your Moment. Live.**

Krikbuzz Live is a mobile-first, real-time cricket match centre. Fans watch a live scoreboard and
ball-by-ball feed, predict the runs in the next over, compete on a leaderboard, chat with other fans
and ask an AI assistant questions about the match. An always-running demo match (`demo`) is driven by
a built-in ball simulator, so the app never depends on an external cricket API.

> Built for the India AI Open Round 2 (21–27 Dec). The feature table below is kept honest: only items
> marked ✅ are implemented and tested, and anything not running on the live link says so.

## Live links

| What | URL |
| --- | --- |
| Frontend | https://krikbuzz-live-sand.vercel.app |
| Live match | https://krikbuzz-live-sand.vercel.app/match/demo |
| Backend health | https://krikbuzz-live-09ic.onrender.com/api/health |
| Backend status (match still bowling, database connected) | https://krikbuzz-live-09ic.onrender.com/api/status |
| WebSocket | `wss://krikbuzz-live-09ic.onrender.com/ws?matchId=demo&since=0` |

The backend runs on Render's free plan (see [Deployment](#deployment) for how it stays awake). If it
was ever asleep, the first request can take up to a minute while it starts; the match then
continues from the balls stored in MongoDB.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, React Router, Framer Motion, Fetch API |
| Backend | Node.js 22, Express 5 (ES modules), native WebSockets (`ws`) |
| Auth | JWT bearer tokens, bcrypt password hashing |
| Database | MongoDB (Atlas in production), Mongoose |
| AI | Google Gemini 3.5 Flash-Lite (free tier) through its OpenAI-compatible endpoint; any OpenAI-compatible API (Groq, OpenRouter…) works, chosen with `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` |
| Tests | Vitest, Supertest, mongodb-memory-server |
| Hosting | Vercel (frontend), Render (backend), MongoDB Atlas |

## Feature status

| ID | Feature | Status |
| --- | --- | --- |
| — | Project foundation: Express server, MongoDB connection, `GET /api/health` | ✅ Done |
| — | Client foundation: dark theme (default) and a light theme with a switch in the header (remembered on the device, applied before the first paint so there is no dark flash), responsive app shell, 404 page | ✅ Done |
| — | Running unattended until 31 Jan: CI before every deploy, `/api/status` monitor, stuck-match watchdog, soak test | ✅ Done |
| M1 | Auth and roles: signup, login, bcrypt, JWT bearer auth, fan/admin enforced on the server, login/signup/profile pages | ✅ Done |
| M2 | Always-live `demo` match (a ball every 2.5 s, loops forever), every delivery stored with a unique increasing `seq`, scoreboard rebuilt from stored balls (runs, wickets, legal-ball overs, run rate, extras, batters, bowlers, chase, result), admin-only `/simulate` | ✅ Done |
| M3 | WebSocket hub `/ws?matchId=&since=`: fan-out to every fan, reconnect replay with no gaps or duplicates, slow-consumer protection, heartbeats, live audience count. Live match screen: score with the chase (target, runs needed, balls left, required rate), batters and bowler, this over and the overs before it, ball-by-ball feed, full scorecard with the striker highlighted, auto-reconnect with a "caught up on N balls" notice and a "While you were away" section listing the balls the fan missed (each as a chip, the latest in words, and how the score moved); a tab in the background for a minute pauses its connection and catches up when shown again | ✅ Done (load-tested with 50 fans locally and on the live link) |
| M4 | Over predictions and leaderboard: a "Predict the next over" card on the live screen (runs bucket `0-5`, `6-10` or `11+`: choose one, then lock it in with one button), with its own Predictions page listing the fan's picks and results, locked from the over's first ball, one per fan per over (unique index in MongoDB), scored automatically from the stored balls when the over ends (10 right bucket, 3 neighbouring bucket), your result shown live, and a leaderboard page added up from stored predictions that updates over the WebSocket after every over | ✅ Done |
| Extra | Rewards: levels (Rookie to Legend), a streak of scoring picks, 7 badges, and a celebration with confetti when your prediction scores, a badge is earned or you reach a new level. All worked out on the server from the stored, scored predictions | ✅ Done (6 server tests; a browser run on a production build: a fan predicted, the over was scored, the celebration and badge appeared, and the profile and leaderboard showed level, streak and badges) |
| M5 | Fan chat: a Fan Zone page with avatars, names, times and the live status, logged-in fans only, stored in MongoDB and sent to every fan over the WebSocket; 5 messages per fan per 10 s (checked before moderation, so rejected messages count too); a local word list then AI moderation, abusive messages → 422; if the AI cannot check a message it is held and published only after a later check approves it | ✅ Done (live on Gemini 3.5 Flash-Lite, checked on the live link on 25 Dec, see [Chat moderation](#chat-moderation)) |
| M6 | AI commentary: one line per ball, written in the background (never delays the feed), checked against that ball's stored facts, saved on the ball and sent as a separate `commentary` message. Every ball arrives with a plain line our code builds from the same ball data (shown without the AI tag), and the AI line replaces it a few seconds later; if the AI cannot write one, the plain line stays. "Ask the match": answers from facts the server calculates from MongoDB, the AI writes placeholders instead of numbers, unanswerable questions are refused, each answer shows the facts it used | ✅ Done (live on Gemini 3.5 Flash-Lite, checked on the live link on 25 Dec, see [AI features](#ai-features)) |
| Bonus | Voice "Ask the match": ask with the microphone, hear the answer read aloud (browsers with speech support: Chrome, Edge, Safari) | ✅ Done (checked in a headless browser with the speech APIs stubbed; needs a real microphone to try by hand) |
| Bonus | Offline scorecard (PWA): installable app; with no connection it opens from the phone and shows the last scorecard it saved, with the time it was saved, then catches up by itself when back online | ✅ Done (checked in a headless browser on a production build with both servers stopped: opens offline, saved scorecard and notice, catches up with no gaps; the browser reports it installable) |
| Bonus | Wicket alerts (Web Push): a logged-in fan can turn on alerts for the match; when a wicket falls the phone shows a notification with the score and the wicket line, even with the app closed, at most one every 10 minutes per device | ✅ Done (checked on the live link on 26 Dec, and in a headless browser on a production build: subscribed through the browser's real push service, a wicket fell, the server sent the alert and the notification appeared; turning off stopped them). On iPhone, Apple only allows it after adding the app to the Home Screen, and the card says so |
| Extra | Live reactions: logged-in fans tap 🔥 👏 😮 😢 under the score and they float up on every fan's screen. The server adds up each match's taps and sends one message a second (a burst of taps costs one message per fan, not one per tap); 5 taps per fan every 3 s | ✅ Done (4 server tests; browser check: your tap shows at once, another fan gets one message with the counts, another fan's tap floats up on your screen, tapping too fast is refused with a note) |
| Extra | Match insights: a score progression chart (runs by over for both innings, wickets marked, the target line), a win predictor (each side's chance from runs, wickets and balls left; a small formula fitted to 1,500 simulated games, not AI), the latest ball with its commentary next to the batters and bowler, older overs folded into one line each with an "Over commentary" button, and audio commentary that reads each ball aloud with the device's own speech | ✅ Done (checked in a browser on a production build: chart, predictor and folded overs on phone and laptop; live screen 19/19 and navigation 24/24 still pass) |
| M7 | Responsive, accessible UI with loading, empty and error states | ✅ Done (navigation: header links on laptops, a bottom bar with icons on phones and tablets; separate Predictions, Leaderboard and Fan Zone pages that share the live match's one connection; live match screen: loading/error/empty states, keyboard tabs, screen-reader announcements for key moments, page transitions, and with reduced motion only fades (checked by sampling the page while it animates); two columns on laptops with the match on the left and predict/ask/alerts on the right; home page with the live match, Watch live and one-tap access to predictions, leaderboard and fan zone; the profile shows the fan's rank, points and exact picks. Checked with screenshots of every screen at 390 px and 1280 px) |
| G1 | WebSocket hub across 2 instances with Redis pub/sub: fans on either server get every ball, chat message, reaction and leaderboard update, a fan can drop off one server and catch up on the other, and the audience count covers both. If Redis fails, balls keep coming from MongoDB | ✅ Done (15 tests, also run against a real Redis in CI; two server processes with 50 fans split between them, see [Two instances](#two-instances-with-redis)). The live link runs one instance; the second is switched on with settings only |
| G2 | AI innings summary: a headline and 3 highlights when an innings ends, on the live match screen. Our code writes one from the stored balls at once, and the AI's version (tagged "AI") replaces it after its numbers and names are checked | ✅ Done and live (checked on the live link on 27 Dec: ours first, then the AI's version once fans were watching; 11 tests; five simulated innings on the real model all passed the checks, see [Innings summary](#innings-summary)) |

## Repository layout

```
.
├── client/            React + Vite web app
│   └── src/
│       ├── components/    shared UI; match/ holds the live match screen parts
│       ├── context/       signed-in user
│       ├── hooks/         useAuth, useLiveMatch (WebSocket + reconnect), useMatch, useGameBalls, usePredictions,
│       │                  useSummaries, useChat, useAsk, useWicketAlerts, useSpokenCommentary, useNow
│       ├── layouts/       AppLayout (header, navigation, footer), MatchLayout (one live connection for all match pages)
│       ├── pages/         one file per route
│       ├── services/      API and WebSocket URLs
│       ├── serviceWorker.js  offline support and wicket alert notifications; vite.config.js turns it into /sw.js with each build's files
│       └── utils/         cricket formatting, team colours, which over to predict, commentary, win predictor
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
| `SIMULATOR_ENABLED` | no | `false` turns the demo match simulator off (for extra instances), default `true` |
| `REDIS_URL` | for 2+ instances | Redis that all instances share match events through, e.g. `redis://127.0.0.1:6379` (`rediss://` for TLS). Empty for a single instance |
| `SIMULATOR_INTERVAL_MS` | no | Time between deliveries, default `2500` (the brief requires ≤ 3000) |
| `AI_API_KEY` | for AI | API key of the AI provider. Without it (and `AI_MODEL`) chat messages are held, never published unchecked |
| `AI_MODEL` | for AI | Model name at that provider, e.g. `gemini-3.5-flash-lite` |
| `AI_BASE_URL` | no | OpenAI-compatible API base URL, default `https://generativelanguage.googleapis.com/v1beta/openai` (Google Gemini). For Groq: `https://api.groq.com/openai/v1` |
| `AI_REASONING_EFFORT` | no | Sent as `reasoning_effort` when set; `low` makes reasoning models like Gemini 3.5 Flash-Lite reply in about 1.5 s instead of 4–5 s. Leave empty for models that do not accept it |
| `AI_TIMEOUT_MS` | no | How long to wait for the AI, default `10000` |
| `AI_COMMENTARY_PER_MINUTE` | no | Most AI calls for commentary per minute, default `4` (`0` turns commentary off) |
| `AI_COMMENTARY_PER_DAY` | no | Most AI calls for commentary per UTC day, default `250` |
| `AI_ASK_PER_MINUTE` | no | Most AI calls for Ask answers per minute, across all fans, default `5` |
| `AI_SUMMARY_PER_DAY` | no | Most AI calls for innings summaries per UTC day, default `60` |
| `TRUST_PROXY_HOPS` | no | Proxies in front of the server, default `1`. Used for the client's address in the failed-login limit when no `CF-Connecting-IP` header arrives (on Render, Cloudflare's header is used); `0` when reached directly |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | for wicket alerts | Web Push key pair, made once with `npx web-push generate-vapid-keys`. Without both, alerts are off and the app does not offer them. The private key is a secret |
| `VAPID_SUBJECT` | no | Sender identity for the push services (URL or `mailto:`), default the live site's URL |
| `WICKET_ALERT_MIN_GAP_MS` | no | Fewest milliseconds between two alerts to the same device, default `600000` (10 minutes) |

## Test logins

Signup always creates a **fan**. The only admin is the demo admin, created by the server from
environment variables at startup.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@krikbuzz.example` | `KrikbuzzAdmin-2026` |
| Fan | `fan@krikbuzz.example` | `KrikbuzzFan-2026` |

These work on the live site. They are demo-only accounts, so publishing their passwords is
intentional; the server resets them to these values on every start. Locally, use the passwords you
put in `server/.env`, or sign up for a new fan account.

## Deployment

Everything runs on free tiers and has to stay up unattended until 31 Jan.

| Part | Host | Notes |
| --- | --- | --- |
| Backend (API, WebSocket hub, simulator) | Render free web service, Singapore | Settings are recorded in [`render.yaml`](render.yaml) (it can also be created with New → Blueprint). Secrets (`MONGODB_URI`, demo passwords) are entered in the Render dashboard; `JWT_SECRET` is generated by Render; `CLIENT_ORIGIN` is the exact Vercel URL |
| Frontend | Vercel | Root directory `client`, environment variable `VITE_API_URL` = the backend URL, [`vercel.json`](client/vercel.json) sends every path to the app so links like `/match/demo` load directly |
| Database | MongoDB Atlas free cluster (M0) | Network access `0.0.0.0/0`, because Render's free plan has no fixed outbound IP |
| Keep-alive and alerts | UptimeRobot, `GET /api/status` every 5 min | Render's free plan sleeps after 15 min without inbound traffic; a sleeping server would stop the match. `/api/status` also returns 503 if the match stops bowling, so an alert email goes out even while the server still answers |
| CI | GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) | Server tests and the client build run on every push; Render deploys a commit only after they pass |

Render's 750 free hours a month cover exactly one service running all month (31 × 24 = 744), so
this is the only free service in the Render workspace. If Render restarts the service, the simulator
resumes the match from the balls stored in MongoDB.

### Two instances with Redis

One instance bowls the match; any number of others serve the API and WebSocket fans.

| Setting | Instance 1 | Instance 2 |
| --- | --- | --- |
| `MONGODB_URI`, `JWT_SECRET`, `REDIS_URL`, `CLIENT_ORIGIN` | same values | same values |
| `SIMULATOR_ENABLED` | `true` | `false` |

In the frontend, `VITE_WS_URLS` lists both backend URLs, comma separated: each fan's live connection
picks one at random and moves to the other if it fails. `/api/status` shows the `relay` on each
instance (Redis connected, other instances seen) and returns 503 if balls stop reaching it. On Render, put the second service in its own
workspace: two always-on free services in one workspace would use up its 750 hours halfway through
the month and take the live link down.

To try it locally with a Redis on port 6379:

```bash
cd server
PORT=4001 REDIS_URL=redis://127.0.0.1:6379 npm start
PORT=4002 REDIS_URL=redis://127.0.0.1:6379 SIMULATOR_ENABLED=false npm start     # second terminal
npm run loadtest -- --url ws://localhost:4001,ws://localhost:4002                # third terminal
```

Last run (27 Dec, one laptop, a ball every 0.4 s): 50 fans split between the two servers got balls
15–34 in order with no duplicates, each within 33 ms, and 10 fans who dropped off caught up exactly
on the other server. With Redis stopped for about 9 s mid-match, fans on both servers still got
every ball in order; on the second server the slowest took 0.96 s. A browser whose server was
stopped moved to the other one without missing a ball.

## Tests

```bash
cd server
npm test
```

289 tests in 15 files (293 with `REDIS_TEST_URL` set, as in CI, which repeats the two-instance tests
on a real Redis): the contract endpoints, auth and roles, the cricket rules and scoreboard, the
simulator, WebSocket replay and fan-out, predictions and scoring, rewards, chat with moderation and
the rate limit, the AI checks for commentary and Ask, wicket alerts, reactions, innings
summaries, the Redis relay and `/api/status`.
CI runs them, and the client build, on every push.

Tests never touch your real database: each test file starts its own in-memory MongoDB through
`mongodb-memory-server` (the first run downloads a MongoDB binary, so it is slower).

### Realtime load test

With the server running, this connects 50 WebSocket fans, checks that every fan receives every ball
in order within 1 second, then disconnects 10 fans and checks that they catch up exactly:

```bash
cd server
npm run loadtest                                                 # against http://localhost:4000
npm run loadtest -- --url wss://<backend-host> --clients 50      # against the deployed backend
```

Against the live backend (24 Dec, run from a home connection in India to Render in Singapore): all 50
fans received balls 95–104 in order with no duplicates, and all 10 reconnecting fans caught up
exactly. The first fan to the last fan received each ball within 483 ms at most, and balls never
arrived more than 2.5 s apart. The "server → fan" figure (p50 739 ms, p95 1006 ms) compares the
server's clock with the test machine's, and that machine's clock was about 0.6 s fast (measured
against time.google.com and against the server's own `Date` header), so the real delay was about
0.15 s typical and under 0.6 s at worst.

Repeated on 27 Dec after G1 and G2 went live: 50 fans got balls 77648–77655 in order with no
duplicates, the last fan at most 41 ms after the first, and all 10 reconnecting fans caught up exactly.

### Soak test

Checks that the server can run for weeks: it bowls 150 full games (about a day of balls at the real
pace) as fast as a local MongoDB allows, while 30 simulated fans keep joining, replaying, leaving and
vanishing without closing. It fails if storage grows past two games, any fan receives a ball out of
order, the hub keeps a fan that left, or memory keeps growing:

```bash
cd server
npm run soak -- --games 150 --fans 30     # uses (and then deletes) a local krikbuzz-soak database
```

Last run: 35,838 balls, 27,496 fan sessions (4,161 vanished without closing), 2.4 million balls
delivered, all in order; 304 balls stored at the end; heap 22.6 → 22.8 MB; 0 connections left.

## AI features

One AI client, shared by chat moderation, commentary and Ask. If the provider is down, out of
quota or not configured, each feature has a safe fallback, and the rest of the app keeps working.

### Chat moderation

Every chat message goes through these steps on the server, in this order:

1. **Logged in, valid text**: 1–280 characters, otherwise `401` / `400`.
2. **Rate limit**: at most 5 messages per fan in any 10 seconds, otherwise `429` with `Retry-After`.
   It is checked *before* moderation, so a rejected message still uses up a slot: moderation can
   never be used to get around the limit or to flood the AI provider.
3. **Local word list**: unambiguous abuse in English and Hindi written in Latin letters is rejected
   at once (`422`), without calling the AI, even when the AI is down.
4. **AI moderation**: the message is classified by the AI (insults, hate, sexual content, threats,
   spam, personal data). Rejected → `422` with the reason. Approved → stored and sent to every fan.

**Safe fallback when the AI cannot answer** (no key configured, provider down or out of quota,
timeout, or an answer that is not a clear yes/no): the message is **held**. It is stored with status
`held`, the sender gets `202` and "your message will appear once it has been checked", and nobody
else sees it. Every 15 s the server checks held messages again; approved ones are published,
rejected ones never are, and a message that still could not be checked after 10 minutes expires.
**No message is ever published without passing moderation.** After a provider failure the server
pauses AI calls for a while (as long as the provider asks, on a 429), so a provider outage holds
messages instantly instead of making every sender wait for a timeout.

### AI commentary

Every ball has a factual line ("Farhan Ali to Aarav Menon, FOUR") the moment it is bowled. A line of
commentary follows under it: written by the AI when it can, otherwise built by the server from the same
ball data.

- **Never blocks the feed.** The ball is stored and sent to every fan first; only then is it queued for
  the AI, in the background.
- **Grounded.** The AI only gets that ball's stored facts: who bowled to whom, the outcome, the
  batter's and bowler's figures, the score and the chase. Before a line is used, the server checks
  that every number in it is in those facts, every name is a player on that ball or a team, and it
  describes no wicket, six, four or boundary that did not happen. A line that fails is never shown.
- **Stored against the right ball.** A good line is saved on its ball in MongoDB first, then sent as a
  separate `commentary` WebSocket message carrying the ball's `seq` as `ballSeq`. A fan who
  reconnects gets it with the replayed ball. In the app an AI line carries an "AI" tag; a fallback
  line does not.
- **Within budget.** AI calls only while at least one fan is watching, at most
  `AI_COMMENTARY_PER_MINUTE` (default 4; balls that arrive meanwhile share the next call) and
  `AI_COMMENTARY_PER_DAY` (default 250), so commentary cannot use up the quota moderation needs.
  When a fan opens the match, balls from the 2 minutes before also get lines.
- **A line with every ball, straight away.** The AI writes lines in batches to stay inside the free
  quota, so they arrive 3 to 17 seconds after their ball. So that no ball sits there bare, every ball
  is stored and sent with a line the server writes itself: templates filled with that ball's stored
  facts, e.g. "Caught! Aditya Pillai falls to Rehan Qureshi. Kolkata Comets need 81 runs from 51
  balls." It is stored with `commentarySource: "template"` and shown without the "AI" tag, so it is
  never passed off as AI. When the AI line passes its checks it takes the template line's place
  (it fades in, tagged "AI"); an AI line is never replaced. Template lines go through the same
  checks as AI lines (tested over a whole simulated game).
- **Failure handling.** If the AI is down, not configured, slow, over budget, nobody is watching, or
  its line fails a check, the ball simply keeps its template line. When a fan opens the match, balls
  from the 2 minutes before get AI lines in place of theirs. Nothing else changes for fans.

### Ask the match

`POST /api/matches/:id/ask { question }` works in three separate steps:

1. **Retrieval**: the current game's balls are loaded from MongoDB.
2. **Statistics**: our code rebuilds the scoreboard and calculates a numbered fact sheet: scores, wickets
   fallen, run rates, extras, boundaries, sixes and fours in the game, fall of wickets, the last
   completed over ball by ball, top scorers, best bowling, partnerships, the chase and
   every player's figures. It is plain code, tested against totals added up independently from the
   public ball feed.
3. **Answer**: the AI gets the facts relevant to the question (a player's own figures only when the
   question names them) and writes the answer with placeholders such as `{F12}` instead of numbers.
   The server checks the draft, then fills in the values.

**How the AI is stopped from inventing stats:**

- It never writes a number. A digit or number word in its own words fails the check. Numbers only
  get into an answer through placeholders, which the server fills from facts our code calculated.
- It never calculates. Its instructions forbid it, and what fans ask about (runs needed, required
  rate, top scorer, best economy…) is already calculated.
- It can only use facts that exist, and only name players and teams in the match.
- A draft that fails a check is sent back with the reason, up to twice. If the third draft fails too, the
  fan gets "I couldn't put together an answer I could check", never the unchecked draft.
- If the facts don't cover a question (the toss, the venue, the weather, career records, who will
  win), the AI says so and the fan gets a fixed refusal.
- Every answer lists the facts it used (`facts`) and the ball it is up to date with (`asOf`). The app
  shows them under "Based on…".

**Limits:** a logged-in fan can ask 6 questions a minute; fans who are not logged in share 10 a
minute. AI calls for answers are capped by `AI_ASK_PER_MINUTE` (default 5). The same question about
the same ball is answered once and served to everyone from a cache. If the AI is unavailable, Ask
answers `503` "Ask the match is unavailable right now…".

**Voice:** in browsers with speech recognition (Chrome, Edge, Safari) a mic button asks the question
by voice and the answer is read aloud; "Listen" reads any answer.

### Innings summary

When an innings ends, the server calculates that innings' facts from the stored balls (score, top
scorer, best bowling, highest partnership, boundaries, extras…) and:

1. stores and sends a summary **our code** writes from them, so there is never a gap;
2. asks the AI for a headline and exactly 3 highlights, checks them, and replaces the first one,
   tagged "AI".

The AI writes placeholders instead of numbers, as in Ask, and may not write a player's name either:
names only come from the facts. Each highlight must use its own fact. A draft that fails is sent back
with the reason, up to twice; after that our own summary stays. AI calls are made only while a fan is
watching, at most `AI_SUMMARY_PER_DAY` (default 60); a summary written with nobody watching gets its
AI version when the next fan opens the match.

### Turning the AI on

The live app uses Google Gemini's free tier: `AI_MODEL=gemini-3.5-flash-lite` and
`AI_REASONING_EFFORT=low`, with the key from Google AI Studio in `AI_API_KEY`. Set them in
`server/.env` locally or in the Render dashboard (`AI_BASE_URL` only for another provider).

**Why this model:** I tested four models on Google's free tier with our real commentary and Ask
code, on stored balls. Gemini 4 Hydrogen returned empty replies (its thinking used up the reply
limit), Gemini 4 Helium took 11–30 s, Gemini 3.1 Flash-Lite often broke its JSON. Gemini 3.5
Flash-Lite with a low reasoning level passed: all 30 commentary lines passed the checks, the
brief's five example questions were answered from the facts, the toss, the winner and a prompt
injection were refused, and calls took about 1.5 s (3 s at most).

The server logs which provider and model it uses at startup, and
`GET /api/status` shows whether the AI is available, the last failed AI request (short reason and
time), its commentary calls today, and how many lines the AI and the fallback have written since
the server started. Each failed request is also logged with the provider's own error text, so the
server log says whether it was a rate limit, an overload or a timeout.

## API

All responses are JSON. Errors always have the shape `{ "error": "message", "details": [...] }`
(`details` only appears for validation errors).

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | — | Returns `{ "status": "ok" }` |
| GET | `/api/status` | — | `{ status, problems, database, uptimeSeconds, matches: [{ id, running, lastSeq, secondsSinceLastBall, fansConnected }], ai: { configured, available, lastFailure: { reason, at } | null, commentary, ask }, alerts: { enabled, wickets, sent, skippedRecentlyAlerted, expired, failed } }`. `503` with `status: "degraded"` if the database is disconnected or the match has stopped bowling (used by the uptime monitor) |
| POST | `/api/auth/signup` | — | `{ name, email, password }` → `201 { token, user }`. Always creates a `fan` |
| POST | `/api/auth/login` | — | `{ email, password }` → `200 { token, user }`. `401` for a wrong email or password (same message for both); `429` with `Retry-After` after 10 attempts for one email from one address in 15 minutes (a successful login resets the count) |
| GET | `/api/auth/me` | Bearer | `{ user }` for the token's owner (used to restore a session) |
| GET | `/api/matches` | — | `{ matches: [{ id, title, format, status, teams, latest: { seq, game, innings, battingTeam, score } }] }` |
| GET | `/api/matches/:id` | — | `{ match, scoreboard, recentBalls }`. The scoreboard is rebuilt from the stored balls of the current game, once per new ball, and shared by every page load until the next one |
| GET | `/api/matches/:id/balls?since=<seq>` | — | `{ balls: [...] }`: every stored ball with `seq > since`, ascending. `since` defaults to `0` |
| GET | `/api/matches/:id/summaries` | — | `{ summaries: [{ matchId, game, innings, battingTeam, score, headline, highlights: [{ text, facts }], source: "ai" \| "template", createdAt }] }`: the last two finished innings, newest first, always 3 highlights |
| POST | `/api/matches/:id/simulate` | Bearer, **admin** | `{ count?: 1–12 }` (default 1): bowls that many deliveries immediately → `201 { balls }` |
| POST | `/api/matches/:id/predictions` | Bearer | `{ innings: 1\|2, over: 0–19, bucket: "0-5"\|"6-10"\|"11+" }` → `201 { prediction }`. `over` is 0-based like balls. `409` once any ball of that over has been bowled, or for a second prediction on the same over |
| GET | `/api/matches/:id/predictions` | Bearer | `{ predictions: [...], next: { game, innings, over } \| null, record }`: your own predictions (newest first), the over to predict next, and your record `{ points, predictions, exact, close, streak, bestStreak, level: { id, name, at, next }, badges: [{ id, name, description, earned }] }` worked out from your scored predictions |
| GET | `/api/matches/:id/leaderboard?limit=<n>` | optional Bearer | `{ matchId, players, leaderboard: [{ rank, userId, name, points, predictions, exact, close, level: { id, name } }], me }`. Points are added up from the stored, server-scored predictions; `me` is your own entry when a token is sent. `limit` 1–100, default 20 |
| POST | `/api/matches/:id/chat` | Bearer | `{ text }` (1–280 characters) → `201 { status: "visible", message }` once moderation approves it (and it is sent to every fan), or `202 { status: "held", message }` if the AI could not check it yet (published later only if approved). `422` if moderation rejects it, `429` (with `Retry-After`) after 5 messages in 10 s |
| POST | `/api/matches/:id/reactions` | Bearer | `{ reaction: "fire"\|"clap"\|"wow"\|"sad" }` → `202 { status: "sent" }`. Not stored: each match's taps are added up and sent to every fan once a second as a `reactions` message. `429` (with `Retry-After`) after 5 taps in 3 s |
| GET | `/api/matches/:id/chat?limit=<n>` | — | `{ messages: [{ id, matchId, userId, name, text, createdAt }] }`: the latest published messages, oldest first. `limit` 1–100, default 50 |
| POST | `/api/matches/:id/ask` | optional Bearer | `{ question }` (1–200 characters) → `{ answer, answerable, facts: [{ label, value }], asOf: { game, seq, innings, score } }`. `answer` is built only from facts the server calculated; `answerable: false` when the data cannot answer. `429` over the limits, `503` if the AI is unavailable |
| GET | `/api/matches/:id/alerts` | — | `{ enabled, publicKey, minGapMinutes }`: whether wicket alerts are on, and the public key the browser subscribes with (`null` when off) |
| POST | `/api/matches/:id/alerts` | Bearer | `{ subscription: { endpoint, keys: { p256dh, auth } } }` (the browser's `PushSubscription`) → `201 { subscribed: true }`. Sending the same subscription again renews it. `400` unless the endpoint is a known browser push service, `409` past 5 devices per fan, `503` when alerts are off |
| DELETE | `/api/matches/:id/alerts` | Bearer | `{ endpoint }` → `204`. Removes only your own subscription |

`user` is always `{ id, name, email, role }`; the password hash is never returned.
Authenticated requests send `Authorization: Bearer <token>`.

A ball looks like this (`over` is 0-based, so `over: 4, ball: 3` is 4.3; `runs` are off the bat and
`extras` are wides, no-balls, byes and leg byes):

```json
{
  "matchId": "demo", "seq": 105, "game": 1, "innings": 1, "over": 4, "ball": 3,
  "battingTeam": "Bengaluru Blazers", "bowlingTeam": "Kolkata Comets",
  "batter": "Ishaan Rao", "nonStriker": "Vikram Desai", "bowler": "Neel Mukherjee",
  "runs": 4, "extras": 0, "extraType": null,
  "wicket": false, "wicketType": null, "dismissedBatter": null, "freeHit": false,
  "scoreAfter": {
    "runs": 41, "wickets": 1, "legalBalls": 27, "overs": "4.3", "runRate": 9.11, "target": null,
    "batters": [
      { "name": "Ishaan Rao", "runs": 22, "balls": 14, "fours": 3, "sixes": 1, "out": false },
      { "name": "Vikram Desai", "runs": 9, "balls": 8, "fours": 1, "sixes": 0, "out": false }
    ],
    "bowler": { "name": "Neel Mukherjee", "overs": "0.3", "runs": 7, "wickets": 0 }
  },
  "commentary": "FOUR! Ishaan Rao finds the boundary off Neel Mukherjee. Now on 22 off 14 balls.", "commentarySource": "template",
  "createdAt": "2026-12-23T08:00:00.000Z"
}
```

| Status | When |
| --- | --- |
| 400 | Validation failed (invalid email, password shorter than 8 characters, missing name…) |
| 401 | Missing, invalid or expired token; wrong email or password |
| 403 | Logged in but the role is not allowed (e.g. a fan calling an admin route) |
| 404 | Unknown match id |
| 409 | Signup with an email that already has an account; a prediction for an over that has started, an innings that is over, or an over you already predicted |
| 422 | A chat message rejected by moderation (`details[0].message` says why) |
| 429 | More than 5 chat messages in 10 s, more than 5 reactions in 3 s, or too many Ask questions (see [Ask the match](#ask-the-match)); `Retry-After` header and `retryAfterSeconds` say when to try again |
| 503 | `/simulate` called while the simulator is switched off; Ask while the AI is unavailable (with `Retry-After`) |

### WebSocket

`ws(s)://<backend>/ws?matchId=demo&since=<seq>`

- With `since`: every stored ball with `seq > since` is sent first, in order, then
  `{ "type": "replay_complete", "replayed": n, "lastSeq": n }`, then live balls.
- Without `since`: live balls only.
- Every ball is `{ "type": "ball", "seq": <integer>, ...the ball fields above }`. `seq` increases by 1
  per delivery and is never sent twice to the same connection.
- `{ "type": "presence", "watching": n }` reports how many fans are connected.
- `{ "type": "leaderboard", "settledOvers": [{ game, innings, over, runs, bucket }], "players": n, "leaderboard": [top 10] }`
  is sent when an over is complete and its predictions have been scored.
- `{ "type": "chat", "message": { id, matchId, userId, name, text, createdAt } }` is sent when a chat message is published.
- `{ "type": "commentary", "matchId", "game", "ballSeq": n, "text", "source": "ai" | "template" }` is sent when the commentary line for ball `ballSeq` has been stored. Ball messages already carry their template line (`commentary`, `commentarySource`), so this message normally brings the `ai` line that replaces it. It can arrive after the ball, or during a replay even before it, so the app keeps lines by `ballSeq`. An `ai` line is never replaced.
- `{ "type": "reactions", "matchId", "counts": { "fire": n, "clap": n, "wow": n, "sad": n } }` is sent at most once a second, with the reactions fans tapped in that second (only the ones that were tapped).
- `{ "type": "innings_summary", "summary": {…} }` is sent when an innings' summary has been stored: first ours, then the AI's (same shape as `/summaries`).
- Only ball messages have a `seq`; every other message type has none.
- Unknown match → HTTP 404 on the upgrade; missing `matchId` or invalid `since` → 400.

## AI usage log

I used an AI coding assistant throughout this build to draft code and tests faster. I reviewed
every change, and nothing was committed until it passed the checks listed below.

| Date | Area | How AI helped | Key decision | How I verified it |
| --- | --- | --- | --- | --- |
| 23 Dec | Project setup | Drafted the Express app/startup split, config loading and error handler | One Node process for API + WebSocket + simulator, so there is a single service to deploy | 3 contract tests (health, JSON 404, malformed JSON → 400); ran the server against local MongoDB and called `/api/health` with curl |
| 23 Dec | Client setup | Drafted the Vite/Tailwind config, theme tokens, layout and fetch wrapper | Navigation only lists pages that really exist, so there are no dead links | Production build; dev proxy check; screenshots at 390 px and 1280 px |
| 23 Dec | Auth (M1) | Drafted the auth service, middleware, tests and login/signup/profile pages | The JWT carries only the user id and the role is read from the database on every request; admins can only be created on the server | 27 automated tests (role escalation, duplicate-email race, forged/expired/`alg:none` tokens, fan → 403); curl against local MongoDB; scripted browser run of the login, logout and signup flows |
| 23 Dec | Simulator and scoreboard (M2) | Drafted the cricket rules engine, delivery generator, simulator loop, match API and tests | The scoreboard is never stored, only rebuilt from balls; a ball is saved before it is announced; one queue for all ticks so seq can't collide; old games pruned to fit the free database tier | 76 automated tests, incl. a hand-checked over with every extra type, innings/result rules and concurrent `/simulate` calls; broke the save-before-announce and queue logic on purpose to confirm the tests fail; ran the server, measured ~2.5 s gaps, hard-killed it and confirmed it resumed at the same score with contiguous seqs |
| 23 Dec | WebSocket hub and replay (M3) | Drafted the hub, the replay/live hand-off, the WebSocket tests and the load-test script | Register the fan before reading MongoDB, buffer live balls during the replay, dedupe by last sent seq; disconnect slow fans and let replay recover them | 14 WebSocket tests incl. both replay/live overlap races and 50 concurrent fans; broke the dedupe, the buffering and the register-first order on purpose to confirm each fails a test; load test with 50 fans: p95 13 ms, all reconnecting fans caught up exactly |
| 23 Dec | Reliability until 31 Jan | Drafted the status endpoint, the stuck-match watchdog, the soak test and the CI workflow | `/api/health` stays exactly as the contract says; a separate `/api/status` lets the uptime monitor alert on a stalled match; restart only when the database is fine but the match is stuck | 100 automated tests; removed the recovery broadcast on purpose to confirm its test fails; the first soak run found replays from very old seqs could skip part of a game being deleted mid-read, fixed and re-run clean |
| 23 Dec | Live match screen (M3) | Drafted the live-match hook, the score/crease/over/feed/scorecard components and a scripted browser check | Every ball carries its own score snapshot, so the screen updates from the WebSocket alone; the full scorecard is fetched only when opened or when an innings changes; celebrations only for balls that arrive live, not replayed ones | Production build; scripted headless-browser run at 390 px and 1280 px: balls arrive live, going offline shows Offline, coming back shows "caught up on 3 missed balls" and the feed matches the server's balls exactly (no gaps or duplicates); keyboard tab switching; no console errors |
| 24 Dec | Predictions and leaderboard API (M4) | Drafted the prediction model, the lock/scoring rules, the background scorer and the tests | The lock is decided from stored balls (a ball is stored before any fan sees it, so a fan who has seen an over start can never still predict it); the unique index, not application code, stops double predictions; scoring runs after the over in the background, only touches pending predictions, so running it twice changes nothing | 30 new tests (130 in total), incl. 10 simultaneous requests from one fan → exactly one stored; broke the lock, the unique index and the extras in the over's runs on purpose to confirm tests fail; ran the server and played a real over: 201, then 409 twice, then the leaderboard arrived over the WebSocket and the points matched the ball feed |
| 24 Dec | Predictions screen (M4) | Drafted the prediction card, the leaderboard tab, the predictions hook and a scripted browser check | The app only shows what the server decided: the over on offer follows the same rule as the server, points come from the server, and a refused pick shows the server's message and then the pick the server has; logged-out fans get a real "Log in to predict" link that returns them to the match | Production build; scripted headless-browser run against a local server: logged out → log in from the card → pick 6–10 → the over was bowled and "+10" appeared without reloading, equal to the server's points; leaderboard row equal to the server total; a pick made from another tab first → 409 message, then that pick shown; screenshots at 390 px and 1280 px; no console errors |
| 24 Dec | Chat and moderation (M5) | Drafted the chat service, the AI client, the moderation prompt and word list, the chat tab and the tests | Rate limit before moderation, so rejected messages count; a word list for clear abuse that works without the AI; when the AI cannot answer, hold the message and publish it only after a later check, never fail open; one OpenAI-compatible AI client so the provider is a setting, not code | 36 new tests (166 in total), incl. 10 simultaneous messages → exactly 5 accepted, and an AI outage → held → published after the AI is back; broke the rate-limit order, the slot counting and the hold-on-failure on purpose to confirm tests fail; ran the server with a local stand-in AI and drove the chat in a headless browser: post, another fan's message live in 18 ms, rejection with reason, held during an outage then published 15 s after recovery, 429 countdown |
| 24 Dec | AI commentary and Ask (M6) | Drafted the fact sheet, the Ask and commentary services, the checks, the Ask card with voice input, and the tests | The AI never writes a number: it answers with placeholders the server fills from facts our code calculated, and a draft that fails a check is never shown; every commentary line is checked against its ball (numbers, names, wickets, boundaries); commentary only runs while fans watch and within a budget, so moderation keeps its share of the quota | 46 new tests (212 in total), incl. facts checked against totals added up from the public ball feed, and a question that talks the AI into a made-up score; broke 9 guarantees on purpose to confirm tests fail (one test was too weak and was rewritten); ran the server with a local stand-in AI and drove it in a headless browser: answer matching the scoreboard, refusal, made-up number never shown, voice question answered aloud, commentary on the right ball, catch-up lines 0.5 s after opening, AI outage → clear message. A real model has not been tried yet (no key) |
| 25 Dec | Commentary fallback and more Ask facts | Drafted the template lines, the fallback paths in the commentary service, the new facts and the tests | My idea: fans should never see a ball without commentary, so when the AI cannot write a line the server fills a template from that ball's own data; it is stored as `template` and shown without the AI tag, so nothing is passed off as AI, and an AI line may replace a template, never the reverse. Also added the facts the brief's example questions need (wickets fallen, current run rate, sixes, the last over ball by ball) | 216 tests in total (the commentator tests were rewritten), incl. every template line of a whole simulated game passing the same checks as AI lines; broke 3 guarantees on purpose (a template overwriting an AI line, no fallback when the AI is down, no fallback for a line that fails a check) to confirm tests fail; reviewing the diff found that a template line that failed to build could throw into the simulator's ball event, so it now runs in the background, with a test that failed before the fix; ran the server without a key and checked in a headless browser that every new ball shows its stored template line with no AI tag; with the stand-in AI: all 15 browser checks pass and 12 AI lines arrived in 40 s over the WebSocket |
| 25 Dec | Real AI model | Drafted a script that runs our real commentary and Ask code against a model on stored balls, and the fixes it pointed to | Gemini 3.5 Flash-Lite on the free tier, chosen by testing four models on our own checks rather than by reputation; a low reasoning level and a 10 s timeout; budgets lowered to fit about 15 calls a minute and 500 a day | First run against the real model showed what the stand-in AI could not: replies slower than our 6 s timeout, commentary JSON cut off by the reply limit, and answers that used a fact twice or added "runs" after a value that already had it. After the fixes: 30/30 commentary lines passed the checks, the five example questions from the brief answered correctly, the toss, the winner and a prompt injection refused, 15/15 calls (median 1.5 s); 221 tests |
| 25 Dec | Live check and AI failure log | Drafted a script that watches the live match over the WebSocket, asks questions and posts chat messages on the live link, and the failure log line | The provider's own error text goes only to the server log (trimmed, key removed), because Render's logs are private; `/api/status` shows just the reason and the time, because a provider's error text can name the account's project | On the live link, with one fan watching for about 100 s: 42 AI lines, none rejected; one batch call failed and its 6 balls got template lines, but the server had not logged why, which is what this fixes. 5 questions answered from the facts and "who will win" refused; a clean chat message published and a spam message blocked with 422. 222 tests; removed the key removal on purpose to confirm its test fails |
| 25 Dec | Scaling: measuring before claiming | Drafted the load probes (memory per fan, time to reach every fan, page-load throughput), the scoreboard cache, the background-tab pause and the scaling section | Only claim what was measured: 10,000 fans on one laptop was not a valid test, so it is not claimed. The first bottleneck found was page loads reading the whole game, fixed by building the scoreboard once per new ball, keyed by the ball's id rather than its seq so a refilled database can never get an old one. Background tabs pause because Render's free plan includes only 5 GB of outbound traffic a month (checked on Render's and MongoDB's own limits pages) | Page loads 37 → 416 a second with byte-for-byte the same response; 5 new tests, and broke 3 cache guarantees on purpose to confirm tests fail; 3,300 page loads while balls arrived, none inconsistent; live free server with 1,000 test fans: all connected and the match kept bowling; 15 browser checks for the pause (paused after a minute, caught up with no gaps on return, no change for a short tab switch) |
| 25 Dec | Offline scorecard (PWA) | Drafted the service worker, the build step that gives it each build's file list, the saved-copy notice and the icons | Live data always comes from the network first; the saved copy is only a fallback and is always labelled with the time it was saved, so old data is never passed off as live. Only the public match data is saved, never anything sent with a login token. A hand-written worker instead of a plugin, since it is about 100 lines | 18 browser checks on a production build with the API on another address and both servers really stopped: opens offline with the saved scorecard and the notice, Offline badge, scorecard tab, then catches up with no gaps when the servers return; the browser reports the app installable. Two checks failed at first because the test script read the wrong element; fixed the script and re-ran |
| 25 Dec | Wicket alerts (Web Push) | Drafted the alert service, the subscription model and routes, the push handler in the service worker, the alerts card and the tests | Alerts only for fans who turn them on, and at most one every 10 minutes per device, so a collapse of three wickets in an over is one notification, not three. The device is marked as alerted before sending, so two quick wickets can never both get through. The server only accepts endpoints at the browsers' own push services, so it cannot be used to send requests to any other address. Subscriptions the push service reports gone are deleted, and unused ones expire after 30 days | 17 server tests, including the 10-minute gap, the push-service allowlist, a gone subscription being deleted and a failed send never stopping the match; five deliberate bugs put into the service were each caught. A browser check on a production build subscribed through the browser's real push service and got the notification for the next wicket. The first run failed only because the local demo password differs from the public one; the script now signs up its own fan |
| 26 Dec | UI pass | Drafted a script that screenshots every screen at phone and laptop size, logged out and in, and the layout changes it pointed to | Judged from the screenshots, not from the code: the laptop view was one narrow column with empty space on both sides, the home page was empty below the hero, the phone had the ball feed far below the fold. The page order stays the same on every screen size so keyboard and screen-reader order match what is seen. The "previous over" line is shown only when every ball of that over is loaded, since a fan who just opened the page has only the last few balls and a part over would show a wrong total | Screenshots before and after at 390 px and 1280 px; the previous-over total checked against the feed and the score; the profile record checked against the leaderboard API. The first "after" run overflowed sideways on phones (a swipeable row stretched the grid column); fixed and re-shot. Found and fixed an older bug on the way: the home card showed the last balls of the previous game at the start of a new one. The browser suites for alerts, background tabs and offline re-run on the new layout |
| 26 Dec | Failed-login limit | Drafted the limit, its tests and the proxy setting | Keyed by email and address, not email alone, so nobody can lock judges out of the public demo account; attempts counted before the password check so a burst gets no extra guesses; signup never limited for the load test. Render's proxy hop count isn't documented, so it is a setting (default 1) rather than an assumption baked into the code | 6 tests (lock after 10, success clears, other addresses and emails unaffected, a burst of 15 gets exactly 10 tries, 30 signups from one address); three deliberate bugs put into the limit were each caught. The first live test failed: the 11th attempt still got in, because Render's proxies vary from request to request, so the forwarded address changed every time. Switched to Cloudflare's `CF-Connecting-IP` header and re-tested on the live server: locked after 10 with `Retry-After`, a forged `X-Forwarded-For` ignored, a forged `CF-Connecting-IP` refused by Cloudflare itself (403), other emails unaffected |
| 26 Dec | Rewards and win celebration | Drafted the rewards rules, the celebration, the badge grid, the level strip and the tests | Rewards are derived on the server from the stored, scored predictions every time, never stored or sent by the browser, so they can't drift or be claimed. A celebration plays only for a change between two loads of the fan's record (never for old results on page load). Confetti is skipped with reduced motion | 6 server tests (levels, streaks in over order, each badge's rule, the API); a browser run on a production build: predicted, scored, celebration with the new badge, then profile and leaderboard. Building it showed a flaw in the existing scoring: the middle bucket is next to both others, so always picking 6–10 earns at least 3 points. That rule is the brief's own (10 for the right bucket, 3 for the one next to it), so it stays as specified. Three browser checks failed at first only because the test script read the wrong table and hidden text; fixed the script and re-ran |
| 26 Dec | A wicket pick, added and taken out | Drafted a second pick per over ("Wicket this over?") and a "close call by runs" scoring rule, then the clean-up that removed them | Re-reading the brief: it specifies one runs-bucket prediction per fan per over and the scoring rule (10 right bucket, 3 next to it). Both changes went beyond that contract, so they were taken out about an hour after going live. Simply undoing the code would have crashed the live server: the one-pick-per-over unique index cannot be rebuilt while a fan holds two picks for one over. So startup first deletes the removed feature's picks and its index, then rebuilds the original one | A test recreates the live database's state (two-pick index, a fan with both picks for one over), runs startup, and checks the wicket picks are gone, the original index is back and a second pick for the over is refused; checked on the live server after the deploy |
| 26 Dec | Navigation and match pages | Drafted the bottom bar, the shared match layout, the Predictions, Leaderboard and Fan Zone pages and a browser check | The live screen had six things competing for attention, so the leaderboard and chat moved to their own pages. Those pages sit inside one layout that holds the match's WebSocket, chat and Ask conversation, so switching pages never reconnects or drops a ball. Phones and tablets get a bottom bar (thumb reach); laptops keep the header links | 24 browser checks on a production build at 390 px and 1280 px: each page opens from the bar and from a deep link, the current page is marked, no sideways scrolling, a pick made on the Predictions page shows under "Your picks", and going Live → Predictions → Leaderboard → Fan Zone → Live opened no new WebSocket; no console errors |
| 26 Dec | Live screen layout | Drafted the new score layout, the recent-overs card, the scorecard changes and a browser check | The score reads top to bottom as the brief asks: teams, score, overs and run rate, then the chase as four figures instead of one long sentence. Earlier overs are listed only when every ball of them is loaded, checked for the innings' first over by adding its balls up to the score at its end. The open scorecard refreshes once per over or wicket, not every ball, so it stays current without a request per ball per fan | 19 browser checks at 390 px and 1280 px: Need, Balls left and Required rate worked out again from the score on screen; each earlier over's runs and deliveries equal the server's stored balls; the striker in the scorecard is the same as at the crease; the open scorecard updated on a wicket; no sideways scrolling, and no table scrolls inside a phone screen. One check failed at first because the test read the finished first innings; fixed the test and re-ran |
| 26 Dec | Prediction card | Drafted the choose-then-confirm card and a browser check | One tap used to send the pick at once, so a slip of the thumb could not be undone; now the fan chooses, sees "Lock in 6–10 runs" and confirms. The options are real radio buttons, so arrow keys and screen readers work without extra code. The card shows the over, the deadline, the status (open or locked in), the confirmation and the last result. The endpoint, the one-pick-per-over rule and the scoring did not change | 16 browser checks on a production build: logged out the only action is "Log in to predict"; choosing sends nothing; arrow keys move the choice; locking in stores exactly that pick on the server; a second pick for the same over still gets 409 from the server; the next over starts empty; the points shown equal the server's. The rewards and navigation suites re-run on the new card |
| 26 Dec | Leaderboard page | Drafted the avatars, the rank summary, the new table and a browser check | Avatars are the fan's initial with a colour from their user id, so the same fan looks the same on the leaderboard and in the chat, with no uploads to store or moderate. "Correct" means the right bucket, the same number the server already counts. A fan not yet on the board is told how to get on it instead of seeing nothing | 8 browser checks against a local server: a fan's pick scored by the server puts them on the board, highlighted and marked "You"; the rank, points and correct picks shown equal the leaderboard API; a fan with no scored picks gets the prompt and a link to predict; no sideways scrolling at 390 px; no console errors |
| 26 Dec | Ask the Match as a conversation | Drafted the conversation layout, the answer bubbles and a browser check, and taught my local stand-in AI the new suggested questions | The answers and refusals are exactly what the server returns; only the layout changed. The suggested questions are the four in the brief, and before using them I checked that the server's fact sheet really holds each answer (current run rate, wickets fallen, last completed over, top scorer). The conversation is kept in the match layout, so it is still there after visiting another page | 16 browser checks against a local server with the stand-in AI: each answer's value equals the fact it cites; a question about the toss gets the refusal; the conversation reads oldest to newest and scrolls to the newest; with the AI switched off the fan sees an error bubble, never an answer; no console errors. The live model is checked on the live link after the deploy |
| 26 Dec | Fan chat layout | Drafted the chat bubbles, the header with live status and a browser check | Only the look changed: messages still arrive over the match's WebSocket, and login, moderation and the rate limit are still enforced by the server. The fan's own messages are on the right so they are easy to find; everyone else has their avatar, name and time. The live status is the connection that actually delivers the chat, not a separate indicator | 11 browser checks against a local server with the stand-in AI: another fan's message appeared in 84 ms without reloading, with avatar, name and time; my message on the right marked "You"; an abusive message refused with the reason and never shown; the sixth message in 10 s got the countdown; no sideways scrolling at 390 px; no console errors |
| 27 Dec | Home page | Drafted the quick-access tiles, the welcome line and a browser check | The home page shows the one real match with a Watch live button, then one tap to each thing a fan does (predict, leaderboard, fan zone). No extra or made-up matches. The feature list was cut from six items to four, because predicting and chatting now have their own tiles | 10 browser checks at 390 px and 1280 px: the live card shows the real score; the three tiles open their pages; a logged-in fan is welcomed by first name; no sideways scrolling; no console errors |
| 27 Dec | Page transitions and reduced motion | Drafted the page fade, a fix for every animation that moved, and a browser check that samples the page while it animates | A page transition keyed on the address would rebuild the match layout and drop the live connection on every tap, so the app-level fade keys on the section (all match pages count as one) and the match layout fades only the page below it. The test caught a real fault: with "reduce motion" on, the library skips the slide but still applied the starting offset, so pages, new balls and the score sat a few pixels off and then jumped. Every animation now starts in place when reduced motion is on | Browser check with the OS preference emulated: with normal motion the same sampling sees pages, balls and chips move; with reduced motion, five seconds of live play and a page change showed no movement or scaling at all, only fades. The navigation suite re-ran to confirm switching pages still opens no new WebSocket |
| 27 Dec | Suggested questions on the live model | Drafted a check that asks the suggested questions on the live site, a local script that asks them against the real model, and the two server changes it led to | The live site once answered "What happened in the last over?" with "couldn't put together an answer I could check". The live counts showed why: about one draft in four is sent back (most often for using a fact twice), so with one retry about one question in ten ended unchecked. A third draft costs an extra call only when two drafts fail, and the checks themselves stay exactly as strict. The same runs showed "In the the 19th over" when a value starts with "the", so a doubled "the", "a" or "an" is now removed after the values are filled in | Live site: all four suggested questions answered from the facts they cite (top scorer, run rate 8.87, 3 wickets, the last over), deep links, the demo fan's picks and rank equal to the API, no console errors. Locally against the real model, 8 of 8 answered, one after a retry. 2 new tests (260 in total); setting the attempts back to two and removing the article fix each made a test fail. One live check failed at first because my script split fact labels at the wrong colon; fixed the script and re-ran |
| 27 Dec | Commentary waiting note | Drafted a script that watched the live feed for three minutes, and the note | I noticed balls with no commentary and lines appearing six at a time. The live watch showed why: to stay inside the free AI quota the server writes lines for up to 6 balls in one call about every 15 s, so lines arrive 3 to 17 s after their ball (71 of 72 balls got an AI line, the other a template line after failing its checks). Rather than spend more quota or send every fan an extra message per ball, the newest balls now say "Commentary on its way…" until their line arrives. It does not say "AI", because the line may turn out to be a template one | Browser check with the local stand-in AI: a new ball shows the note, the note is replaced when its line arrives, balls older than the newest seven never show it, screen readers skip it; no console errors |
| 27 Dec | Shorter live page on phones | Drafted the one-line Ask link, the Fan Zone switch and the test changes, after a fresh screenshot pass of every page | The screenshots showed the full Ask panel and the alerts between the prediction card and the commentary on a phone, so fans scrolled a whole screen to reach the balls. On phones the live page now has a one-line "Ask the match" link instead, and Fan Zone shows chat or Ask with a switch, so neither is buried under the other; laptops keep both side by side. The conversation is the same one everywhere | Browser checks at 390 px: the live page shows the link and not the panel, the link opens Fan Zone on Ask with the chat hidden, the switch goes both ways, and every Ask check still passes there; the navigation suite re-run. One check failed at first because it typed into the Ask box that is now hidden on the phone live page; moved that step to Fan Zone and re-ran |
| 27 Dec | Commentary with every ball | Drafted the change that stores each ball with its template line, the updated commentator tests and a browser check | The waiting note still looked empty: up to six balls in a row said "Commentary on its way…". I wanted every ball to come with a line straight away. The template line our code already writes from the ball's facts now goes out inside the ball message, and the AI line takes its place when it passes its checks. That costs no extra message and no extra quota, and a fan who reconnects gets the line with the replayed ball. The template line has no "AI" tag, so nothing is passed off as AI. The waiting note is gone | 263 server tests pass, including new ones for a ball whose line cannot be built (it is still stored and sent); removing the line from the simulator fails two of them. Browser check at match speed: all 6 new balls had a line the moment they appeared, each then got its AI line, the note never showed, and after a reload the newest 20 balls all had a line; no console errors |
| 27 Dec | Last screen pass | Screenshots of every page at phone and laptop size, and the three fixes | I went through every screen once more. Three things looked off: the Send button in chat turned a muddy olive when the box was empty, so a disabled main button is now plain grey (it keeps its colour while busy); chat showed only the time, so a message from an earlier day now shows its date too; and on a laptop the over card was too narrow for six balls, so the scorecard and over cards now share the width evenly | Browser checks after the change: chat 11/11, live screen 19/19, navigation 24/24, prediction card 16/16; screenshots of every page with no console errors |
| 27 Dec | Match insights | Drafted the score chart, the win predictor and the script that fitted it, the latest-ball panel, the folded overs and the audio commentary switch | I wanted the live page to tell the story of the game, not just the score. For the win predictor I did not want a guessed formula, so I had the script play 1,500 games with the server's own simulator and fit six numbers to about 110,000 match states, then checked it: when it says 70 to 80%, that side won 75% of the time. The first fit was about 10 points too low in the last two overs, so I added a term for it; it can still be a few points too sure at the very end, and the code says so. The chart reads the whole game once from the existing replay endpoint (no new API), so it matches the scorecard. Older overs fold away so the feed stays short, and audio commentary uses the phone's own speech, so it costs no AI calls | Fit checked on the simulated games (buckets above); sample states checked by hand (needing 2 off the last over with 8 wickets left: 97%). Browser on a production build: chart, predictor and folded overs on phone and laptop, live screen 19/19, navigation 24/24, every new ball still arrives with its line and gets its AI line |
| 27 Dec | Live reactions | Drafted the reactions endpoint, its tests, the reaction bar with the floating emoji and a browser check with two fans | I wanted fans to feel the moment together without typing. My worry was cost: sending every tap to every fan grows with taps times fans, which is exactly what breaks at 100,000 fans. So the server only adds taps up and sends one message per match a second, and nothing is stored because a reaction only matters in that moment. Logged-in fans only, 5 taps every 3 s, the same kind of limit as chat | 4 server tests (login needed, only the four reactions, one message a second with the counts, the limit per fan); browser check 12/12, including audio commentary on and off with the speech stubbed |
| 27 Dec | Light theme | Drafted the light colours, the header switch, the early theme script and a browser check | I wanted a light theme without a second set of styles in every component. All the colours are theme variables, so the light theme turns the grey scale around in one place and every page follows. Two things needed care: text on the lime buttons must stay dark in both themes, so it has its own colour now, and lime or amber text is unreadable on white, so it gets a darker shade in light mode. Dark stays the default because it is the brand | Browser check 10/10: dark by default, one tap to light, text dark, lime buttons keep dark text, the browser bar colour follows, still light after a reload and set before the app runs, back to dark; screenshots of every page in light mode with no console errors |
| 27 Dec | Tidier score panel and a warmer light theme | Drafted the new score panel footer and the light colours | Looking at the live page, the score panel had become a stack of rows: score, chase, predictor with its explanation, reactions. I grouped it: the score on top, the chase strip, and one footer with the win predictor on the left and reactions on the right (stacked on a phone), with the explanation moved into an info icon. The light theme looked too plain white, so the page now has a soft lime and mint tint, and cards lift off it with a light green shadow | Theme check 10/10, reactions 12/12 and live screen 19/19 after the change; screenshots of every page in light mode with no console errors |
| 27 Dec | While you were away | Drafted the missed-balls section and a browser check that cuts the connection | The replay already brought back every missed ball, but a fan who comes back only saw a short notice and had to work out what happened. Now the page says it plainly: "While you were away: 15 balls", the runs and wickets in that time, the score before and after, every missed ball as a chip and the latest six in words. It uses the balls the replay just delivered, so it needs nothing new from the server, and it stays until the fan dismisses it | Browser check 10/10: the connection cut for 9 s while balls were bowled, then on reconnect the section listed all 15 missed balls with the right score change, stayed while new balls arrived, and dismissed; offline 18/18 and background tab 15/15 still pass |
| 27 Dec | Polish pass | Drafted the new boundary and wicket celebration and the styling changes | The FOUR, SIX and WICKET celebration covered the score with a blurred overlay for over a second, right when fans most want to see it. Now a soft sweep of colour crosses the panel and a pill pops in over the top row, and the score stays readable the whole time. I also gave the scoreboard a thin strip in the two teams' colours, gave cards in the dark theme a little depth so both themes look finished, made the prediction buckets lift on hover and glow when picked, lined up the batter and bowler tables with the striker clearly marked, and softened the tabs and the feed rows. No feature, route or data changed. The reduced-motion check caught that ball rows in the grouped feed still slid when a new ball arrived; they now only fade | Browser checks: a live SIX and WICKET caught mid-celebration on phone (dark) and laptop (light), and the pill never overlaps the score; reduced motion 5/5 after the fix; live screen 19/19, prediction card 16/16, navigation 24/24; build passes |
| 27 Dec | Two server instances with Redis (G1) | Drafted the relay, the hub changes, the tests and the two-server load test | Redis pub/sub forgets messages, so it only carries the news and MongoDB stays the truth: a skipped seq, a lost connection or a silent channel makes the instance read the missing balls from the database. Relayed events get their own names so scoring, alerts and AI commentary run once, on the instance that bowls | 15 tests, the main ones against both a stand-in and a real Redis; two separate server processes with 50 fans split between them and fans reconnecting on the other server; Redis stopped mid-match and started again. The first run showed a ball 3 s late when Redis went away, so the relay now switches to MongoDB at once (under 1 s) |
| 27 Dec | Innings summary (G2) | Drafted the summary service, its checks, the tests and the summary card | The same rule as Ask (the AI writes placeholders, the server fills in the numbers), plus a stricter one: the AI may not write a player's name either, so an innings can't be credited to the wrong player. Our own summary goes out first, so an AI failure never leaves a gap | 11 tests; real Gemini on five simulated innings (all five passed the checks, one needed a second draft). An earlier run had failed three drafts with broken JSON, so the reply limit was raised and the headline rule reworded; screenshots at 390 px and 1280 px |

### Where I didn't use AI

- **Accounts, secrets and deployment.** I created and set up the MongoDB Atlas cluster, the Render
  service, the Vercel project, the Gemini API key and the UptimeRobot monitor myself, and entered
  every secret (database URI, JWT secret, AI key, push keys) directly in the dashboards and my local
  `.env`. No secret was ever pasted into an AI tool.
- **Running it in production.** I watch the live service: Render's deploy events and billing
  (bandwidth against the free 5 GB), the GitHub CI results, and the uptime alert emails. I switched
  Render to deploy only after the CI checks pass.
- **Product decisions.** The AI commentary was my call: I didn't want fixed, predefined lines between
  balls, so the app writes commentary with the AI. Our own labelled line shows the moment a ball
  lands, so no ball is ever bare, and the AI line takes its place a few seconds later. I also decided against adding more matches before submission, because the brief scores
  one live match and every extra simulator would use the free database and AI quotas.
