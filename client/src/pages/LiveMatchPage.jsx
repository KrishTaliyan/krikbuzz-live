import { ChevronRight, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Tabs from '../components/Tabs.jsx';
import AskPanel from '../components/match/AskPanel.jsx';
import BallFeed from '../components/match/BallFeed.jsx';
import CreasePanel from '../components/match/CreasePanel.jsx';
import PredictionCard from '../components/match/PredictionCard.jsx';
import SavedCopyNotice from '../components/match/SavedCopyNotice.jsx';
import ScorecardPanel from '../components/match/ScorecardPanel.jsx';
import ScorePanel from '../components/match/ScorePanel.jsx';
import RecentOvers from '../components/match/RecentOvers.jsx';
import WicketAlerts from '../components/match/WicketAlerts.jsx';
import { useMatch } from '../hooks/useMatch.js';
import { useWicketAlerts } from '../hooks/useWicketAlerts.js';

export default function LiveMatchPage() {
  const { matchId, live, latestBall, momentBall, nextOver, predictions, ask } = useMatch();
  const [activeTab, setActiveTab] = useState('feed');
  const { refreshScoreboard } = live;
  const wicketAlerts = useWicketAlerts(matchId);

  // The scorecard tab shows the server's full scoreboard: fetched when the tab is opened, and again
  // while it is open after each over and each wicket (not every ball: one cached request per over).
  const scorecardMoment = latestBall
    ? `${latestBall.game}-${latestBall.innings}-${latestBall.over}-${latestBall.scoreAfter.wickets}`
    : 'start';
  useEffect(() => {
    if (activeTab === 'scorecard') refreshScoreboard();
  }, [activeTab, refreshScoreboard, scorecardMoment]);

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
          <RecentOvers balls={live.balls} latestBall={latestBall} />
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
          {/* Phones: a one-line link keeps the score and commentary close together; the full
              conversation is on the Fan Zone page. Laptops have room for it here. */}
          <Link
            to={`/match/${matchId}/fans?view=ask`}
            className="group flex items-center gap-3 rounded-3xl border border-ink-700 bg-ink-850/80 p-4 transition-colors hover:border-neon-400/60 lg:hidden"
          >
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-neon-400/15 text-neon-400 ring-1 ring-neon-400/40">
              <Sparkles className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xl leading-tight font-bold uppercase">Ask the match</span>
              <span className="block text-xs text-ink-400">Questions answered from this match&apos;s live data</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-400 transition-colors group-hover:text-neon-400" />
          </Link>
          <div className="hidden lg:block">
            <AskPanel ask={ask} />
          </div>
          <WicketAlerts alerts={wicketAlerts} />
        </aside>
        <div className="min-w-0 lg:col-start-1">
          <Tabs
            label="Match details"
            activeId={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'feed', label: 'Ball by ball', content: <BallFeed balls={live.balls} commentary={live.commentary} /> },
              { id: 'scorecard', label: 'Scorecard', content: <ScorecardPanel scoreboard={live.scoreboard} latestBall={latestBall} /> },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
