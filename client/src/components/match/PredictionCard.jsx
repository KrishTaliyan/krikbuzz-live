import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import { plural } from '../../utils/cricket.js';
import { BUCKETS, bucketLabel, isSameOver, legalBallsBeforeOver } from '../../utils/predictions.js';
import { LevelBar, StreakFlame } from '../rewards.jsx';

const POINTS_STYLE = {
  10: 'text-neon-400',
  3: 'text-amber-300',
  0: 'text-ink-400',
};

// "Predict the next over": three buckets, one tap to lock in. The server decides whether the
// over is still open and scores it after the over; this card only shows what the server says.
export default function PredictionCard({ target, latestBall, predictions, record, submit, submitting, submitError, clearSubmitError }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();

  const targetKey = target ? `${target.game}-${target.innings}-${target.over}` : 'none';
  // A message about one over (e.g. "already started") is out of date once the next over is offered.
  useEffect(() => {
    clearSubmitError();
  }, [targetKey, clearSubmitError]);

  const current = target ? predictions.find((prediction) => isSameOver(prediction, target)) : null;
  const lastResult = predictions.find((prediction) => prediction.status !== 'pending') ?? null;
  const ballsLeft = target ? legalBallsBeforeOver(latestBall, target) : null;

  return (
    <section aria-labelledby="predict-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="predict-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
          {target ? `Predict ${describeOver(target, latestBall)}` : 'Predict the next over'}
        </h2>
        {target && <p className="text-xs text-ink-400">{lockHint(ballsLeft)}</p>}
      </div>

      {user && record && <RewardsStrip record={record} />}

      {!target && (
        <p className="mt-3 text-sm text-ink-300">This is the last over of the game. Predictions open again as soon as the next game starts.</p>
      )}

      {target && !user && !isRestoring && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-300">How many runs will the next over bring? Right bucket 10 points, the one next to it 3.</p>
          <Link
            to="/login"
            state={{ from: location.pathname }}
            className="rounded-xl bg-neon-400 px-4 py-2 text-sm font-semibold whitespace-nowrap text-ink-950 hover:bg-neon-300"
          >
            Log in to predict
          </Link>
        </div>
      )}

      {target && user && (
        <>
          <div role="group" aria-label={`Runs in ${describeOver(target, latestBall)}`} className="mt-3 grid grid-cols-3 gap-2">
            {BUCKETS.map((bucket) => {
              const picked = current?.bucket === bucket.id;
              return (
                <button
                  key={bucket.id}
                  type="button"
                  aria-pressed={picked}
                  aria-label={bucket.spoken}
                  disabled={Boolean(current) || submitting}
                  onClick={() => submit(target, bucket.id)}
                  className={`rounded-2xl border px-2 py-3 text-center transition-colors disabled:cursor-not-allowed ${
                    picked
                      ? 'border-neon-400 bg-neon-400 text-ink-950'
                      : 'border-ink-600 bg-ink-900 text-white enabled:hover:border-neon-400 enabled:hover:text-neon-400 disabled:opacity-50'
                  }`}
                >
                  <span className="block font-display text-2xl leading-none font-bold tabular-nums">{bucket.label}</span>
                  <span className="mt-1 block text-[11px] tracking-wider uppercase opacity-80">runs</span>
                </button>
              );
            })}
          </div>

          <p role="status" className="mt-3 min-h-5 text-sm text-ink-300">
            {submitting && 'Locking in your pick…'}
            {!submitting && current && `Locked in: ${bucketLabel(current.bucket)} runs. Scored when the over ends.`}
            {!submitting && !current && !submitError && 'Tap a bucket to lock it in. One pick per over.'}
          </p>
          {submitError && (
            <p role="alert" className="text-sm text-red-400">
              {submitError.message}
            </p>
          )}
        </>
      )}

      {user && lastResult && <LastResult prediction={lastResult} />}
    </section>
  );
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
      <p className="mt-3 border-t border-ink-700 pt-3 text-sm text-ink-400">
        {over} was never bowled, so your pick scored no points.
      </p>
    );
  }
  return (
    <p className="mt-3 flex items-center justify-between gap-3 border-t border-ink-700 pt-3 text-sm">
      <span className="min-w-0 text-ink-300">
        {over}: {plural(prediction.actualRuns, 'run')} ({bucketLabel(prediction.actualBucket)}). You picked{' '}
        {bucketLabel(prediction.bucket)}.
      </span>
      <span className={`shrink-0 font-display text-xl font-bold tabular-nums ${POINTS_STYLE[prediction.points] ?? 'text-white'}`}>
        +{prediction.points}
      </span>
    </p>
  );
}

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
