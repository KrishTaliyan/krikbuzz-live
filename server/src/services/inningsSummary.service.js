// The innings summary (G2): a headline and three highlights when an innings ends.
//
//   last ball of an innings → our code calculates the innings' facts from the stored balls →
//   a summary our code writes itself is stored and sent at once → the AI writes a better one from
//   the same facts → checked → it replaces the first one, tagged "AI"
//
// Grounded in the same way as "Ask the match" (ask.service.js): the AI writes {F12} placeholders,
// never numbers, and the server fills in the values. One rule is stricter here: the AI may not write a
// player's name either. Names come from the facts too, so a good innings cannot be credited to the
// wrong player. A draft that fails a check is sent back with the reason, up to twice.
//
// It runs in the background and never delays a ball. AI calls are made only while fans are watching
// and at most `perDay` times; otherwise the template summary stays, and the next fan to open the
// match gets it upgraded.

import { Ball, toBallDto } from '../models/Ball.js';
import { InningsSummary, toSummaryDto } from '../models/InningsSummary.js';
import { checkAnswer } from './ask.service.js';
import { CallBudget } from './commentary.service.js';
import { AiUnavailableError } from './llmClient.js';
import { findMatch, getMatchOrThrow } from './match.service.js';
import { matchEvents } from './matchEvents.js';
import { buildMatchFacts } from './matchFacts.js';
import { buildScoreboard, inningsIsOver } from './scoreboard.service.js';

const HIGHLIGHTS = 3;
const HEADLINE_MAX_LENGTH = 110;
const HIGHLIGHT_MAX_LENGTH = 200;
const MAX_ATTEMPTS = 3;
const UPGRADE_EVERY_MS = 60_000; // at most one upgrade attempt per match per minute
const SUMMARIES_SHOWN = 2;

// The facts worth a highlight. Long lists (fall of wickets, who did not bat) are left out.
const TOPICS = ['score', 'wickets fallen', 'run rate', 'extras', 'boundaries', 'dot balls', 'top scorer', 'best bowling', 'highest partnership', 'most expensive over'];

const SYSTEM_PROMPT = `You write the summary shown to cricket fans when an innings ends: one headline and exactly three highlights.
Use ONLY the numbered facts you are given. They were calculated by the server from the stored ball-by-ball
data: anything not in them is unknown.

Rules:
1. Never write a number yourself, in digits or in words. Write the placeholder of the fact that holds it,
   like {F7}; the server replaces it with the fact's whole value, exactly as listed.
2. Never write a player's name yourself. The facts' values already contain the names. Team names are fine.
3. Each highlight is one short sentence built around one fact, with at least one placeholder. Use a fact in
   one highlight only, and introduce it as what its label says, for example "Top of the batting: {F9}."
4. A placeholder inserts the whole value, so do not repeat its words or units around it.
5. The headline is at most ten words. Either write it in words only, or use the placeholder of the
   "Result" or "score" fact in it. The Result already names the winning team, so then do not name it again.
6. Do not calculate, predict, or explain why something happened. No hashtags, emojis or quotation marks.

Reply with JSON only:
{"headline": "...", "highlights": ["...", "...", "..."]}`;

// The facts about one innings, with ids that stay the same as in the full fact sheet.
export function inningsFacts(match, balls, innings) {
  const scoreboard = buildScoreboard(match, balls[0].game, balls);
  const sheet = buildMatchFacts(match, scoreboard, balls);
  const prefix = innings === 1 ? 'First innings: ' : 'Second innings: ';
  const wanted = new Set([...TOPICS.map((topic) => prefix + topic), innings === 1 ? 'Target' : 'Result']);
  return { ...sheet, facts: sheet.facts.filter((fact) => wanted.has(fact.label)) };
}

// The summary our code writes from the same facts: shown at once, and whenever the AI cannot help.
export function templateSummary(sheet, { battingTeam, score }) {
  const find = (ending) => sheet.facts.find((fact) => fact.label.endsWith(ending));
  const result = find('Result');
  const highlight = (title, ending) => {
    const { label, value } = find(ending);
    return { text: `${title}: ${value}.`, facts: [{ label, value }] };
  };
  return {
    headline: result ? result.value : `${battingTeam} finish on ${score}`,
    highlights: [
      highlight('Top scorer', ': top scorer'),
      highlight('Best bowling', ': best bowling'),
      highlight('Highest partnership', ': highest partnership'),
    ],
  };
}

