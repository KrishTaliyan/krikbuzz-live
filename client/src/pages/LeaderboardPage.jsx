import LeaderboardPanel from '../components/match/LeaderboardPanel.jsx';
import MatchStrip from '../components/match/MatchStrip.jsx';
import { useMatch } from '../hooks/useMatch.js';

// The leaderboard on its own page: it updates live after every scored over (pushed over the
// match's WebSocket), so it no longer needs room on the live score screen.
export default function LeaderboardPage() {
  const { matchId, live, latestBall, predictions } = useMatch();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <title>Leaderboard · Krikbuzz Live</title>
      <MatchStrip matchId={matchId} live={live} latestBall={latestBall} />
      <h1 className="pt-2 font-display text-3xl font-bold uppercase sm:text-4xl">Leaderboard</h1>
      <LeaderboardPanel board={predictions.board} onRetry={predictions.retryBoard} matchId={matchId} />
    </div>
  );
}
