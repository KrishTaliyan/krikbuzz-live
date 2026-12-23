import { AnimatePresence, motion } from 'framer-motion';
import { endsInnings, ordinalInnings, plural } from '../../utils/cricket.js';
import { teamStyle } from '../../utils/teams.js';
import ConnectionBadge from './ConnectionBadge.jsx';
import MomentBurst from './MomentBurst.jsx';

// The big live score. Everything shown comes from the latest ball's scoreAfter snapshot, plus the
// result from the server's scoreboard once the game is over.
export default function ScorePanel({ match, latestBall, scoreboard, connection, watching, momentBall }) {
  const score = latestBall?.scoreAfter;
  const battingTeam = latestBall?.battingTeam ?? scoreboard.innings[0].battingTeam;
  const bowlingTeam = latestBall?.bowlingTeam ?? scoreboard.innings[0].bowlingTeam;
  const inningsNumber = latestBall?.innings ?? 1;
  const batting = teamStyle(battingTeam);
  const sameGame = scoreboard.game === (latestBall?.game ?? scoreboard.game);
  const result = sameGame ? scoreboard.result : null;
  const firstInnings = sameGame && inningsNumber === 2 ? scoreboard.innings[0] : null;
  const inningsOver = latestBall ? endsInnings(latestBall, match.oversPerInnings) : false;

  return (
    <section
      aria-labelledby="score-heading"
      className="relative overflow-hidden rounded-3xl border border-ink-700 bg-linear-to-br from-ink-850 via-ink-900 to-ink-950 p-5 sm:p-7"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full opacity-20 blur-3xl"
        style={{ backgroundColor: batting.color }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <ConnectionBadge connection={connection} watching={watching} />
        <p className="text-xs font-medium uppercase tracking-wider text-ink-400">
          {match.format} · Game {scoreboard.game} · {ordinalInnings(inningsNumber)}
        </p>
      </div>

      <h1 id="score-heading" className="relative mt-5 flex items-center gap-2.5">
        <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: batting.color }} />
        <span className="font-display text-2xl font-bold uppercase tracking-wide sm:text-3xl">{battingTeam}</span>
      </h1>

      <div className="relative mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <p className="flex items-baseline gap-3">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={`${score?.runs ?? 0}-${score?.wickets ?? 0}`}
              initial={{ y: 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -16, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="font-display text-7xl font-bold leading-none tabular-nums sm:text-8xl"
            >
              {score ? `${score.runs}/${score.wickets}` : '0/0'}
            </motion.span>
          </AnimatePresence>
          <span className="font-display text-2xl font-semibold text-ink-300 tabular-nums">
            ({score?.overs ?? '0.0'} ov)
          </span>
        </p>
        <dl className="flex gap-5 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wider text-ink-400">Run rate</dt>
            <dd className="font-semibold tabular-nums">{(score?.runRate ?? 0).toFixed(2)}</dd>
          </div>
          {score?.target && !result && (
            <div>
              <dt className="text-xs uppercase tracking-wider text-ink-400">Target</dt>
              <dd className="font-semibold tabular-nums">{score.target}</dd>
            </div>
          )}
        </dl>
      </div>

      <p className="relative mt-3 text-sm text-ink-300">
        vs <span className="font-semibold text-white">{bowlingTeam}</span>
        {firstInnings && (
          <span className="tabular-nums">
            {' '}
            · {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs} ov)
          </span>
        )}
      </p>

      <StatusLine result={result} score={score} inningsNumber={inningsNumber} inningsOver={inningsOver} match={match} bowlingTeam={bowlingTeam} battingTeam={battingTeam} />

      <MomentBurst ball={momentBall} />
    </section>
  );
}

function StatusLine({ result, score, inningsNumber, inningsOver, match, bowlingTeam, battingTeam }) {
  let text = null;
  if (result) {
    text = result.summary;
  } else if (inningsNumber === 1 && inningsOver && score) {
    text = `Innings break: ${bowlingTeam} need ${score.runs + 1} to win`;
  } else if (inningsNumber === 2 && inningsOver) {
    text = 'Game over, confirming the result…'; // shown until the refreshed scoreboard arrives
  } else if (inningsNumber === 2 && score?.target) {
    const needed = score.target - score.runs;
    const ballsLeft = match.oversPerInnings * 6 - score.legalBalls;
    const requiredRate = ballsLeft > 0 ? ((needed * 6) / ballsLeft).toFixed(2) : '–';
    text = `${battingTeam} need ${plural(needed, 'run')} from ${plural(ballsLeft, 'ball')} · required rate ${requiredRate}`;
  }
  if (!text) return null;

  return (
    <p className={`relative mt-4 rounded-xl px-3.5 py-2.5 text-sm font-semibold ${result ? 'bg-neon-400 text-ink-950' : 'bg-ink-800/80 text-neon-300'}`}>
      {text}
    </p>
  );
}
