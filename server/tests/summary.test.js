import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball } from '../src/models/Ball.js';
import { InningsSummary } from '../src/models/InningsSummary.js';
import { checkSummary, InningsSummarizer, inningsFacts } from '../src/services/inningsSummary.service.js';
import { AiUnavailableError } from '../src/services/llmClient.js';
import { inningsIsOver } from '../src/services/scoreboard.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

let events;
let simulator;
let summarizer;
let sent;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  events = new EventEmitter();
  simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(11), events });
  await simulator.init();
  sent = [];
  events.on('broadcast', ({ message }) => sent.push(message));
});
afterEach(() => summarizer?.stop());

async function bowlInnings() {
  for (let i = 0; i < 400; i += 1) {
    const ball = await simulator.simulateNextBall();
    if (inningsIsOver(ball.scoreAfter, DEMO_MATCH.oversPerInnings)) return ball;
  }
  throw new Error('The innings never ended');
}

// Finds a fact's id in the prompt by its label, as the AI would.
const idOf = (user, ending) => user.match(new RegExp(`(F\\d+) \\| [^|]*${ending} \\|`))[1];
const goodReply = ({ user }) =>
  JSON.stringify({
    headline: 'A fine innings comes to an end',
    highlights: [
      `Leading the batting: {${idOf(user, 'top scorer')}}.`,
      `Best with the ball: {${idOf(user, 'best bowling')}}.`,
      `The stand of the innings: {${idOf(user, 'highest partnership')}}.`,
    ],
  });

function createFakeLlm(respond = goodReply) {
  const llm = { available: true, isAvailable: () => llm.available, complete: vi.fn(async (prompt) => respond(prompt)) };
  return llm;
}
function start({ llm = createFakeLlm(), viewers = 1, matchIds = [], ...options } = {}) {
  summarizer = new InningsSummarizer({ llm, events, viewerCount: () => viewers, ...options });
  summarizer.start(matchIds);
  return llm;
}

