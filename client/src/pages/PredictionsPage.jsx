import { Trophy } from 'lucide-react';
import { Link } from 'react-router';
import MatchStrip from '../components/match/MatchStrip.jsx';
import PredictionCard from '../components/match/PredictionCard.jsx';
import Spinner from '../components/Spinner.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useMatch } from '../hooks/useMatch.js';
import { plural } from '../utils/cricket.js';
import { bucketLabel } from '../utils/predictions.js';

// The predictions page: the next over to call, how points work and the fan's own picks.
// Points and results are the server's; nothing is scored here.
export default function PredictionsPage() {
  const { matchId, live, latestBall, nextOver, predictions } = useMatch();
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <title>Predictions · Krikbuzz Live</title>
      <MatchStrip matchId={matchId} live={live} latestBall={latestBall} />
      <h1 className="pt-2 font-display text-3xl font-bold uppercase sm:text-4xl">Predictions</h1>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-4">
          <PredictionCard
            target={nextOver}
            latestBall={latestBall}
            predictions={predictions.predictions}
            record={predictions.record}
            submit={predictions.submit}
            submitting={predictions.submitting}
            submitError={predictions.submitError}
            clearSubmitError={predictions.clearSubmitError}
          />
          {user && <PickHistory predictions={predictions.predictions} status={predictions.predictionsStatus} />}
        </div>

        <aside aria-labelledby="rules-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
          <h2 id="rules-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
            How points work
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            {[
              ['10', 'text-neon-400', 'Right bucket'],
              ['3', 'text-amber-300', 'The bucket next to it'],
              ['0', 'text-ink-400', 'Two buckets away'],
            ].map(([points, colour, label]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="text-ink-300">{label}</dt>
                <dd className={`font-display text-xl font-bold tabular-nums ${colour}`}>+{points}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 border-t border-ink-700 pt-3 text-xs leading-relaxed text-ink-400">
            One pick per over. It locks when the over&apos;s first ball is bowled, and the server scores it from the
            stored balls when the over ends. Wides and no-balls count toward the over&apos;s runs.
          </p>
          <Link
            to={`/match/${matchId}/leaderboard`}
            className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-ink-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-neon-400 hover:text-neon-400"
          >
            <Trophy aria-hidden="true" className="size-4" />
            See the leaderboard
          </Link>
        </aside>
      </div>
    </div>
  );
}

const POINTS_STYLE = { 10: 'bg-neon-400 text-on-neon', 3: 'bg-amber-400/20 text-amber-300', 0: 'bg-ink-800 text-ink-400' };

function PickHistory({ predictions, status }) {
  return (
    <section aria-labelledby="history-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <h2 id="history-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
        Your picks
      </h2>
      {status === 'loading' && (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm text-ink-300">
          <Spinner className="size-4 text-neon-400" />
          Loading your picks…
        </p>
      )}
      {status === 'error' && <p className="mt-3 text-sm text-ink-300">Your picks can&apos;t be loaded right now.</p>}
      {status !== 'loading' && status !== 'error' && predictions.length === 0 && (
        <p className="mt-3 text-sm text-ink-300">No picks yet. Your first one goes above.</p>
      )}
      {predictions.length > 0 && (
        <ol className="mt-2 divide-y divide-ink-700/60">
          {predictions.map((prediction) => (
            <li key={prediction.id} className="flex items-center gap-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  Over {prediction.over + 1}
                  <span className="font-normal text-ink-400">
                    {' '}
                    · {prediction.innings === 1 ? '1st' : '2nd'} innings · game {prediction.game}
                  </span>
                </p>
                <p className="text-ink-300">
                  You picked <span className="font-semibold text-white">{bucketLabel(prediction.bucket)}</span>
                  {prediction.status === 'scored' && (
                    <>
                      {' '}
                      · {plural(prediction.actualRuns, 'run')} were scored
                    </>
                  )}
                  {prediction.status === 'pending' && ' · waiting for the over'}
                  {prediction.status === 'void' && ' · the over was never bowled'}
                </p>
              </div>
              {prediction.status === 'scored' && (
                <span className={`shrink-0 rounded-lg px-2 py-1 font-display text-lg leading-none font-bold tabular-nums ${POINTS_STYLE[prediction.points] ?? 'bg-ink-800'}`}>
                  +{prediction.points}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
