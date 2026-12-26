import { Link } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import Avatar from '../Avatar.jsx';
import Button from '../Button.jsx';
import Spinner from '../Spinner.jsx';

const MEDALS = { 1: 'text-amber-300', 2: 'text-ink-300', 3: 'text-orange-400' };

// Top fans by prediction points. The totals come from the server, added up from the stored,
// server-scored predictions, and update live after every over.
export default function LeaderboardPanel({ board, onRetry, matchId }) {
  const { user } = useAuth();

  if (board.status === 'loading') {
    return (
      <p role="status" className="flex items-center justify-center gap-3 py-10 text-ink-300">
        <Spinner className="size-5 text-neon-400" />
        Loading the leaderboard…
      </p>
    );
  }

  if (board.status === 'error') {
    return (
      <div role="alert" className="py-10 text-center">
        <p className="text-ink-300">{board.error?.message ?? 'Could not load the leaderboard.'}</p>
        <Button variant="secondary" onClick={onRetry} className="mt-4">
          Try again
        </Button>
      </div>
    );
  }

  const { leaderboard, me, players } = board.data;
  const meOutsideTop = me && !leaderboard.some((entry) => entry.userId === me.userId);

  return (
    <div className="space-y-4">
      {user && <YourRank me={me} matchId={matchId} />}

      {leaderboard.length === 0 ? (
        <p className="rounded-3xl border border-ink-700 bg-ink-850/80 px-4 py-10 text-center text-ink-300">
          No points scored yet. Predict the next over and you could be first on the board.
        </p>
      ) : (
        <div className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
          <table className="w-full text-sm">
            <caption className="pb-3 text-left text-xs text-ink-400">
              {players === 1 ? '1 fan' : `${players} fans`} on the board · last 7 days · updates after every over
            </caption>
            <thead>
              <tr className="text-left text-xs tracking-wider text-ink-400 uppercase">
                <th scope="col" className="w-9 pb-2 font-medium">#</th>
                <th scope="col" className="pb-2 font-medium">Fan</th>
                <th scope="col" className="pb-2 text-right font-medium">
                  <abbr title="Picks in the right bucket" className="no-underline">Correct</abbr>
                </th>
                <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">Picks</th>
                <th scope="col" className="pb-2 pl-3 text-right font-medium">Points</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {leaderboard.map((entry) => (
                <Row key={entry.userId} entry={entry} isMe={entry.userId === user?.id} />
              ))}
              {meOutsideTop && (
                <>
                  <tr aria-hidden="true">
                    <td colSpan={5} className="py-1 text-center text-ink-600">⋯</td>
                  </tr>
                  <Row entry={me} isMe />
                </>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function YourRank({ me, matchId }) {
  if (!me) {
    return (
      <p className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-700 bg-ink-850/80 px-4 py-3 text-sm text-ink-300">
        You&apos;re not on the board yet: your first scored pick puts you on it.
        {matchId && (
          <Link to={`/match/${matchId}/predict`} className="font-semibold whitespace-nowrap text-neon-400 hover:text-neon-300">
            Predict the next over
          </Link>
        )}
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-3 divide-x divide-ink-700 rounded-2xl border border-neon-400/30 bg-neon-400/5 py-3 text-center">
      {[
        ['Your rank', `#${me.rank}`],
        ['Points', me.points],
        ['Correct', me.exact],
      ].map(([label, value]) => (
        <div key={label}>
          <dt className="text-[11px] font-semibold tracking-wider text-ink-400 uppercase">{label}</dt>
          <dd className="font-display text-2xl font-bold text-white tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ entry, isMe }) {
  return (
    <tr className={`border-t border-ink-700/50 ${isMe ? 'bg-neon-400/[0.07]' : ''}`}>
      <td className={`py-2.5 pl-1 font-display text-lg font-bold ${MEDALS[entry.rank] ?? 'text-ink-400'}`}>{entry.rank}</td>
      <th scope="row" className="py-2.5 text-left font-normal">
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar id={entry.userId} name={entry.name} />
          <span className="min-w-0">
            <span className={`flex items-center gap-2 font-semibold ${isMe ? 'text-neon-300' : 'text-white'}`}>
              <span className="truncate">{entry.name}</span>
              {isMe && <span className="shrink-0 rounded-md bg-neon-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-neon-400">You</span>}
            </span>
            {entry.level && <span className="block text-[11px] text-ink-400">{entry.level.name}</span>}
          </span>
        </span>
      </th>
      <td className="py-2.5 text-right text-ink-300">{entry.exact}</td>
      <td className="hidden py-2.5 text-right text-ink-300 sm:table-cell">{entry.predictions}</td>
      <td className="py-2.5 pl-3 text-right font-display text-xl font-bold text-white">{entry.points}</td>
    </tr>
  );
}
