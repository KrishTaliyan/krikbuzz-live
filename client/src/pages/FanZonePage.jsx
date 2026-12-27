import { MessagesSquare, Sparkles } from 'lucide-react';
import { useSearchParams } from 'react-router';
import AskPanel from '../components/match/AskPanel.jsx';
import ChatPanel from '../components/match/ChatPanel.jsx';
import MatchStrip from '../components/match/MatchStrip.jsx';
import { useMatch } from '../hooks/useMatch.js';

const VIEWS = [
  { id: 'chat', label: 'Fan chat', icon: MessagesSquare },
  { id: 'ask', label: 'Ask the match', icon: Sparkles },
];

// Where fans talk: the match chat and Ask the Match. Side by side on laptops; on phones a switch
// shows one at a time, so neither is buried under the other. ?view=ask opens Ask directly.
export default function FanZonePage() {
  const { matchId, live, latestBall, chat, ask } = useMatch();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'ask' ? 'ask' : 'chat';

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <title>Fan Zone · Krikbuzz Live</title>
      <MatchStrip matchId={matchId} live={live} latestBall={latestBall} />
      <h1 className="pt-2 font-display text-3xl font-bold uppercase sm:text-4xl">Fan Zone</h1>

      <div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-2xl border border-ink-700 bg-ink-900 p-1 lg:hidden">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setParams(id === 'ask' ? { view: 'ask' } : {}, { replace: true })}
            className={`flex items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold transition-colors ${
              view === id ? 'bg-ink-700 text-neon-400' : 'text-ink-300 hover:text-white'
            }`}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <section aria-labelledby="chat-heading" className={`min-w-0 ${view === 'chat' ? '' : 'hidden lg:block'}`}>
          <ChatPanel chat={chat} connection={live.connection} watching={live.watching} />
        </section>
        <div className={view === 'ask' ? '' : 'hidden lg:block'}>
          <AskPanel ask={ask} />
        </div>
      </div>
    </div>
  );
}
