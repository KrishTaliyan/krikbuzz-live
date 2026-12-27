import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { ordinalInnings } from '../utils/cricket.js';
import { teamStyle } from '../utils/teams.js';
import Button from './Button.jsx';
import ConnectionBadge from './match/ConnectionBadge.jsx';
import BallChip from './match/BallChip.jsx';

// Home page card for the always-live demo match, updating in real time.
export default function LiveMatchCard({ matchId = 'demo' }) {
  const live = useLiveMatch(matchId);

  if (live.phase === 'loading') {
    return <div aria-hidden="true" className="h-56 animate-pulse rounded-3xl border border-ink-700 bg-ink-850" />;
  }

  if (live.phase === 'error') {
    return (
      <div role="alert" className="rounded-3xl border border-ink-700 bg-ink-850 p-6">
        <p className="font-semibold">The match server can&apos;t be reached right now.</p>
        <p className="mt-1 text-sm text-ink-300">{live.error?.message}</p>
        <Button variant="secondary" onClick={live.retryLoad} className="mt-4">
          Try again
        </Button>
      </div>
    );
  }

  const latest = live.balls.at(-1);
  // The last six deliveries of this innings (not the end of the previous one as a new innings starts).
  const recent = latest
    ? live.balls.filter((ball) => ball.game === latest.game && ball.innings === latest.innings).slice(-6)
    : [];
  const batting = latest ? teamStyle(latest.battingTeam) : null;

  return (
    <article className="on-pitch rounded-3xl border border-ink-700 bg-ink-850/90 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ConnectionBadge connection={live.connection} watching={live.watching} />
        <p className="text-xs uppercase tracking-wider text-ink-400">
          {live.match.format} · {latest ? ordinalInnings(latest.innings) : 'Starting'}
        </p>
      </div>
      <h2 className="mt-4 font-display text-2xl font-bold uppercase">{live.match.title}</h2>

      {latest ? (
        <div className="mt-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink-300">
            <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: batting.color }} />
            {latest.battingTeam}
          </p>
          <p className="mt-1 flex items-baseline gap-3">
            <span className="font-display text-5xl font-bold tabular-nums">
              {latest.scoreAfter.runs}/{latest.scoreAfter.wickets}
            </span>
            <span className="text-ink-300 tabular-nums">({latest.scoreAfter.overs} ov)</span>
            {latest.scoreAfter.target && (
              <span className="text-sm text-ink-400 tabular-nums">target {latest.scoreAfter.target}</span>
            )}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-ink-300">The first ball is about to be bowled.</p>
      )}

      {recent.length > 0 && (
        <ol aria-label="Last six deliveries" className="mt-4 flex gap-1.5">
          {recent.map((ball) => (
            <li key={ball.seq}>
              <BallChip ball={ball} size="sm" />
            </li>
          ))}
        </ol>
      )}

      <Link
        to={`/match/${matchId}`}
        className="mt-6 inline-flex items-center gap-2 rounded-xl bg-neon-400 px-5 py-3 font-semibold text-on-neon hover:bg-neon-300"
      >
        Watch live
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </article>
  );
}
