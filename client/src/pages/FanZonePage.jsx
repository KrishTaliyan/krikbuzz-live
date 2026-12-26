import AskPanel from '../components/match/AskPanel.jsx';
import ChatPanel from '../components/match/ChatPanel.jsx';
import MatchStrip from '../components/match/MatchStrip.jsx';
import { useMatch } from '../hooks/useMatch.js';

// Where fans talk: the match chat, and Ask the Match next to it on wider screens.
export default function FanZonePage() {
  const { matchId, live, latestBall, chat, ask } = useMatch();

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <title>Fan Zone · Krikbuzz Live</title>
      <MatchStrip matchId={matchId} live={live} latestBall={latestBall} />
      <h1 className="pt-2 font-display text-3xl font-bold uppercase sm:text-4xl">Fan Zone</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <section aria-labelledby="chat-heading" className="min-w-0">
          <h2 id="chat-heading" className="sr-only">
            Fan chat
          </h2>
          <ChatPanel chat={chat} connection={live.connection} watching={live.watching} />
        </section>
        <AskPanel ask={ask} />
      </div>
    </div>
  );
}
