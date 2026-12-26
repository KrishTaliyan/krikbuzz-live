import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Button from '../components/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { BadgeGrid, LevelBar, StreakFlame } from '../components/rewards.jsx';
import { apiRequest } from '../services/api.js';

// The fan's own record in the demo match: rank from the leaderboard, and points, streak, level
// and badges from the record. Both are worked out by the server from stored, scored predictions.
function usePredictionRecord(token) {
  const [record, setRecord] = useState({ status: 'loading', me: null, record: null });
  useEffect(() => {
    const controller = new AbortController();
    const options = { token, signal: controller.signal };
    Promise.all([
      apiRequest('/api/matches/demo/leaderboard?limit=1', options),
      apiRequest('/api/matches/demo/predictions', options),
    ])
      .then(([board, mine]) => setRecord({ status: 'ready', me: board.me, record: mine.record }))
      .catch((error) => {
        if (error.name !== 'AbortError') setRecord({ status: 'error', me: null, record: null });
      });
    return () => controller.abort();
  }, [token]);
  return record;
}

export default function ProfilePage() {
  // RequireAuth guarantees a user is logged in before this page renders.
  const { user, token, logout } = useAuth();
  const record = usePredictionRecord(token);

  return (
    <section aria-labelledby="profile-heading" className="mx-auto max-w-lg py-6 sm:py-12">
      <title>Profile · Krikbuzz Live</title>
      <div className="rounded-3xl border border-ink-700 bg-ink-850/90 p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-14 place-items-center rounded-2xl bg-neon-400 font-display text-2xl font-bold text-ink-950"
          >
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h1 id="profile-heading" className="truncate font-display text-3xl font-bold uppercase">
              {user.name}
            </h1>
            <p className="truncate text-sm text-ink-300">{user.email}</p>
          </div>
        </div>

        {record.status === 'loading' && <div aria-hidden="true" className="mt-8 h-40 animate-pulse rounded-2xl bg-ink-900" />}
        {record.status === 'error' && <p className="mt-8 text-sm text-ink-300">Your record can&apos;t be loaded right now.</p>}
        {record.status === 'ready' && record.record && (
          <>
            <div className="mt-8 rounded-2xl border border-ink-700 bg-ink-900 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-400">
                    Level{user.role === 'admin' && <span className="ml-2 text-neon-400">· admin</span>}
                  </p>
                  <p className="mt-0.5 font-display text-2xl font-bold uppercase text-white">{record.record.level.name}</p>
                </div>
                <StreakFlame streak={record.record.streak} />
              </div>
              <LevelBar record={record.record} className="mt-3" />
            </div>

            <dl className="mt-3 grid grid-cols-4 gap-2">
              {[
                ['Rank', record.me ? `#${record.me.rank}` : '–'],
                ['Points', record.record.points],
                ['Exact', record.record.exact],
                ['Best run', record.record.bestStreak],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-ink-700 bg-ink-900 px-2 py-3 text-center">
                  <dt className="text-[11px] uppercase tracking-wider text-ink-400">{label}</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-white">{value}</dd>
                </div>
              ))}
            </dl>
            {record.record.predictions === 0 && (
              <p className="mt-3 text-sm text-ink-300">
                No scored predictions yet.{' '}
                <Link to="/match/demo/predict" className="font-semibold text-neon-400 hover:text-neon-300">
                  Predict the next over
                </Link>
              </p>
            )}

            <h2 className="mt-8 text-xs font-semibold uppercase tracking-wider text-ink-400">
              Badges · {record.record.badges.filter((badge) => badge.earned).length} of {record.record.badges.length} · last 7 days
            </h2>
            <div className="mt-3">
              <BadgeGrid badges={record.record.badges} />
            </div>
          </>
        )}

        <Button variant="secondary" onClick={logout} className="mt-8 w-full">
          Log out
        </Button>
      </div>
    </section>
  );
}
