import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ChatMessage } from '../src/models/ChatMessage.js';
import { ChatService, HOLD_MAX_MS } from '../src/services/chat.service.js';
import { AiUnavailableError, LlmClient } from '../src/services/llmClient.js';
import { findBlockedTerm } from '../src/services/moderationBlocklist.js';
import { Moderator, parseModerationReply } from '../src/services/moderation.service.js';
import { SlidingWindowLimiter } from '../src/utils/slidingWindowLimiter.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';

// A stand-in for the AI provider: answers with `reply`, or fails when `down` is true.
function createFakeLlm() {
  const llm = {
    reply: '{"allowed": true}',
    down: false,
    isAvailable: () => !llm.down,
    complete: vi.fn(async () => {
      if (llm.down) throw new AiUnavailableError('The AI provider timed out');
      return llm.reply;
    }),
  };
  return llm;
}

let llm;
let events;
let chat;
let app;
let clock;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  llm = createFakeLlm();
  events = new EventEmitter();
  clock = Date.now();
  chat = new ChatService({ moderator: new Moderator({ llm }), events, now: () => clock });
  app = createApp({ chat });
});

let fanNumber = 0;
async function signupFan(name) {
  fanNumber += 1;
  const response = await request(app).post('/api/auth/signup').send({ name, email: `chat${fanNumber}@example.com`, password: 'fan-pass-123' });
  return { token: response.body.token, id: response.body.user.id, name };
}

const say = (fan, text) => request(app).post('/api/matches/demo/chat').set('Authorization', `Bearer ${fan.token}`).send({ text });
const published = () => {
  const messages = [];
  events.on('broadcast', (event) => messages.push(event));
  return messages;
};

describe('rate limiter', () => {
  it('allows 5 actions per 10 s per key, on a sliding window', () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter({ limit: 5, windowMs: 10_000, now: () => now });
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.tryConsume('fan').allowed).toBe(true);
      now += 1000;
    }
    // 6th at t = 5 s: refused until the first one (t = 0) is 10 s old.
    expect(limiter.tryConsume('fan')).toEqual({ allowed: false, retryAfterMs: 5000 });
    expect(limiter.tryConsume('another fan').allowed).toBe(true);
    now = 10_000;
    expect(limiter.tryConsume('fan').allowed).toBe(true);
    expect(limiter.tryConsume('fan').allowed).toBe(false);
  });
});

describe('local word list', () => {
  it.each(['you are a chutiya', 'F*U*C*K this… actually just fuuuuck', 'what a b1tch', 'Madarchod umpire', 'BHOSDIKE'])(
    'blocks %j',
    (text) => expect(findBlockedTerm(text)).not.toBeNull(),
  );

  it.each(['What a shot!', 'This class of batting is special', 'assessment of the pitch', 'Scunthorpe fan here', 'useless bowling today', '6 6 6 4 1'])(
    'allows %j',
    (text) => expect(findBlockedTerm(text)).toBeNull(),
  );
});

describe('reading the AI moderation reply', () => {
  it('accepts a clear yes or no, with or without extra text around the JSON', () => {
    expect(parseModerationReply('{"allowed": true}')).toEqual({ allowed: true });
    expect(parseModerationReply('Sure: {"allowed": false, "category": "hate"}')).toEqual({ allowed: false, category: 'hate' });
    expect(parseModerationReply('{"allowed": false, "category": "made-up"}')).toEqual({ allowed: false, category: 'other' });
  });

  it('treats anything unclear as "could not decide"', () => {
    for (const reply of ['Looks fine to me', '{"allowed": "yes"}', '{allowed: true}']) {
      expect(() => parseModerationReply(reply)).toThrow(AiUnavailableError);
    }
  });
});

