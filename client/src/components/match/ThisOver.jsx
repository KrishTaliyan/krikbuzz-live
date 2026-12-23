import { AnimatePresence, motion } from 'framer-motion';
import BallChip from './BallChip.jsx';

// Every delivery of the over in progress (or the over that just ended), as coloured chips.
export default function ThisOver({ balls, latestBall }) {
  if (!latestBall) return null;
  const overBalls = balls.filter(
    (ball) => ball.game === latestBall.game && ball.innings === latestBall.innings && ball.over === latestBall.over,
  );
  const runs = overBalls.reduce((sum, ball) => sum + ball.runs + ball.extras, 0);

  return (
    <section aria-labelledby="this-over-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-baseline justify-between">
        <h2 id="this-over-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
          Over {latestBall.over + 1} · {latestBall.bowler}
        </h2>
        <p className="text-xs text-ink-400 tabular-nums">{runs} runs</p>
      </div>
      <ol className="mt-3 flex flex-wrap gap-2">
        <AnimatePresence initial={false}>
          {overBalls.map((ball) => (
            <motion.li
              key={ball.seq}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            >
              <BallChip ball={ball} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}
