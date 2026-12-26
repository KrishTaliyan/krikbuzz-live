import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import Button from '../components/Button.jsx';
import Spinner from '../components/Spinner.jsx';
import Tabs from '../components/Tabs.jsx';
import AskPanel from '../components/match/AskPanel.jsx';
import BallFeed from '../components/match/BallFeed.jsx';
import CatchUpToast from '../components/match/CatchUpToast.jsx';
import ChatPanel from '../components/match/ChatPanel.jsx';
import CreasePanel from '../components/match/CreasePanel.jsx';
import LeaderboardPanel from '../components/match/LeaderboardPanel.jsx';
import PredictionCard from '../components/match/PredictionCard.jsx';
import SavedCopyNotice from '../components/match/SavedCopyNotice.jsx';
import ScorecardPanel from '../components/match/ScorecardPanel.jsx';
import ScorePanel from '../components/match/ScorePanel.jsx';
import ThisOver from '../components/match/ThisOver.jsx';
import WicketAlerts from '../components/match/WicketAlerts.jsx';
import WinCelebration from '../components/match/WinCelebration.jsx';
import { useChat } from '../hooks/useChat.js';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { usePredictions } from '../hooks/usePredictions.js';
import { useWicketAlerts } from '../hooks/useWicketAlerts.js';
import { ballKind, describeBall, endsInnings } from '../utils/cricket.js';
import { nextOverToPredict } from '../utils/predictions.js';

export default function LiveMatchPage() {
  const { matchId } = useParams();
  const live = useLiveMatch(matchId);
  const [activeTab, setActiveTab] = useState('feed');
  const { refreshScoreboard } = live;
  const predictions = usePredictions(matchId, { leaderboardUpdate: live.leaderboardUpdate, connection: live.connection });
  const chat = useChat(matchId, { chatLive: live.chatLive, connection: live.connection });
  const wicketAlerts = useWicketAlerts(matchId);

  // The scorecard tab shows the server's full scoreboard; fetch a fresh one when it is opened.
  useEffect(() => {
    if (activeTab === 'scorecard') refreshScoreboard();
  }, [activeTab, refreshScoreboard]);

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

  // Phone and tablet: one column, in this order. Laptop and wider: the match on the left (score,
  // crease, this over, the tabs) and the things a fan does on the right (predict, ask, alerts).
  // The order in the page is the same on every screen, so keyboard and screen-reader order match.
  return (
    <div className="mx-auto max-w-3xl space-y-4 lg:max-w-6xl">
      <title>{`${live.match.title} · Krikbuzz Live`}</title>
      {live.savedAt && <SavedCopyNotice savedAt={live.savedAt} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_24rem]">
        <ScorePanel
          match={live.match}
          latestBall={latestBall}
          scoreboard={live.scoreboard}
          connection={live.connection}
          watching={live.watching}
          momentBall={momentBall}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:col-start-1 lg:grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <CreasePanel latestBall={latestBall} />
          <ThisOver balls={live.balls} latestBall={latestBall} />
        </div>
        <aside aria-label="Play along" className="space-y-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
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
          <AskPanel matchId={matchId} />
          <WicketAlerts alerts={wicketAlerts} />
        </aside>
        <div className="min-w-0 lg:col-start-1">
          <Tabs
            label="Match details"
            activeId={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'feed', label: 'Ball by ball', shortLabel: 'Balls', content: <BallFeed balls={live.balls} commentary={live.commentary} /> },
              { id: 'scorecard', label: 'Scorecard', content: <ScorecardPanel scoreboard={live.scoreboard} /> },
              {
                id: 'leaderboard',
                label: 'Leaderboard',
                content: <LeaderboardPanel board={predictions.board} onRetry={predictions.retryBoard} />,
              },
              { id: 'chat', label: 'Chat', content: <ChatPanel chat={chat} /> },
            ]}
          />
        </div>
      </div>
      {/* Screen readers hear wickets, boundaries and innings changes, not every single ball. */}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <CatchUpToast catchUp={live.catchUp} />
      <WinCelebration celebration={predictions.celebration} onDone={predictions.dismissCelebration} />
    </div>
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