describe('AI client', () => {
  const okResponse = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

  it('calls an OpenAI-compatible chat-completions endpoint', async () => {
    const fetchImpl = vi.fn(async () => okResponse('{"allowed": true}'));
    const client = new LlmClient({ apiKey: 'test-key', baseUrl: 'https://ai.example/v1', model: 'test-model', fetchImpl });
    expect(await client.complete({ system: 'rules', user: 'hello' })).toBe('{"allowed": true}');

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(options.body)).toMatchObject({ model: 'test-model', temperature: 0, messages: [{ role: 'system' }, { role: 'user', content: 'hello' }] });
  });

  it('asks for a reasoning level only when one is configured', async () => {
    const fetchImpl = vi.fn(async () => okResponse('ok'));
    const plain = new LlmClient({ apiKey: 'k', baseUrl: 'https://ai.example/v1', model: 'm', fetchImpl });
    const quick = new LlmClient({ apiKey: 'k', baseUrl: 'https://ai.example/v1', model: 'm', reasoningEffort: 'low', fetchImpl });
    await plain.complete({ system: 's', user: 'u' });
    await quick.complete({ system: 's', user: 'u' });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).not.toHaveProperty('reasoning_effort');
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).reasoning_effort).toBe('low');
  });

  it('is unavailable without a key, and never calls the network', async () => {
    const fetchImpl = vi.fn();
    const client = new LlmClient({ apiKey: '', baseUrl: 'https://ai.example/v1', model: 'm', fetchImpl });
    expect(client.isAvailable()).toBe(false);
    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow(AiUnavailableError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('pauses after the provider says it is over its limit, then tries again', async () => {
    let now = 0;
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 429, headers: { 'retry-after': '30' } }));
    const client = new LlmClient({ apiKey: 'k', baseUrl: 'https://ai.example/v1', model: 'm', fetchImpl, now: () => now });

    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow('HTTP 429');
    expect(client.isAvailable()).toBe(false);
    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow(AiUnavailableError);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // failed instantly during the pause

    now = 30_000;
    fetchImpl.mockImplementation(async () => okResponse('ok'));
    expect(await client.complete({ system: 's', user: 'u' })).toBe('ok');
  });

  it('gives up after its timeout', async () => {
    const fetchImpl = vi.fn((url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    const client = new LlmClient({ apiKey: 'k', baseUrl: 'https://ai.example/v1', model: 'm', timeoutMs: 50, fetchImpl });
    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow('timed out');
    expect(client.lastFailure.reason).toBe('timed out');
  });

  it('logs why a request failed, without the key, and keeps only a short reason for /api/status', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const body = '{"error": {"code": 503, "message": "The model is overloaded. Request from key secret-key-123."}}';
    const fetchImpl = vi.fn(async () => new Response(body, { status: 503 }));
    const at = Date.parse('2026-12-25T15:00:00Z');
    const client = new LlmClient({ apiKey: 'secret-key-123', baseUrl: 'https://ai.example/v1', model: 'm', fetchImpl, now: () => at });

    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow('HTTP 503');
    const line = warn.mock.calls.at(-1).join(' ');
    expect(line).toContain('HTTP 503; paused for 15 s');
    expect(line).toContain('The model is overloaded');
    expect(line).not.toContain('secret-key-123');
    expect(client.lastFailure).toEqual({ reason: 'answered with HTTP 503', at: '2026-12-25T15:00:00.000Z' });

    fetchImpl.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }), { status: 200 }));
    client.pausedUntil = 0;
    await expect(client.complete({ system: 's', user: 'u' })).rejects.toThrow('empty or unexpected reply');
    expect(warn.mock.calls.at(-1).join(' ')).toContain('finish_reason: length');
    warn.mockRestore();
  });
});

describe('POST /api/matches/:id/chat', () => {
  it('requires a logged-in fan', async () => {
    const response = await request(app).post('/api/matches/demo/chat').send({ text: 'hello' });
    expect(response.status).toBe(401);
  });

  it.each([
    ['an empty message', ''],
    ['only spaces', '   \n  '],
    ['a message over 280 characters', 'a'.repeat(281)],
    ['a missing text', undefined],
  ])('rejects %s with 400', async (_label, text) => {
    const fan = await signupFan('Validator');
    const response = await say(fan, text);
    expect(response.status).toBe(400);
    expect(llm.complete).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown match', async () => {
    const fan = await signupFan('Lost');
    const response = await request(app).post('/api/matches/nope/chat').set('Authorization', `Bearer ${fan.token}`).send({ text: 'hi' });
    expect(response.status).toBe(404);
  });

  it('stores an approved message and publishes it to every fan', async () => {
    const sent = published();
    const fan = await signupFan('Asha');
    const response = await say(fan, '  What   a  catch!  ');

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ status: 'visible', message: { name: 'Asha', text: 'What a catch!', userId: fan.id } });
    // Compared as JSON, the form in which it travels over the WebSocket.
    expect(JSON.parse(JSON.stringify(sent))).toEqual([{ matchId: 'demo', message: { type: 'chat', message: response.body.message } }]);
    expect(sent[0].message).not.toHaveProperty('seq'); // only ball messages carry seq
    expect(await ChatMessage.countDocuments({ status: 'visible' })).toBe(1);
  });

  it('rejects a message the AI flags with 422, keeps it out of the chat and does not publish it', async () => {
    const sent = published();
    llm.reply = '{"allowed": false, "category": "harassment"}';
    const fan = await signupFan('Bilal');
    const response = await say(fan, 'the keeper is a clown and so are his fans');

    expect(response.status).toBe(422);
    expect(response.body.details[0].message).toMatch(/insults or harasses/);
    expect(sent).toEqual([]);
    expect(await ChatMessage.findOne().lean()).toMatchObject({ status: 'rejected', moderation: { source: 'ai', category: 'harassment' } });
    expect((await request(app).get('/api/matches/demo/chat')).body.messages).toEqual([]);
  });

  it('rejects clear abuse with 422 from the word list, without calling the AI', async () => {
    const fan = await signupFan('Chitra');
    const response = await say(fan, 'umpire you chutiya');
    expect(response.status).toBe(422);
    expect(llm.complete).not.toHaveBeenCalled();
  });

  it('allows 5 messages per 10 s, then answers 429 with Retry-After', async () => {
    const fan = await signupFan('Chatty');
    for (let i = 1; i <= 5; i += 1) expect((await say(fan, `message ${i}`)).status).toBe(201);

    const sixth = await say(fan, 'message 6');
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
    expect(sixth.body.retryAfterSeconds).toBe(Number(sixth.headers['retry-after']));
    expect(llm.complete).toHaveBeenCalledTimes(5); // a refused message never reaches the AI

    // Another fan is not affected, and the same fan may post again 10 s later.
    expect((await say(await signupFan('Quiet'), 'hello')).status).toBe(201);
    clock += 10_000;
    expect((await say(fan, 'message 7')).status).toBe(201);
  });

  it('counts rejected messages too, so moderation cannot be used to get around the limit', async () => {
    const fan = await signupFan('Troll');
    for (let i = 0; i < 5; i += 1) expect((await say(fan, 'you bastard')).status).toBe(422);
    expect((await say(fan, 'a perfectly nice message')).status).toBe(429);
  });

  it('accepts exactly 5 of 10 messages sent at the same moment', async () => {
    const fan = await signupFan('Burst');
    const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => say(fan, `burst ${i}`)));
    expect(responses.filter((r) => r.status === 201)).toHaveLength(5);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(5);
    expect(await ChatMessage.countDocuments()).toBe(5);
  });
});

