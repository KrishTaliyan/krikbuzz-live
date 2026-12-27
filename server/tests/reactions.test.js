import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { REACTION_RATE_LIMIT, ReactionService } from '../src/services/reaction.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let events;
let sent;
let reactions;
let app;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  events = new EventEmitter();
  sent = [];
  events.on('broadcast', (event) => sent.push(event));
  reactions = new ReactionService({ events, flushEveryMs: 800 }); // long enough for a test's taps to share one window on a busy machine
  app = createApp({ reactions });
});

afterEach(() => reactions.stop());

let fanNumber = 0;
async function signupFan() {
  fanNumber += 1;
  const response = await request(app).post('/api/auth/signup').send({ name: `Fan ${fanNumber}`, email: `react${fanNumber}@example.com`, password: 'fan-pass-123' });
  return response.body.token;
}
const react = (token, reaction, matchId = 'demo') =>
  request(app).post(`/api/matches/${matchId}/reactions`).set('Authorization', `Bearer ${token}`).send({ reaction });

describe('live reactions', () => {
  it('needs a logged-in fan', async () => {
    const response = await request(app).post('/api/matches/demo/reactions').send({ reaction: 'fire' });
    expect(response.status).toBe(401);
    await sleep(1000);
    expect(sent).toHaveLength(0);
  });

  it('accepts only the four reactions, for a match that exists', async () => {
    const token = await signupFan();
    expect((await react(token, 'poop')).status).toBe(400);
    expect((await react(token, undefined)).status).toBe(400);
    expect((await react(token, 'fire', 'no-such-match')).status).toBe(404);
    await sleep(1000);
    expect(sent).toHaveLength(0);
  });

  it('sends the taps of a second to every fan as one message with the counts', async () => {
    const [first, second] = [await signupFan(), await signupFan()];
    for (const [token, reaction] of [[first, 'fire'], [first, 'fire'], [second, 'fire'], [second, 'clap']]) {
      expect((await react(token, reaction)).status).toBe(202);
    }
    await sleep(1000);
    expect(sent).toEqual([{ matchId: 'demo', message: { type: 'reactions', matchId: 'demo', counts: { fire: 3, clap: 1 } } }]);
    expect(sent[0].message).not.toHaveProperty('seq'); // only ball messages carry seq

    await sleep(1000); // a quiet second sends nothing
    expect(sent).toHaveLength(1);
  });

  it(`limits each fan to ${REACTION_RATE_LIMIT} taps every 3 seconds, without slowing anyone else`, async () => {
    const [eager, other] = [await signupFan(), await signupFan()];
    for (let i = 0; i < REACTION_RATE_LIMIT; i += 1) expect((await react(eager, 'wow')).status).toBe(202);
    const limited = await react(eager, 'wow');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect((await react(other, 'sad')).status).toBe(202);
    await sleep(1000);
    expect(sent.at(-1).message.counts).toEqual({ wow: REACTION_RATE_LIMIT, sad: 1 });
  });
});
