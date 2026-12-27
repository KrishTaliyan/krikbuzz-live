import { useMemo } from 'react';
import { Outlet, useLocation, useParams } from 'react-router';
import Button from '../components/Button.jsx';
import PageFade from '../components/PageFade.jsx';
import Spinner from '../components/Spinner.jsx';
import CatchUpToast from '../components/match/CatchUpToast.jsx';
import WinCelebration from '../components/match/WinCelebration.jsx';
import { useAsk } from '../hooks/useAsk.js';
import { useChat } from '../hooks/useChat.js';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { usePredictions } from '../hooks/usePredictions.js';
import { useSummaries } from '../hooks/useSummaries.js';
import { ballKind, describeBall, endsInnings } from '../utils/cricket.js';
import { nextOverToPredict } from '../utils/predictions.js';

// Every page of a match (live score, predictions, leaderboard, fan zone) sits inside this layout,
// so moving between them keeps one WebSocket, one chat history and one Ask conversation instead
// of reconnecting and reloading on every tap. The pages read it all with useMatch().
export default function MatchLayout() {
  const { matchId } = useParams();
  const { pathname } = useLocation();
  const live = useLiveMatch(matchId);
  const predictions = usePredictions(matchId, { leaderboardUpdate: live.leaderboardUpdate, connection: live.connection });
  const chat = useChat(matchId, { chatLive: live.chatLive, connection: live.connection });
  const ask = useAsk(matchId);
  const summaries = useSummaries(matchId, { latest: live.inningsSummary, connection: live.connection });

  const latestBall = live.balls.at(-1) ?? null;
  // Celebrate only balls that arrived live, not ones replayed after a reconnect.
  const momentBall = latestBall && live.liveSince !== null && latestBall.seq > live.liveSince ? latestBall : null;
  const announcement = useMemo(() => describeMoment(momentBall, live.match), [momentBall, live.match]);
  const oversPerInnings = live.match?.oversPerInnings;
  const nextOver = useMemo(
    () => (oversPerInnings ? nextOverToPredict(latestBall, oversPerInnings) : null),
    [latestBall, oversPerInnings],
  );

  if (live.phase === 'loading') {
    return (
      <p role="status" className="flex items-center justify-center gap-3 py-24 text-ink-300">
        <Spinner className="size-5 text-neon-400" />
        Loading the match…
      </p>
    );
  }

  if (live.phase === 'error') {
    return (
      <div role="alert" className="mx-auto max-w-md py-20 text-center">
        <h1 className="font-display text-3xl font-bold uppercase">Can&apos;t load the match</h1>
        <p className="mt-3 text-ink-300">
          {live.error?.status === 404 ? 'This match does not exist.' : live.error?.message}
        </p>
        {live.error?.status !== 404 && (
          <Button onClick={live.retryLoad} className="mt-8">
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      {/* Only the page fades in; the state above it (connection, chat, Ask) is kept. */}
      <PageFade key={pathname}>
        <Outlet context={{ matchId, live, latestBall, momentBall, nextOver, predictions, chat, ask, summaries }} />
      </PageFade>
      {/* Screen readers hear wickets, boundaries and innings changes, not every single ball. */}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <CatchUpToast catchUp={live.catchUp} />
      <WinCelebration celebration={predictions.celebration} onDone={predictions.dismissCelebration} />
    </>
  );
}

function describeMoment(ball, match) {
  if (!ball || !match) return '';
  const { runs, wickets, overs } = ball.scoreAfter;
  const score = `${ball.battingTeam} ${runs} for ${wickets} after ${overs} overs.`;
  if (endsInnings(ball, match.oversPerInnings)) return `End of innings. ${score}`;
  if (['wicket', 'four', 'six'].includes(ballKind(ball))) return `${describeBall(ball)}. ${score}`;
  return '';
}
