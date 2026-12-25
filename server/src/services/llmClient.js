// A small client for any OpenAI-compatible chat-completions API (Groq, Google Gemini's OpenAI
// endpoint, OpenRouter, …): the provider is chosen by AI_BASE_URL, AI_API_KEY and AI_MODEL.
//
// Every failure (no key, network error, timeout, HTTP error, unexpected response) becomes an
// AiUnavailableError, so callers handle "the AI could not answer" in exactly one way.
// After a failure the client pauses for a while (longer when the provider says it is over its
// rate limit) and fails instantly during the pause, instead of making every caller wait for a
// timeout from a provider that is down or out of quota.

const DEFAULT_PAUSE_MS = 15_000;
const MAX_PAUSE_MS = 5 * 60_000;

export class AiUnavailableError extends Error {
  constructor(message, { status = null } = {}) {
    super(message);
    this.name = 'AiUnavailableError';
    this.status = status;
  }
}

export class LlmClient {
  constructor({ apiKey, baseUrl, model, reasoningEffort = '', timeoutMs = 10_000, fetchImpl = globalThis.fetch, now = Date.now }) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.model = model;
    // How long a reasoning model thinks before answering (e.g. 'low': much faster replies). Sent only
    // when set, because not every provider or model accepts it.
    this.reasoningEffort = reasoningEffort;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.pausedUntil = 0;
    // The last failed request, for /api/status: a short reason and when it happened.
    this.lastFailure = null;
  }

  get configured() {
    return Boolean(this.apiKey && this.model && this.baseUrl);
  }

  // False while there is no key, or during a pause after a failure.
  isAvailable() {
    return this.configured && this.now() >= this.pausedUntil;
  }

  // Sends one system + user message and returns the model's text reply.
  async complete({ system, user, maxTokens = 300, temperature = 0 }) {
    if (!this.configured) throw new AiUnavailableError('The AI provider is not configured');
    if (this.now() < this.pausedUntil) throw new AiUnavailableError('The AI provider is paused after recent failures');

    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature,
          max_tokens: maxTokens,
          ...(this.reasoningEffort && { reasoning_effort: this.reasoningEffort }),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
      throw timedOut
        ? this.fail('timed out', { pauseMs: DEFAULT_PAUSE_MS, detail: `no reply within ${this.timeoutMs} ms` })
        : this.fail('could not be reached', { pauseMs: DEFAULT_PAUSE_MS, detail: error.cause?.code ?? error.message });
    }

    if (!response.ok) {
      // 429 = over the rate limit or out of quota: wait as long as the provider asks.
      const retryAfterSeconds = Number(response.headers.get('retry-after'));
      const pauseMs =
        response.status === 429 && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
          ? Math.min(MAX_PAUSE_MS, retryAfterSeconds * 1000)
          : DEFAULT_PAUSE_MS;
      const detail = await response.text().catch(() => '');
      throw this.fail(`answered with HTTP ${response.status}`, { pauseMs, detail, status: response.status });
    }

    const data = await response.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || text.trim() === '') {
      const detail = data ? `finish_reason: ${data.choices?.[0]?.finish_reason ?? 'none'}` : 'the reply was not JSON';
      throw this.fail('sent an empty or unexpected reply', { detail });
    }
    return text.trim();
  }

  pause(ms) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }

  // Pauses if asked to, records and logs the failure, and returns the error for the caller to throw.
  // The log line keeps the provider's own words (trimmed, with the key taken out) because they say
  // what actually went wrong (rate limit, overload, bad request). /api/status is public, so it only
  // gets the short reason: a provider's error text can name the account's project.
  fail(reason, { pauseMs = 0, detail = '', status = null } = {}) {
    if (pauseMs > 0) this.pause(pauseMs);
    this.lastFailure = { reason, at: new Date(this.now()).toISOString() };
    let words = String(detail).replace(/\s+/g, ' ').trim();
    if (this.apiKey) words = words.replaceAll(this.apiKey, '[key]');
    const paused = pauseMs > 0 ? `; paused for ${Math.round(pauseMs / 1000)} s` : '';
    console.warn(`[ai] request failed: ${reason}${paused}${words ? ` (${words.slice(0, 300)})` : ''}`);
    return new AiUnavailableError(`The AI provider ${reason}`, { status });
  }
}
