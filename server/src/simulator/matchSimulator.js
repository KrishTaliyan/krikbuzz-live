import { Ball, toBallDto } from '../models/Ball.js';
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

// Drives one match forever: generate a delivery → store it → announce it.
//
// Guarantees:
// - Every ball is saved in MongoDB BEFORE it is announced, so anything a fan receives can
//   always be replayed from the database later.
// - Ticks never overlap (timer and admin requests share one queue), so seq numbers are
//   assigned strictly one after another. The unique (matchId, seq) index is the last line of defence.
// - If saving fails, the in-memory state is not advanced: the next tick retries the same seq.
export class MatchSimulator {
  constructor({ match, intervalMs = 2500, random = Math.random, events = matchEvents, keepFinishedGames = 1 }) {
    this.match = match;
    this.intervalMs = intervalMs;
    this.random = random;
    this.events = events;
    // How many finished games stay in the database next to the current one; older games are deleted.
    this.keepFinishedGames = keepFinishedGames;
    this.scoreboard = null;
    this.lastSeq = 0;
    this.queue = Promise.resolve();
    this.running = false;
    this.timer = null;
  }

  // Restores the match from MongoDB, so a server restart continues where it stopped.
  async init() {
    const lastBall = await Ball.findOne({ matchId: this.match.id }).sort({ seq: -1 }).lean();
    if (!lastBall) {
      this.lastSeq = 0;
      this.scoreboard = createScoreboard(this.match, 1);
      return;
    }
    const gameBalls = await Ball.find({ matchId: this.match.id, game: lastBall.game }).sort({ seq: 1 }).lean();
    this.lastSeq = lastBall.seq;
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

    let saved;
    try {
      saved = await Ball.create(ball); // 1. store
    } catch (error) {
      // Another writer took this seq (e.g. a second server instance): reload from the database.
      if (error.code === MONGO_DUPLICATE_KEY) await this.init();
      throw error;
    }

    this.scoreboard = nextScoreboard;
    this.lastSeq = saved.seq;
    const ballDto = toBallDto(saved);
    this.events.emit('ball', ballDto); // 2. announce
    return ballDto;
  }

  async startNextGame() {
    const nextGame = this.scoreboard.game + 1;
    // The demo match loops forever (~28,000 balls a day), so old games are deleted to keep
    // storage bounded (MongoDB Atlas free tier is 512 MB). The just-finished game is kept so
    // fans who reconnect across the game change can still replay it.
    const oldestGameToKeep = nextGame - this.keepFinishedGames;
    await Ball.deleteMany({ matchId: this.match.id, game: { $lt: oldestGameToKeep } });
    this.scoreboard = createScoreboard(this.match, nextGame);
  }

  start() {
    if (this.running) return;
    this.running = true;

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
