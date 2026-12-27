// Every setting that changes between machines (local, test, production) lives here.
// Other modules import `config` instead of reading process.env directly, so there is
// exactly one place to look when a setting is wrong.
//
// Locally the values come from server/.env (loaded by `node --env-file-if-exists=.env`).
// In production they are set in the hosting provider's dashboard.

function splitList(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// Demo accounts for reviewers. An account is only created when both its email and password are set.
function readDemoAccounts() {
  const accounts = [
    {
      name: 'Demo Admin',
      email: process.env.DEMO_ADMIN_EMAIL,
      password: process.env.DEMO_ADMIN_PASSWORD,
      role: 'admin',
    },
    {
      name: 'Demo Fan',
      email: process.env.DEMO_FAN_EMAIL,
      password: process.env.DEMO_FAN_PASSWORD,
      role: 'fan',
    },
  ];
  return accounts
    .filter((account) => account.email && account.password)
    .map((account) => ({ ...account, email: account.email.trim().toLowerCase() }));
}

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  mongodbUri: process.env.MONGODB_URI ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  // Set on every instance when running more than one: match events are shared through this Redis
  // (services/matchRelay.js). Empty = a single instance, which needs no Redis.
  redisUrl: process.env.REDIS_URL ?? '',
  // Browser origins allowed to call the API (the Vercel URL in production).
  clientOrigins: splitList(process.env.CLIENT_ORIGIN ?? 'http://localhost:5173'),
  demoAccounts: readDemoAccounts(),
  // The brief requires at least one ball every 3 s; 2.5 s leaves a safety margin for timer jitter.
  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 2500),
  // AI provider: any OpenAI-compatible chat-completions API (Groq, Google Gemini's OpenAI
  // endpoint, …). Without a key and a model the AI is "unavailable": chat messages are held
  // instead of being published unchecked (see services/chat.service.js).
  ai: {
    apiKey: process.env.AI_API_KEY ?? '',
    baseUrl: (process.env.AI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/+$/, ''),
    model: process.env.AI_MODEL ?? '',
    reasoningEffort: process.env.AI_REASONING_EFFORT ?? '',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 10_000),
    // Shares of the provider's quota. Commentary only runs while fans are watching; set its limits
    // well below the provider's so moderation and Ask always have room (see ARCHITECTURE.md).
    // The defaults fit a free tier of about 15 calls a minute and 500 a day.
    commentaryPerMinute: Number(process.env.AI_COMMENTARY_PER_MINUTE ?? 4),
    commentaryPerDay: Number(process.env.AI_COMMENTARY_PER_DAY ?? 250),
    askPerMinute: Number(process.env.AI_ASK_PER_MINUTE ?? 5),
    // Innings summaries (up to 3 calls each, only while fans are watching).
    summaryPerDay: Number(process.env.AI_SUMMARY_PER_DAY ?? 60),
  },
  // How many proxies sit between the internet and this server. Express then reads the client's
  // address from the last X-Forwarded-For entry its proxy added. Used to limit failed logins per
  // address when no CF-Connecting-IP header arrives (see auth.controller.js). 0 = no proxy.
  trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? 1),
  // Wicket alerts (Web Push). Without both VAPID keys the alerts are switched off and the app does
  // not offer them. The subject identifies the sender to push services (a URL or mailto:).
  push: {
    publicKey: process.env.VAPID_PUBLIC_KEY ?? '',
    privateKey: process.env.VAPID_PRIVATE_KEY ?? '',
    subject: process.env.VAPID_SUBJECT ?? 'https://krikbuzz-live-sand.vercel.app',
    // The demo match loses a wicket about every minute, so each device gets at most one alert per gap.
    minGapMs: Number(process.env.WICKET_ALERT_MIN_GAP_MS ?? 10 * 60_000),
  },
};

// Called once at startup. Failing fast with a clear message is better than
// starting a server that breaks on the first request.
export function assertRequiredConfig() {
  const missing = [];
  if (!config.mongodbUri) missing.push('MONGODB_URI');
  if (!config.jwtSecret) missing.push('JWT_SECRET');

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Copy server/.env.example to server/.env and fill them in.',
    );
  }
}
