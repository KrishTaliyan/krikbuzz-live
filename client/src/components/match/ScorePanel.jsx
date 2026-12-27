import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { endsInnings, ordinalInnings } from '../../utils/cricket.js';
import { teamStyle } from '../../utils/teams.js';
import ConnectionBadge from './ConnectionBadge.jsx';
import MomentBurst from './MomentBurst.jsx';
import Reactions from './Reactions.jsx';
import WinPredictor from './WinPredictor.jsx';

// The big live score, read top to bottom: who is playing, the score, overs and run rate, then
// the chase. Everything shown comes from the latest ball's scoreAfter snapshot, plus the result
// from the server's scoreboard once the game is over.
export default function ScorePanel({ match, latestBall, scoreboard, connection, watching, momentBall, reactionBurst }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const score = latestBall?.scoreAfter;
  const battingTeam = latestBall?.battingTeam ?? scoreboard.innings[0].battingTeam;
  const bowlingTeam = latestBall?.bowlingTeam ?? scoreboard.innings[0].bowlingTeam;
  const inningsNumber = latestBall?.innings ?? 1;
  const batting = teamStyle(battingTeam);
  const bowling = teamStyle(bowlingTeam);
  const sameGame = scoreboard.game === (latestBall?.game ?? scoreboard.game);
  const result = sameGame ? scoreboard.result : null;
  const firstInnings = sameGame && inningsNumber === 2 ? scoreboard.innings[0] : null;
  const inningsOver = latestBall ? endsInnings(latestBall, match.oversPerInnings) : false;
  const chase = !result && !inningsOver && score?.target ? chaseFigures(score, match.oversPerInnings) : null;

  return (
    <section
      aria-labelledby="score-heading"
      className="on-pitch relative overflow-hidden rounded-3xl border border-ink-700 bg-linear-to-br from-ink-850 via-ink-900 to-ink-950 p-5 sm:p-7"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full opacity-20 blur-3xl"
        style={{ backgroundColor: batting.color }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-20 size-56 rounded-full opacity-10 blur-3xl"
        style={{ backgroundColor: bowling.color }}
      />
      {/* A thin strip in the two teams' colours along the top edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1"
        style={{ backgroundImage: `linear-gradient(90deg, ${batting.color}, ${batting.color} 55%, ${bowling.color})` }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <ConnectionBadge connection={connection} watching={watching} />
        <p className="text-xs font-medium uppercase tracking-wider text-ink-400">
          {match.format} · Game {scoreboard.game} · {ordinalInnings(inningsNumber)}
        </p>
      </div>

      <h1 id="score-heading" className="relative mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: batting.color }} />
        <span className="font-display text-2xl font-bold uppercase tracking-wide sm:text-3xl">{battingTeam}</span>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-300">
          <span className="font-medium text-ink-400">vs</span>
          <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: bowling.color }} />
          {bowlingTeam}
        </span>
      </h1>

      <div className="relative mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <p className="flex items-baseline gap-3">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={`${score?.runs ?? 0}-${score?.wickets ?? 0}`}
              initial={{ y: still ? 0 : 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: still ? 0 : -16, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="font-display text-7xl font-bold leading-none tabular-nums sm:text-8xl"
            >
              <span className="sr-only">{`${score?.runs ?? 0} for ${score?.wickets ?? 0}`}</span>
              <span aria-hidden="true">{score ? `${score.runs}/${score.wickets}` : '0/0'}</span>
            </motion.span>
          </AnimatePresence>
          <span className="font-display text-2xl font-semibold text-ink-300 tabular-nums">
            {score?.overs ?? '0.0'} <span className="text-lg">ov</span>
          </span>
        </p>
        <dl className="sm:text-right">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Run rate</dt>
          <dd className="font-display text-2xl font-bold tabular-nums">{(score?.runRate ?? 0).toFixed(2)}</dd>
        </dl>
      </div>

      {firstInnings && (
        <p className="relative mt-2 text-sm text-ink-400">
          {firstInnings.battingTeam}{' '}
          <span className="font-semibold text-ink-300 tabular-nums">
            {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs} ov)
          </span>
        </p>
      )}

      {chase && (
        <dl aria-label="The chase" className="relative mt-4 grid grid-cols-4 divide-x divide-ink-700 rounded-2xl border border-ink-700 bg-ink-950/50 py-2.5">
          {[
            ['Target', score.target],
            ['Need', chase.needed],
            ['Balls left', chase.ballsLeft],
            ['Req. rate', chase.requiredRate],
          ].map(([label, value]) => (
            <div key={label} className="px-1 text-center">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-400 sm:text-[11px]">{label}</dt>
              <dd className={`font-display text-xl font-bold tabular-nums sm:text-2xl ${label === 'Need' ? 'text-neon-400' : ''}`}>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <StatusLine result={result} score={score} inningsNumber={inningsNumber} inningsOver={inningsOver} bowlingTeam={bowlingTeam} />

      {/* Footer: who is on top, and the fans' reactions. Side by side from tablet width up. */}
      <div className="relative mt-5 grid gap-4 border-t border-ink-700/70 pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:gap-8">
        {score && !result && !(inningsNumber === 2 && inningsOver) ? (
          <WinPredictor score={score} innings={inningsNumber} battingTeam={battingTeam} bowlingTeam={bowlingTeam} oversPerInnings={match.oversPerInnings} />
        ) : (
          <span className="hidden sm:block" />
        )}
        <Reactions matchId={match.id} burst={reactionBurst} />
      </div>

      <MomentBurst ball={momentBall} />
    </section>
  );
}

function chaseFigures(score, oversPerInnings) {
  const needed = Math.max(0, score.target - score.runs);
  const ballsLeft = Math.max(0, oversPerInnings * 6 - score.legalBalls);
  const requiredRate = ballsLeft > 0 ? ((needed * 6) / ballsLeft).toFixed(2) : '–';
  return { needed, ballsLeft, requiredRate };
}

// The result, or the innings break: the moments the chase figures do not cover.
function StatusLine({ result, score, inningsNumber, inningsOver, bowlingTeam }) {
  let text = null;
  if (result) text = result.summary;
  else if (inningsNumber === 1 && inningsOver && score) text = `Innings break: ${bowlingTeam} need ${score.runs + 1} to win`;
  else if (inningsNumber === 2 && inningsOver) text = 'Game over, confirming the result…'; // until the refreshed scoreboard arrives
  if (!text) return null;

  return (
    <p className={`relative mt-4 rounded-xl px-3.5 py-2.5 text-sm font-semibold ${result ? 'bg-neon-400 text-on-neon' : 'bg-ink-800/80 text-neon-300'}`}>
      {text}
    </p>
  );
}
