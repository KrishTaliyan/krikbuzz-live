import { AnimatePresence, motion } from 'framer-motion';
import { ballKind, describeBall, overBall } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const FEED_LENGTH = 36;

// Ball-by-ball commentary feed, newest first, with an "end of over" line after each over.
// Each ball has a factual line; the AI's line appears under it when it arrives (stored on the ball,
// or pushed live as a separate message: `commentary` maps ball seq → line).
export default function BallFeed({ balls, commentary = {} }) {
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
          const aiLine = ball.commentary ?? commentary[ball.seq];
          return (
            <motion.li
              key={ball.seq}
              data-seq={ball.seq}
              layout
              initial={{ opacity: 0, y: -12 }}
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
                  {aiLine && (
                    <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} className="mt-1 text-sm text-ink-300">
                      <span
                        title="Written by AI from this ball's data"
                        className="mr-1.5 rounded bg-ink-700 px-1 py-px align-[1px] text-[10px] font-bold tracking-wider text-neon-300"
                      >
                        AI
                      </span>
                      {aiLine}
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
