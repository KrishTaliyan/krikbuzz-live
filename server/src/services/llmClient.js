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
      this.pause(DEFAULT_PAUSE_MS);
      const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
      throw new AiUnavailableError(timedOut ? 'The AI provider timed out' : 'The AI provider could not be reached');
    }

    if (!response.ok) {
      // 429 = over the rate limit or out of quota: wait as long as the provider asks.
      const retryAfterSeconds = Number(response.headers.get('retry-after'));
      const pauseMs =
        response.status === 429 && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
          ? Math.min(MAX_PAUSE_MS, retryAfterSeconds * 1000)
          : DEFAULT_PAUSE_MS;
      this.pause(pauseMs);
      throw new AiUnavailableError(`The AI provider answered with HTTP ${response.status}`, { status: response.status });
    }

    const data = await response.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || text.trim() === '') {
      throw new AiUnavailableError('The AI provider sent an empty or unexpected reply');
    }
    return text.trim();
  }

  pause(ms) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }
}
