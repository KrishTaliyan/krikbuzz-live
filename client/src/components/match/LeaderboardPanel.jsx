import { useAuth } from '../../hooks/useAuth.js';
import Button from '../Button.jsx';
import Spinner from '../Spinner.jsx';

// Top fans by prediction points. The totals come from the server, added up from the stored,
// server-scored predictions, and update live after every over.
export default function LeaderboardPanel({ board, onRetry }) {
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
  if (leaderboard.length === 0) {
    return (
      <p className="py-10 text-center text-ink-300">
        No points scored yet. Predict the next over and you could be first on the board.
      </p>
    );
  }

  const meOutsideTop = me && !leaderboard.some((entry) => entry.userId === me.userId);

  return (
    <div className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <table className="w-full text-sm">
        <caption className="pb-3 text-left text-xs text-ink-400">
          {players === 1 ? '1 fan' : `${players} fans`} on the board · runs: 10 for the right bucket, 3 within 2 runs · wicket call: 8 (yes) or 2 (no) ·
          last 7 days
        </caption>
        <thead>
          <tr className="text-left text-xs tracking-wider text-ink-400 uppercase">
            <th scope="col" className="w-10 pb-2 font-medium">#</th>
            <th scope="col" className="pb-2 font-medium">Fan</th>
            <th scope="col" className="pb-2 text-right font-medium">
              <abbr title="Right bucket" className="no-underline">Exact</abbr>
            </th>
            <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">Picks</th>
            <th scope="col" className="pb-2 text-right font-medium">Pts</th>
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
  );
}

function Row({ entry, isMe }) {
  return (
    <tr className={isMe ? 'text-neon-300' : ''}>
      <td className="py-1.5 text-ink-400">{entry.rank}</td>
      <th scope="row" className="py-1.5 text-left font-semibold">
        {entry.name}
        {isMe && <span className="ml-2 rounded-md bg-neon-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-neon-400">You</span>}
        {entry.level && <span className="block text-[11px] font-normal text-ink-400">{entry.level.name}</span>}
      </th>
      <td className="py-1.5 text-right">{entry.exact}</td>
      <td className="hidden py-1.5 text-right sm:table-cell">{entry.predictions}</td>
      <td className="py-1.5 text-right font-display text-lg font-bold">{entry.points}</td>
    </tr>
  );
}
