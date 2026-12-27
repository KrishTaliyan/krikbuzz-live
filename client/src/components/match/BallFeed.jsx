import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ballKind, describeBall, overBall } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const FEED_LENGTH = 36;

// Ball-by-ball commentary feed, newest first, with an "end of over" line after each over.
// Each ball has a factual line and a commentary line under it. Every ball arrives with a line the
// server wrote from its data; the AI line replaces it a few seconds later, pushed live as a separate
// message (`commentary` maps ball seq → { text, source }) or stored on the ball for a replay. AI
// lines carry an "AI" tag; the server's own lines do not.
export default function BallFeed({ balls, commentary = {} }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const recent = balls.slice(-FEED_LENGTH).reverse();

  if (recent.length === 0) {
    return <p className="py-10 text-center text-ink-400">The first ball is about to be bowled.</p>;
  }

  return (
    <ol className="divide-y divide-ink-700/60">
      <AnimatePresence initial={false}>
        {recent.map((ball) => {
          const kind = ballKind(ball);
          const endOfOver = !['wide', 'noball'].includes(ball.extraType) && ball.ball === 6;
          const line = pickCommentary(ball, commentary[ball.seq]);
          return (
            <motion.li
              key={ball.seq}
              data-seq={ball.seq}
              layout
              initial={{ opacity: 0, y: still ? 0 : -12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >
              {endOfOver && (
                <p className="flex items-center justify-between bg-ink-800/60 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-ink-300">
                  <span>End of over {ball.over + 1}</span>
                  <span className="tabular-nums">
                    {ball.battingTeam} {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
                  </span>
                </p>
              )}
              <div className="flex gap-3 px-1 py-3">
                <div className="flex w-12 shrink-0 flex-col items-center gap-1">
                  <BallChip ball={ball} size="sm" />
                  <span className="text-xs text-ink-400 tabular-nums">{overBall(ball)}</span>
                </div>
                <div className="min-w-0 pt-0.5">
                  <p className={`text-sm ${kind === 'wicket' ? 'font-semibold text-red-400' : kind === 'six' || kind === 'four' ? 'font-semibold text-neon-300' : 'text-white'}`}>
                    {describeBall(ball)}
                  </p>
                  {line && (
                    // Keyed by source: when the AI line replaces the server's line, it fades in.
                    <motion.p
                      key={line.source}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.4 }}
                      className={`mt-1.5 border-l-2 pl-2.5 text-sm leading-relaxed ${line.source === 'ai' ? 'border-neon-400/35 text-ink-300' : 'border-ink-700 text-ink-400'}`}
                    >
                      {line.source === 'ai' && (
                        <span
                          title="Written by AI from this ball's data"
                          className="mr-1.5 rounded bg-ink-700 px-1 py-px align-[1px] text-[10px] font-bold tracking-wider text-neon-300"
                        >
                          AI
                        </span>
                      )}
                      {line.text}
                    </motion.p>
                  )}
                  {ball.freeHit && <p className="mt-1 text-xs font-semibold uppercase text-amber-300">Free hit</p>}
                </div>
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}

// The line to show for a ball: the one stored on it (from the API or a replay) or the one pushed
// live. An AI line wins over a template line, whichever arrived first.
function pickCommentary(ball, live) {
  const stored = ball.commentary ? { text: ball.commentary, source: ball.commentarySource ?? 'ai' } : null;
  return [live, stored].find((line) => line?.source === 'ai') ?? live ?? stored;
}
