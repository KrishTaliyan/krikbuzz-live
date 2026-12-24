import { findMatch } from './match.service.js';
import { matchEvents } from './matchEvents.js';
import { getLeaderboard, scorePendingPredictions } from './prediction.service.js';
import { BALLS_PER_OVER, inningsIsOver, isLegalDelivery } from './scoreboard.service.js';

const LEADERBOARD_SIZE = 10;

// Does this ball finish an over (its sixth legal ball) or the whole innings?
export function ballSettlesAnOver(ball, oversPerInnings) {
  const overFinished =
    isLegalDelivery(ball.extraType) && ball.scoreAfter.legalBalls > 0 && ball.scoreAfter.legalBalls % BALLS_PER_OVER === 0;
  return overFinished || inningsIsOver(ball.scoreAfter, oversPerInnings);
}

// Scores predictions as the match goes on, without ever slowing down the ball feed:
// it reacts to the 'ball' event after the ball has been stored and sent, and runs in the
// background. When an over is settled it emits a 'broadcast' event with the new leaderboard,
// which the WebSocket hub sends to every fan of the match.
//
// Runs for one match never overlap (one queue per match). If a run fails (e.g. the database is
// briefly unreachable), the predictions simply stay pending and the next over's run settles them.
export class PredictionScorer {
  constructor({ events = matchEvents } = {}) {
    this.events = events;
    this.queues = new Map(); // matchId → promise of the latest run
    this.onBall = (ball) => {
      const match = findMatch(ball.matchId);
      if (match && ballSettlesAnOver(ball, match.oversPerInnings)) this.scoreSoon(ball.matchId);
    };
  }

  start() {
    this.events.on('ball', this.onBall);
  }

  stop() {
    this.events.off('ball', this.onBall);
    return this.idle();
  }

  // Queues a scoring run for a match. Also called at startup to settle overs that finished
  // while the server was down. The returned promise never rejects: a failure is logged and the
  // predictions stay pending for the next run (an unhandled rejection would stop the server).
  scoreSoon(matchId) {
    const previous = this.queues.get(matchId) ?? Promise.resolve();
    const run = previous
      .then(() => this.score(matchId))
      .catch((error) => {
        console.error(`[predictions] ${matchId}: scoring failed, will retry next over:`, error.message);
        return [];
      });
    this.queues.set(matchId, run);
    return run;
  }

  async score(matchId) {
    const settled = await scorePendingPredictions(matchId);
    const scored = settled.filter((over) => over.status === 'complete');
    if (scored.length === 0) return settled;

    const { leaderboard, players } = await getLeaderboard(matchId, { limit: LEADERBOARD_SIZE });
    // No `seq` here: only ball messages carry seq (see websocket/matchHub.js).
    this.events.emit('broadcast', {
      matchId,
      message: {
        type: 'leaderboard',
        settledOvers: scored.map(({ game, innings, over, runs, bucket }) => ({ game, innings, over, runs, bucket })),
        players,
        leaderboard,
      },
    });
    return settled;
  }

  // Resolves when every queued run has finished (used by tests and on shutdown).
  async idle() {
    await Promise.all(this.queues.values());
  }
}
