import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock, Lock } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import { plural } from '../../utils/cricket.js';
import { BUCKETS, bucketLabel, isSameOver, legalBallsBeforeOver } from '../../utils/predictions.js';
import { LevelBar, StreakFlame } from '../rewards.jsx';

const POINTS_STYLE = {
  10: 'bg-neon-400 text-on-neon',
  3: 'bg-amber-400/20 text-amber-300',
  0: 'bg-ink-800 text-ink-400',
};

// "Predict the next over": choose one of three run buckets, then lock it in with one button.
// The server decides whether the over is still open and scores it after the over; this card
// only shows what the server says.
export default function PredictionCard({ target, latestBall, predictions, record, submit, submitting, submitError, clearSubmitError }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const { user, isRestoring } = useAuth();
  const location = useLocation();
  const radioName = useId();

  const targetKey = target ? `${target.game}-${target.innings}-${target.over}` : 'none';
  // A choice belongs to one over: when the next over is offered, it starts empty again.
  const [selection, setSelection] = useState({ key: null, bucket: null });
  const choice = selection.key === targetKey ? selection.bucket : null;
  // A message about one over (e.g. "already started") is out of date once the next over is offered.
  useEffect(() => {
    clearSubmitError();
  }, [targetKey, clearSubmitError]);

  const current = target ? predictions.find((prediction) => isSameOver(prediction, target)) : null;
  const lastResult = predictions.find((prediction) => prediction.status !== 'pending') ?? null;
  const ballsLeft = target ? legalBallsBeforeOver(latestBall, target) : null;
  const canPick = Boolean(user && target && !current);

  function handleSubmit(event) {
    event.preventDefault();
    if (choice && canPick && !submitting) submit(target, choice);
  }

  return (
    <section aria-labelledby="predict-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="predict-heading" className="font-display text-xl font-bold uppercase">
            Predict the next over
          </h2>
          {target && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-400">
              <span className="font-semibold text-white">{capitalise(describeOver(target, latestBall))}</span>
              {!current && (
                <span className="inline-flex items-center gap-1">
                  <Clock aria-hidden="true" className="size-3" />
                  {lockHint(ballsLeft)}
                </span>
              )}
            </p>
          )}
        </div>
        <StatusPill target={target} current={current} />
      </div>

      {user && record && <RewardsStrip record={record} />}

      {!target && (
        <p className="mt-3 text-sm text-ink-300">This is the last over of the game. Predictions open again as soon as the next game starts.</p>
      )}

      {target && (
        <form onSubmit={handleSubmit} className="mt-3">
          <fieldset disabled={!canPick || submitting}>
            <legend className="sr-only">{`Runs in ${describeOver(target, latestBall)}`}</legend>
            <div className="grid grid-cols-3 gap-2">
              {BUCKETS.map((bucket) => {
                const locked = current?.bucket === bucket.id;
                const chosen = !current && choice === bucket.id;
                return (
                  <label key={bucket.id} className="relative block">
                    <input
                      type="radio"
                      name={radioName}
                      value={bucket.id}
                      aria-label={bucket.spoken}
                      checked={locked || chosen}
                      onChange={() => setSelection({ key: targetKey, bucket: bucket.id })}
                      className="peer sr-only"
                    />
                    <motion.span
                      whileTap={canPick ? { scale: 0.96 } : undefined}
                      className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 px-2 py-4 text-center transition-[color,background-color,border-color,box-shadow,transform] duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-neon-400 peer-disabled:cursor-not-allowed sm:py-5 ${
                        locked
                          ? 'border-neon-400 bg-neon-400 text-on-neon shadow-lg shadow-neon-400/25'
                          : chosen
                            ? 'border-neon-400 bg-neon-400/10 text-neon-300 shadow-lg shadow-neon-400/15'
                            : current
                              ? 'border-ink-700 bg-ink-900 text-ink-400 opacity-50'
                              : 'border-ink-700 bg-linear-to-b from-ink-800/70 to-ink-900 text-white hover:-translate-y-0.5 hover:border-neon-400/50 hover:shadow-lg hover:shadow-black/20'
                      } ${!user ? 'opacity-60' : ''}`}
                    >
                      <span className="font-display text-3xl leading-none font-bold tabular-nums sm:text-4xl">{bucket.label}</span>
                      <span className="mt-1.5 text-[11px] font-semibold tracking-wider uppercase opacity-80">runs</span>
                    </motion.span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {!user && !isRestoring && (
            <Link
              to="/login"
              state={{ from: location.pathname }}
              className="mt-3 flex w-full items-center justify-center rounded-xl bg-neon-400 px-4 py-3 font-semibold text-on-neon hover:bg-neon-300"
            >
              Log in to predict
            </Link>
          )}

          {user && !current && (
            <button
              type="submit"
              disabled={!choice || submitting}
              aria-busy={submitting || undefined}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-neon-400 px-4 py-3 font-semibold text-on-neon transition-colors hover:bg-neon-300 disabled:cursor-not-allowed disabled:bg-ink-700 disabled:text-ink-400"
            >
              <Lock aria-hidden="true" className="size-4" />
              {submitting ? 'Locking in…' : choice ? `Lock in ${bucketLabel(choice)} runs` : 'Choose a bucket'}
            </button>
          )}

          <div role="status">
            {user && current && (
              <motion.p
                initial={{ opacity: 0, y: still ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3 flex items-start gap-2.5 rounded-xl border border-neon-400/30 bg-neon-400/5 px-3.5 py-3 text-sm"
              >
                <CheckCircle2 aria-hidden="true" className="mt-px size-4 shrink-0 text-neon-400" />
                <span>
                  <span className="font-semibold text-white">Locked in: {bucketLabel(current.bucket)} runs.</span>{' '}
                  <span className="text-ink-300">Scored when the over ends.</span>
                </span>
              </motion.p>
            )}
          </div>
          {submitError && (
            <p role="alert" className="mt-2 text-sm text-red-400">
              {submitError.message}
            </p>
          )}
          {!user && !isRestoring && (
            <p className="mt-2 text-center text-xs text-ink-400">Right bucket 10 points, the one next to it 3. One pick per over.</p>
          )}
        </form>
      )}

      {user && lastResult && <LastResult prediction={lastResult} />}
    </section>
  );
}

function StatusPill({ target, current }) {
  const [label, className] = !target
    ? ['Closed', 'bg-ink-800 text-ink-400']
    : current
      ? ['Locked in', 'bg-neon-400/15 text-neon-400']
      : ['Open', 'bg-sky-400/15 text-sky-300'];
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase ${className}`}>{label}</span>;
}

// Level, progress to the next one, streak and points, from the server's record.
function RewardsStrip({ record }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-ink-900/70 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-semibold text-white">{record.level.name}</span>
          <span className="font-display text-base font-bold text-neon-400 tabular-nums">{record.points} pts</span>
        </p>
        <LevelBar record={record} className="mt-1" />
      </div>
      <StreakFlame streak={record.streak} />
    </div>
  );
}

function LastResult({ prediction }) {
  const over = `Over ${prediction.over + 1}${prediction.innings === 2 ? ' (2nd innings)' : ''}`;
  if (prediction.status === 'void') {
    return (
      <p className="mt-4 border-t border-ink-700 pt-3 text-sm text-ink-400">
        {over} was never bowled, so your pick scored no points.
      </p>
    );
  }
  return (
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-ink-700 pt-3 text-sm">
      <p className="min-w-0 text-ink-300">
        <span className="block text-[11px] font-semibold tracking-wider text-ink-400 uppercase">Last result</span>
        {over}: {plural(prediction.actualRuns, 'run')} ({bucketLabel(prediction.actualBucket)}). You picked{' '}
        {bucketLabel(prediction.bucket)}.
      </p>
      <span
        aria-label={`${prediction.points} points`}
        className={`shrink-0 rounded-lg px-2.5 py-1 font-display text-xl leading-none font-bold tabular-nums ${POINTS_STYLE[prediction.points] ?? 'bg-ink-800 text-white'}`}
      >
        +{prediction.points}
      </span>
    </div>
  );
}

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// "over 9", or "over 1 of the 2nd innings" when the next over starts a new innings.
function describeOver(target, latestBall) {
  const sameInnings = latestBall && latestBall.game === target.game && latestBall.innings === target.innings;
  if (sameInnings || (!latestBall && target.innings === 1)) return `over ${target.over + 1}`;
  return `over ${target.over + 1} of the ${target.innings === 1 ? '1st' : '2nd'} innings`;
}

function lockHint(ballsLeft) {
  if (ballsLeft === null) return 'Locks at the first ball';
  if (ballsLeft === 0) return 'Locks at the next ball';
  return `Locks in ${plural(ballsLeft, 'ball')}`;
}
