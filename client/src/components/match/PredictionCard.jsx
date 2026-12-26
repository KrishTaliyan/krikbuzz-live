import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import { plural } from '../../utils/cricket.js';
import { BUCKETS, WICKET_CALLS, bucketLabel, isSameOver, legalBallsBeforeOver, marketOf } from '../../utils/predictions.js';
import { LevelBar, StreakFlame } from '../rewards.jsx';

const pointsStyle = (points) => (points >= 8 ? 'text-neon-400' : points > 0 ? 'text-amber-300' : 'text-ink-400');

// "Predict the next over": a runs bucket and a wicket call, one tap each to lock in. The server
// decides whether the over is still open and scores it after the over; this card only shows what
// the server says.
export default function PredictionCard({ target, latestBall, predictions, record, submit, submitting, submitError, clearSubmitError }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();

  const targetKey = target ? `${target.game}-${target.innings}-${target.over}` : 'none';
  // A message about one over (e.g. "already started") is out of date once the next over is offered.
  useEffect(() => {
    clearSubmitError();
  }, [targetKey, clearSubmitError]);

  const forTarget = (market) =>
    target ? (predictions.find((p) => isSameOver(p, target) && marketOf(p) === market) ?? null) : null;
  const current = forTarget('runs');
  const currentCall = forTarget('wicket');
  // The newest settled over, with both of the fan's picks for it.
  const lastSettled = predictions.find((prediction) => prediction.status !== 'pending') ?? null;
  const lastResults = lastSettled
    ? predictions.filter((p) => p.status !== 'pending' && isSameOver(p, lastSettled)).sort((a, b) => Number(marketOf(a) === 'wicket') - Number(marketOf(b) === 'wicket'))
    : [];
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
          <p className="text-sm text-ink-300">
            How many runs will the next over bring, and will a wicket fall? Right bucket 10 points, within 2 runs 3; a right
            wicket call 8 (yes) or 2 (no).
          </p>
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
                  onClick={() => submit(target, { bucket: bucket.id })}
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

          <div className="mt-3 flex items-center justify-between gap-3">
            <p id="wicket-call-label" className="text-sm font-semibold text-white">
              Wicket this over?
            </p>
            <div role="group" aria-labelledby="wicket-call-label" className="grid grid-cols-2 gap-2">
              {WICKET_CALLS.map((call) => {
                const picked = currentCall?.call === call.id;
                return (
                  <button
                    key={call.id}
                    type="button"
                    aria-pressed={picked}
                    aria-label={`${call.spoken}, ${call.points} points if right`}
                    disabled={Boolean(currentCall) || submitting}
                    onClick={() => submit(target, { market: 'wicket', call: call.id })}
                    className={`min-w-20 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                      picked
                        ? call.id === 'yes'
                          ? 'border-red-400 bg-red-500 text-white'
                          : 'border-neon-400 bg-neon-400 text-ink-950'
                        : 'border-ink-600 bg-ink-900 text-white enabled:hover:border-neon-400 enabled:hover:text-neon-400 disabled:opacity-50'
                    }`}
                  >
                    {call.label} <span className="text-xs font-normal opacity-75">+{call.points}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p role="status" className="mt-3 min-h-5 text-sm text-ink-300">
            {submitting && 'Locking in your pick…'}
            {!submitting && (current || currentCall) && describeLocked(current, currentCall)}
            {!submitting && !current && !currentCall && !submitError && 'Tap a bucket and a wicket call to lock them in. One of each per over.'}
          </p>
          {submitError && (
            <p role="alert" className="text-sm text-red-400">
              {submitError.message}
            </p>
          )}
        </>
      )}

      {user && lastResults.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-ink-700 pt-3">
          {lastResults.map((prediction) => (
            <LastResult key={prediction.id} prediction={prediction} />
          ))}
        </div>
      )}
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

function describeLocked(runsPick, wicketPick) {
  const parts = [];
  if (runsPick) parts.push(`${bucketLabel(runsPick.bucket)} runs`);
  if (wicketPick) parts.push(wicketPick.call === 'yes' ? 'a wicket' : 'no wicket');
  const missing = !runsPick ? ' Pick a runs bucket too.' : !wicketPick ? ' Make a wicket call too.' : '';
  return `Locked in: ${parts.join(' and ')}. Scored when the over ends.${missing}`;
}

function LastResult({ prediction }) {
  const over = `Over ${prediction.over + 1}${prediction.innings === 2 ? ' (2nd innings)' : ''}`;
  if (prediction.status === 'void') {
    return <p className="text-sm text-ink-400">{over} was never bowled, so your pick scored no points.</p>;
  }
  const text =
    marketOf(prediction) === 'wicket'
      ? `${over}: ${prediction.actualWickets > 0 ? plural(prediction.actualWickets, 'wicket') : 'no wicket'}. You called ${prediction.call === 'yes' ? 'a wicket' : 'no wicket'}.`
      : `${over}: ${plural(prediction.actualRuns, 'run')} (${bucketLabel(prediction.actualBucket)}). You picked ${bucketLabel(prediction.bucket)}.`;
  return (
    <p className="flex items-center justify-between gap-3 text-sm">
      <span className="min-w-0 text-ink-300">{text}</span>
      <span className={`shrink-0 font-display text-xl font-bold tabular-nums ${pointsStyle(prediction.points)}`}>+{prediction.points}</span>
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