// Reads and checks the AI's reply. Returns { ok: true, headline, highlights } or { ok: false, reason }.
export function checkSummary(reply, sheet, match) {
  let draft;
  try {
    draft = JSON.parse(reply.match(/\{[\s\S]*\}/)?.[0]);
  } catch {
    return { ok: false, reason: 'the reply was not valid JSON' };
  }
  const { headline, highlights } = draft ?? {};
  if (typeof headline !== 'string' || !headline.trim()) return { ok: false, reason: 'it had no headline' };
  if (!Array.isArray(highlights) || highlights.length !== HIGHLIGHTS || highlights.some((text) => typeof text !== 'string')) {
    return { ok: false, reason: 'it did not have exactly three highlights' };
  }

  const playerWords = new Set(match.teams.flatMap((team) => team.players).flatMap((player) => player.toLowerCase().split(/\s+/)));
  const usedInHighlights = new Set();
  const lines = [];
  for (const [index, text] of [headline, ...highlights].entries()) {
    const isHeadline = index === 0;
    const where = isHeadline ? 'in the headline' : `in highlight ${index}`;
    const checked = checkAnswer(text.trim(), sheet);
    if (!checked.ok) return { ok: false, reason: `${where}, ${checked.reason}` };

    const ownWords = text.replace(/\{[^}]*\}/g, ' ');
    const player = ownWords.match(/[A-Za-z]+/g)?.find((word) => /^[A-Z]/.test(word) && playerWords.has(word.toLowerCase()));
    if (player) return { ok: false, reason: `${where}, it wrote the player name "${player}" itself; names come only from placeholders` };
    if (checked.text.length > (isHeadline ? HEADLINE_MAX_LENGTH : HIGHLIGHT_MAX_LENGTH)) return { ok: false, reason: `${where}, the text was too long` };

    if (!isHeadline) {
      if (checked.used.length === 0) return { ok: false, reason: `${where}, there was no fact placeholder` };
      const repeated = checked.used.find((fact) => usedInHighlights.has(fact.id));
      if (repeated) return { ok: false, reason: `${where}, it used {${repeated.id}} again; each highlight needs its own fact` };
      for (const fact of checked.used) usedInHighlights.add(fact.id);
    }
    lines.push({ text: checked.text, facts: checked.used.map(({ label, value }) => ({ label, value })) });
  }
  return { ok: true, headline: lines[0].text, highlights: lines.slice(1) };
}

// The summaries of the latest finished innings, newest first.
export async function listSummaries(matchId) {
  const match = getMatchOrThrow(matchId);
  const summaries = await InningsSummary.find({ matchId: match.id }).sort({ game: -1, innings: -1 }).limit(SUMMARIES_SHOWN).lean();
  return summaries.map(toSummaryDto);
}

export class InningsSummarizer {
  constructor({ llm, events = matchEvents, viewerCount = () => 0, perDay = 60, now = Date.now }) {
    this.llm = llm;
    this.events = events;
    this.viewerCount = viewerCount;
    this.now = now;
    this.budget = new CallBudget({ perMinute: 6, perDay, now });
    this.perDay = perDay;
    this.lastUpgrade = new Map(); // matchId → time of the last upgrade attempt
    this.queue = Promise.resolve(); // one summary at a time
    this.stopped = false;
    this.counts = { templates: 0, aiSummaries: 0, rejectedDrafts: 0, unverified: 0, unavailable: 0 };
    this.onBall = (ball) => {
      const match = findMatch(ball.matchId);
      if (match && inningsIsOver(ball.scoreAfter, match.oversPerInnings)) this.enqueue(() => this.summarize(match, ball));
    };
    this.onFanJoined = ({ matchId }) => this.enqueue(() => this.upgradeLatest(matchId));
  }

  // `matchIds`: matches whose last finished innings gets a summary now if the server missed its end.
  start(matchIds = []) {
    this.events.on('ball', this.onBall);
    this.events.on('fan_joined', this.onFanJoined);
    for (const matchId of matchIds) this.enqueue(() => this.summarizeMissed(matchId));
  }

  stop() {
    this.stopped = true;
    this.events.off('ball', this.onBall);
    this.events.off('fan_joined', this.onFanJoined);
    return this.queue;
  }

  // Resolves when everything queued has finished (used by tests).
  idle() {
    return this.queue;
  }

  enqueue(task) {
    this.queue = this.queue
      .then(() => (this.stopped ? undefined : task()))
      .catch((error) => console.error('[summary] failed:', error.message));
  }

