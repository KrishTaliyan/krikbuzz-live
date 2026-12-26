import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { plural } from '../../utils/cricket.js';
import { teamStyle } from '../../utils/teams.js';
import ConnectionBadge from './ConnectionBadge.jsx';

// A one-line live score at the top of the predictions, leaderboard and fan zone pages, so the
// match stays in sight there too. Same data as the big score: the latest ball's scoreAfter.
export default function MatchStrip({ matchId, live, latestBall }) {
  const score = latestBall?.scoreAfter;
  const needed = score?.target ? score.target - score.runs : null;
  const ballsLeft = score?.target ? live.match.oversPerInnings * 6 - score.legalBalls : null;

  return (
    <Link
      to={`/match/${matchId}`}
      aria-label={`Live score${latestBall ? `: ${latestBall.battingTeam} ${score.runs} for ${score.wickets} after ${score.overs} overs` : ''}. Open the match`}
      className="group flex items-center gap-3 rounded-2xl border border-ink-700 bg-ink-850/80 px-3.5 py-2.5 transition-colors hover:border-ink-600"
    >
      <ConnectionBadge connection={live.connection} watching={null} />
      {latestBall ? (
        <p className="flex min-w-0 flex-1 items-baseline gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-full" style={{ backgroundColor: teamStyle(latestBall.battingTeam).color }} />
          <span className="truncate text-sm font-semibold">{latestBall.battingTeam}</span>
          <span className="font-display text-xl font-bold tabular-nums">
            {score.runs}/{score.wickets}
          </span>
          <span className="text-xs text-ink-400 tabular-nums">({score.overs})</span>
          {needed > 0 && ballsLeft > 0 && (
            <span className="hidden truncate text-xs text-neon-300 sm:inline">
              need {plural(needed, 'run')} from {plural(ballsLeft, 'ball')}
            </span>
          )}
        </p>
      ) : (
        <p className="flex-1 text-sm text-ink-300">The first ball is about to be bowled.</p>
      )}
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-400 transition-colors group-hover:text-neon-400" />
    </Link>
  );
}
