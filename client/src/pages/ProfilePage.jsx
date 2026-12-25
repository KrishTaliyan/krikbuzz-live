import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Button from '../components/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { apiRequest } from '../services/api.js';

// The fan's own record in the demo match: rank, points and picks, from the leaderboard the server
// adds up from stored, server-scored predictions.
function usePredictionRecord(token) {
  const [record, setRecord] = useState({ status: 'loading', me: null });
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/api/matches/demo/leaderboard?limit=1', { token, signal: controller.signal })
      .then((board) => setRecord({ status: 'ready', me: board.me }))
      .catch((error) => {
        if (error.name !== 'AbortError') setRecord({ status: 'error', me: null });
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
    <section aria-labelledby="profile-heading" className="mx-auto max-w-md py-6 sm:py-12">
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

        <h2 className="mt-8 text-xs font-semibold uppercase tracking-wider text-ink-400">
          Your predictions · last 7 days{user.role === 'admin' && <span className="ml-2 text-neon-400">· admin</span>}
        </h2>
        {record.status === 'loading' && <div aria-hidden="true" className="mt-3 h-20 animate-pulse rounded-2xl bg-ink-900" />}
        {record.status === 'error' && <p className="mt-3 text-sm text-ink-300">Your record can&apos;t be loaded right now.</p>}
        {record.status === 'ready' && record.me && (
          <dl className="mt-3 grid grid-cols-3 gap-3">
            {[
              ['Rank', `#${record.me.rank}`],
              ['Points', record.me.points],
              ['Exact', `${record.me.exact} of ${record.me.predictions}`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-ink-700 bg-ink-900 p-4">
                <dt className="text-xs uppercase tracking-wider text-ink-400">{label}</dt>
                <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-white">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {record.status === 'ready' && !record.me && (
          <p className="mt-3 text-sm text-ink-300">
            No scored predictions yet.{' '}
            <Link to="/match/demo" className="font-semibold text-neon-400 hover:text-neon-300">
              Predict the next over
            </Link>
          </p>
        )}

        <Button variant="secondary" onClick={logout} className="mt-8 w-full">
          Log out
        </Button>
      </div>
    </section>
  );
}