  async summarize(match, lastBall) {
    const balls = await Ball.find({ matchId: match.id, game: lastBall.game, seq: { $lte: lastBall.seq } }).sort({ seq: 1 }).lean();
    if (balls.length === 0) return;
    const { runs, wickets, overs } = lastBall.scoreAfter;
    const about = { battingTeam: lastBall.battingTeam, score: `${runs}/${wickets} (${overs} overs)` };
    const sheet = inningsFacts(match, balls, lastBall.innings);
    const key = { matchId: match.id, game: lastBall.game, innings: lastBall.innings };

    // Inserted only if this innings has no summary yet, so an AI summary is never overwritten.
    const { upsertedCount } = await InningsSummary.updateOne(
      key,
      { $setOnInsert: { ...about, ...templateSummary(sheet, about), source: 'template' } },
      { upsert: true, runValidators: true },
    );
    if (upsertedCount === 1) {
      this.counts.templates += 1;
      await this.publish(key);
    }

    const written = await this.writeWithAi(match, sheet, about);
    if (!written) return;
    const { modifiedCount } = await InningsSummary.updateOne({ ...key, source: 'template' }, { $set: { ...written, source: 'ai' } });
    if (modifiedCount === 1) {
      this.counts.aiSummaries += 1;
      await this.publish(key);
    }
  }

  // Returns { headline, highlights } that passed every check, or null.
  async writeWithAi(match, sheet, { battingTeam }) {
    if (this.viewerCount(match.id) === 0) return null;
    const factLines = sheet.facts.map((fact) => `${fact.id} | ${fact.label} | ${fact.value}`).join('\n');
    let feedback = '';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (this.stopped || !this.llm.isAvailable() || this.budget.exhausted()) {
        this.counts.unavailable += 1;
        return null;
      }
      this.budget.take();
      let reply;
      try {
        reply = await this.llm.complete({
          system: SYSTEM_PROMPT,
          user: `The innings of ${battingTeam} has just ended.\n\nFacts:\n${factLines}${feedback}`,
          // Generous: the model's thinking counts too, and a reply cut off by the limit is broken JSON.
          maxTokens: 1200,
          temperature: 0.4,
        });
      } catch (error) {
        if (!(error instanceof AiUnavailableError)) throw error;
        this.counts.unavailable += 1;
        return null;
      }
      const checked = checkSummary(reply, sheet, match);
      if (checked.ok) return { headline: checked.headline, highlights: checked.highlights };
      this.counts.rejectedDrafts += 1;
      console.warn(`[summary] draft rejected (attempt ${attempt}): ${checked.reason}`);
      feedback = `\n\nYour previous reply was rejected because ${checked.reason}. Reply again, following every rule.`;
    }
    this.counts.unverified += 1;
    return null;
  }

  // The server was down when an innings ended (e.g. during a deploy): write its summary now.
  async summarizeMissed(matchId) {
    const match = findMatch(matchId);
    const newest = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
    if (!match || !newest) return;
    // The newest ball may itself end an innings; otherwise look at the last ball of the innings before.
    const previous = newest.innings === 2 ? { game: newest.game, innings: 1 } : { game: newest.game - 1, innings: 2 };
    const lastBall = inningsIsOver(newest.scoreAfter, match.oversPerInnings)
      ? newest
      : await Ball.findOne({ matchId, ...previous }).sort({ seq: -1 }).lean();
    if (!lastBall || !inningsIsOver(lastBall.scoreAfter, match.oversPerInnings)) return;
    if (await InningsSummary.exists({ matchId, game: lastBall.game, innings: lastBall.innings })) return;
    await this.summarize(match, toBallDto(lastBall));
  }

  // A fan opened the match: if the latest summary was written while nobody watched, let the AI try now.
  async upgradeLatest(matchId) {
    if (!this.llm.isAvailable() || this.now() - (this.lastUpgrade.get(matchId) ?? -Infinity) < UPGRADE_EVERY_MS) return;
    this.lastUpgrade.set(matchId, this.now());
    const latest = await InningsSummary.findOne({ matchId }).sort({ game: -1, innings: -1 }).lean();
    if (latest?.source !== 'template') return;
    const lastBall = await Ball.findOne({ matchId, game: latest.game, innings: latest.innings }).sort({ seq: -1 }).lean();
    if (lastBall) await this.summarize(findMatch(matchId), toBallDto(lastBall)); // null once that game was deleted
  }

  // Stored first, then sent (the same rule as for balls). No `seq`: only ball messages carry one.
  async publish(key) {
    const summary = await InningsSummary.findOne(key).lean();
    if (summary) this.events.emit('broadcast', { matchId: key.matchId, message: { type: 'innings_summary', summary: toSummaryDto(summary) } });
  }

  // For /api/status.
  status() {
    this.budget.rollDay();
    return { perDay: this.perDay, callsToday: this.budget.usedToday, ...this.counts };
  }
}