describe('when the AI cannot moderate', () => {
  it('holds the message (202) instead of publishing it unchecked', async () => {
    const sent = published();
    llm.down = true;
    const fan = await signupFan('Patient');
    const response = await say(fan, 'great over from the spinner');

    expect(response.status).toBe(202);
    expect(response.body.status).toBe('held');
    expect(sent).toEqual([]);
    expect((await request(app).get('/api/matches/demo/chat')).body.messages).toEqual([]);
  });

  it('holds the message when the AI answers with something unreadable', async () => {
    llm.reply = 'I think this message is probably fine?';
    const fan = await signupFan('Unclear');
    expect((await say(fan, 'nice shot')).status).toBe(202);
  });

  it('still rejects clear abuse while the AI is down', async () => {
    llm.down = true;
    const fan = await signupFan('Abuser');
    expect((await say(fan, 'fuuuck you')).status).toBe(422);
  });

  it('checks held messages again when the AI is back, publishing only approved ones', async () => {
    const sent = published();
    llm.down = true;
    const fan = await signupFan('Waiting');
    await say(fan, 'good message');
    await say(fan, 'bad message');

    // Still down: nothing changes.
    expect(await chat.retryHeld()).toEqual({ expired: 0, published: 0, rejected: 0 });

    llm.down = false;
    llm.complete.mockImplementation(async ({ user }) => (user.includes('bad') ? '{"allowed": false, "category": "other"}' : '{"allowed": true}'));
    expect(await chat.retryHeld()).toEqual({ expired: 0, published: 1, rejected: 1 });
    expect(sent.map((event) => event.message.message.text)).toEqual(['good message']);
    expect((await request(app).get('/api/matches/demo/chat')).body.messages.map((m) => m.text)).toEqual(['good message']);

    // Running again publishes nothing twice.
    expect(await chat.retryHeld()).toEqual({ expired: 0, published: 0, rejected: 0 });
  });

  it('never publishes a message that stayed unchecked for 10 minutes', async () => {
    llm.down = true;
    const fan = await signupFan('Too Late');
    await say(fan, 'old news');
    clock += HOLD_MAX_MS + 1000;
    llm.down = false;

    expect(await chat.retryHeld()).toEqual({ expired: 1, published: 0, rejected: 0 });
    expect(await ChatMessage.findOne().lean()).toMatchObject({ status: 'expired' });
  });
});

describe('GET /api/matches/:id/chat', () => {
  it('is public and returns the latest visible messages, oldest first', async () => {
    const fan = await signupFan('Historian');
    for (const text of ['one', 'two', 'three']) {
      await say(fan, text);
      clock += 10_000; // stay under the rate limit
    }
    const response = await request(app).get('/api/matches/demo/chat?limit=2');
    expect(response.status).toBe(200);
    expect(response.body.messages.map((m) => m.text)).toEqual(['two', 'three']);
    expect(response.body.messages[0]).toEqual({
      id: expect.any(String),
      matchId: 'demo',
      userId: fan.id,
      name: 'Historian',
      text: 'two',
      createdAt: expect.any(String),
    });
  });
});
