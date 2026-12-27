import { Ball, toBallDto } from '../models/Ball.js';
import { templateLine } from '../services/commentaryTemplates.js';
import { matchEvents } from '../services/matchEvents.js';
import {
  applyBall,
  buildScoreboard,
  createScoreboard,
  describeNextDelivery,
  inningsSnapshot,
} from '../services/scoreboard.service.js';
import { generateOutcome } from './deliveryGenerator.js';

const MONGO_DUPLICATE_KEY = 11000;

// Drives one match forever: generate a delivery → store it (with its template commentary line) → announce it.
//
// Guarantees:
// - Every ball is saved in MongoDB BEFORE it is announced, so anything a fan receives can
//   always be replayed from the database later.
// - Ticks never overlap (timer and admin requests share one queue), so seq numbers are
//   assigned strictly one after another. The unique (matchId, seq) index is the last line of defence.
// - If saving fails, the in-memory state is not advanced: the next tick retries the same seq.
// - If a save succeeded but its reply was lost (e.g. a network drop during database maintenance),
//   the retry hits the unique index; the simulator then reloads from the database and announces
//   the stored ball it never announced, so live fans do not skip it.
export class MatchSimulator {
  constructor({
    match,
    intervalMs = 2500,
    random = Math.random,
    events = matchEvents,
    keepFinishedGames = 1,
    commentaryLine = templateLine,
  }) {
    this.match = match;
    this.commentaryLine = commentaryLine;
    this.intervalMs = intervalMs;
    this.random = random;
    this.events = events;
    // How many finished games stay in the database next to the current one; older games are deleted.
    this.keepFinishedGames = keepFinishedGames;
    this.scoreboard = null;
    this.lastSeq = 0;
    this.lastBallAt = null; // time the newest stored ball was created (ms)
    this.startedAt = null; // time start() was called (ms)
    this.queue = Promise.resolve();
    this.running = false;
    this.timer = null;
  }

  // Restores the match from MongoDB, so a server restart continues where it stopped.
  async init() {
    const lastBall = await Ball.findOne({ matchId: this.match.id }).sort({ seq: -1 }).lean();
    if (!lastBall) {
      this.lastSeq = 0;
      this.lastBallAt = null;
      this.scoreboard = createScoreboard(this.match, 1);
      return;
    }
    const gameBalls = await Ball.find({ matchId: this.match.id, game: lastBall.game }).sort({ seq: 1 }).lean();
    this.lastSeq = lastBall.seq;
    this.lastBallAt = lastBall.createdAt.getTime();
    this.scoreboard = buildScoreboard(this.match, lastBall.game, gameBalls);
  }

  // Queue one delivery. Safe to call from the timer and from the admin endpoint at the same time.
  simulateNextBall() {
    const result = this.queue.then(() => this.tick());
    this.queue = result.catch(() => {}); // a failed tick must not block the ones after it
    return result;
  }

  async tick() {
    if (!this.scoreboard) throw new Error('Call init() before simulating');
    if (this.scoreboard.result) await this.startNextGame();

    const delivery = describeNextDelivery(this.scoreboard);
    const outcome = generateOutcome(this.random, { freeHit: delivery.freeHit });
    const ball = {
      matchId: this.match.id,
      seq: this.lastSeq + 1,
      ...delivery,
      ...outcome,
      dismissedBatter: outcome.wicket ? delivery.batter : null,
    };

    // Work out the new state on a copy, so a failed save leaves the real state untouched.
    const nextScoreboard = applyBall(structuredClone(this.scoreboard), ball);
    ball.scoreAfter = inningsSnapshot(nextScoreboard, ball.innings, ball.bowler);
    // Every ball is stored and sent with a commentary line written by our code from its facts, so
    // fans never see a ball without one. The AI line replaces it a few seconds later when it passes
    // its checks (services/commentary.service.js). A line that cannot be built never stops the ball.
    try {
      Object.assign(ball, { commentary: this.commentaryLine(ball, this.match), commentarySource: 'template' });
    } catch (error) {
      console.warn(`[simulator] ${this.match.id}: ball ${ball.seq}: no template line:`, error.message);
    }

    let saved;
    try {
      saved = await Ball.create(ball); // 1. store
    } catch (error) {
      if (error.code !== MONGO_DUPLICATE_KEY) throw error;
      return this.recoverStoredBalls(error);
    }

    this.scoreboard = nextScoreboard;
    this.lastSeq = saved.seq;
    this.lastBallAt = saved.createdAt.getTime();
    const ballDto = toBallDto(saved);
    this.events.emit('ball', ballDto); // 2. announce
    return ballDto;
  }

  // The database already has this seq: an earlier save went through even though it reported an
  // error. Reload the true state, then announce every stored ball this simulator never announced.
  // (Announcing a ball twice is harmless: the hub never sends a fan the same seq twice.)
  async recoverStoredBalls(duplicateError) {
    const lastAnnouncedSeq = this.lastSeq;
    await this.init();
    const unannounced = await Ball.find({ matchId: this.match.id, seq: { $gt: lastAnnouncedSeq } }).sort({ seq: 1 });
    if (unannounced.length === 0) throw duplicateError;
    console.warn(`[simulator] ${this.match.id}: recovered ${unannounced.length} stored ball(s) after seq ${lastAnnouncedSeq}`);
    const recovered = unannounced.map(toBallDto);
    for (const ballDto of recovered) this.events.emit('ball', ballDto);
    return recovered.at(-1);
  }

  // How long since the match last moved forward (a stored ball, or the timer starting).
  // A running match that stops moving while the database is reachable is stuck.
  msSinceProgress(now = Date.now()) {
    return now - Math.max(this.lastBallAt ?? 0, this.startedAt ?? 0);
  }

  async startNextGame() {
    const nextGame = this.scoreboard.game + 1;
    // The demo match loops forever (~34,000 balls a day at 2.5 s), so old games are deleted to keep
    // storage bounded (MongoDB Atlas free tier is 512 MB). The just-finished game is kept so
    // fans who reconnect across the game change can still replay it.
    const oldestGameToKeep = nextGame - this.keepFinishedGames;
    await Ball.deleteMany({ matchId: this.match.id, game: { $lt: oldestGameToKeep } });
    this.scoreboard = createScoreboard(this.match, nextGame);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startedAt = Date.now();

    const loop = async () => {
      if (!this.running) return;
      const startedAt = Date.now();
      try {
        await this.simulateNextBall();
      } catch (error) {
        console.error(`[simulator] ${this.match.id}: delivery failed, retrying next tick:`, error.message);
      }
      if (!this.running) return;
      // Subtract the time the tick took, so balls stay intervalMs apart instead of drifting later.
      const elapsed = Date.now() - startedAt;
      this.timer = setTimeout(loop, Math.max(0, this.intervalMs - elapsed));
    };

    this.timer = setTimeout(loop, 0);
  }

  // Stops the timer and waits for a delivery that is already in progress.
  async stop() {
    this.running = false;
    clearTimeout(this.timer);
    await this.queue;
  }
}