describe('innings summary', () => {
  it('sends a summary by our code first, then the checked AI one, and stores it once', async () => {
    const llm = start();
    const lastBall = await bowlInnings();
    await summarizer.idle();

    const messages = sent.filter((message) => message.type === 'innings_summary');
    expect(messages.map(({ summary }) => summary.source)).toEqual(['template', 'ai']);
    expect(messages.every((message) => message.seq === undefined)).toBe(true); // only balls carry seq
    expect(llm.complete).toHaveBeenCalledTimes(1);

    const { body } = await request(createApp()).get('/api/matches/demo/summaries');
    expect(body.summaries).toHaveLength(1);
    const [summary] = body.summaries;
    expect(summary).toMatchObject({ game: 1, innings: 1, battingTeam: lastBall.battingTeam, source: 'ai' });
    expect(summary.score).toBe(`${lastBall.scoreAfter.runs}/${lastBall.scoreAfter.wickets} (${lastBall.scoreAfter.overs} overs)`);
    expect(summary.highlights).toHaveLength(3);
  });

  it('gets its figures right, checked against totals added up from the stored balls', async () => {
    start();
    await bowlInnings();
    await summarizer.idle();

    const balls = await Ball.find({ matchId: 'demo', innings: 1 }).lean();
    const runs = new Map();
    for (const ball of balls) runs.set(ball.batter, (runs.get(ball.batter) ?? 0) + ball.runs);
    const [name, best] = [...runs].sort((a, b) => b[1] - a[1])[0];
    const { highlights } = await InningsSummary.findOne().lean();
    expect(highlights[0].text).toContain(name);
    expect(highlights[0].text).toContain(`${best} off`);
  });

  it('gives the second innings its own summary with the result', async () => {
    start({ viewers: 0 });
    await bowlInnings();
    await bowlInnings();
    await summarizer.idle();

    const { body } = await request(createApp()).get('/api/matches/demo/summaries');
    expect(body.summaries.map(({ innings }) => innings)).toEqual([2, 1]);
    expect(body.summaries[0].headline).toBe(simulator.scoreboard.result.summary);
  });

  it('keeps the summary by our code when the AI is down or nobody is watching', async () => {
    const down = start({
      llm: createFakeLlm(() => {
        throw new AiUnavailableError('timed out');
      }),
    });
    await bowlInnings();
    await summarizer.idle();
    expect(down.complete).toHaveBeenCalledTimes(1);
    await summarizer.stop();

    const unwatched = start({ viewers: 0 });
    await bowlInnings();
    await summarizer.idle();
    expect(unwatched.complete).not.toHaveBeenCalled();
    expect((await InningsSummary.find().lean()).map(({ source }) => source)).toEqual(['template', 'template']);
  });

  it('sends a bad draft back with the reason, and never shows one that keeps failing', async () => {
    let replies = 0;
    const llm = start({
      llm: createFakeLlm((prompt) => {
        replies += 1;
        return replies === 1 ? '{"headline":"All out for 99","highlights":["a","b","c"]}' : goodReply(prompt);
      }),
    });
    await bowlInnings();
    await summarizer.idle();
    expect(llm.complete.mock.calls[1][0].user).toContain('it wrote the number "99" itself');
    expect((await InningsSummary.findOne().lean()).source).toBe('ai');
    await summarizer.stop();

    const stubborn = start({ llm: createFakeLlm(() => 'not json') });
    await bowlInnings();
    await summarizer.idle();
    expect(stubborn.complete).toHaveBeenCalledTimes(3);
    expect((await InningsSummary.findOne({ innings: 2 }).lean()).source).toBe('template');
  });

  it('lets the AI improve the latest summary when a fan arrives, at most once a minute', async () => {
    let viewers = 0;
    const llm = createFakeLlm();
    summarizer = new InningsSummarizer({ llm, events, viewerCount: () => viewers });
    summarizer.start();
    await bowlInnings();
    await summarizer.idle();

    viewers = 1;
    events.emit('fan_joined', { matchId: 'demo' });
    events.emit('fan_joined', { matchId: 'demo' });
    await summarizer.idle();
    expect(llm.complete).toHaveBeenCalledTimes(1);
    expect((await InningsSummary.findOne().lean()).source).toBe('ai');
  });

  it('writes the summary of an innings that ended while the server was down, once', async () => {
    await bowlInnings();
    await simulator.simulateNextBall(); // the next innings is already under way
    start({ viewers: 0, matchIds: ['demo', 'demo'] });
    await summarizer.idle();
    expect(await InningsSummary.countDocuments()).toBe(1);
  });

  it('stays within its daily AI budget', async () => {
    const llm = start({ perDay: 1 });
    await bowlInnings();
    await bowlInnings();
    await summarizer.idle();
    expect(llm.complete).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for an unknown match and an empty list before the first innings ends', async () => {
    await request(createApp()).get('/api/matches/nope/summaries').expect(404);
    const { body } = await request(createApp()).get('/api/matches/demo/summaries').expect(200);
    expect(body).toEqual({ summaries: [] });
  });
});

describe('checkSummary', () => {
  let sheet;
  let fact;
  beforeEach(async () => {
    await bowlInnings();
    sheet = inningsFacts(DEMO_MATCH, await Ball.find({ game: 1, innings: 1 }).sort({ seq: 1 }).lean(), 1);
    fact = (ending) => `{${sheet.facts.find(({ label }) => label.endsWith(ending)).id}}`;
  });
  const check = (highlights, headline = 'The innings is over') => checkSummary(JSON.stringify({ headline, highlights }), sheet, DEMO_MATCH);
  const good = () => [`Top bat: ${fact('top scorer')}.`, `Top bowler: ${fact('best bowling')}.`, `Extras given away: ${fact('extras')}.`];

  it('accepts three highlights built from different facts', () => {
    expect(check(good())).toMatchObject({ ok: true });
  });

  it('rejects numbers and player names the AI wrote itself, facts used twice, and highlights without a fact', () => {
    const player = DEMO_MATCH.teams[0].players[0];
    const [first, second] = good();
    expect(check([first, second, 'A stand of fifty.']).reason).toContain('the number "fifty"');
    expect(check([first, second, `${player} shone, with ${fact('boundaries')} in all.`]).reason).toContain('player name');
    expect(check([first, second, `Again: ${fact('top scorer')}.`]).reason).toContain('its own fact');
    expect(check([first, second, 'What an innings it was.']).reason).toContain('no fact placeholder');
    expect(check([first, second, 'Look at {F999}.']).reason).toContain('not one of the facts');
    expect(check([first, second]).reason).toContain('three highlights');
  });
});
