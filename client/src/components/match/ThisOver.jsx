import { AnimatePresence, motion } from 'framer-motion';
import { plural } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const overTotals = (balls) => ({
  runs: balls.reduce((sum, ball) => sum + ball.runs + ball.extras, 0),
  wickets: balls.filter((ball) => ball.wicket).length,
});

// Every delivery of the over in progress (or the over that just ended), as coloured chips. Where
// the card has room (next to the batters), the over before it too.
export default function ThisOver({ balls, latestBall }) {
  if (!latestBall) return null;
  const inInnings = balls.filter((ball) => ball.game === latestBall.game && ball.innings === latestBall.innings);
  const overBalls = inInnings.filter((ball) => ball.over === latestBall.over);
  const { runs } = overTotals(overBalls);

  // The previous over is shown only when all of it is on the screen: a fan who just opened the
  // page has only the last few balls, and a partly loaded over would show a wrong total.
  const previousOver = latestBall.over - 1;
  const previousBalls = inInnings.filter((ball) => ball.over === previousOver);
  const previousComplete =
    previousBalls.length > 0 && (previousOver === 0 || inInnings.some((ball) => ball.over < previousOver));
  const previous = previousComplete ? overTotals(previousBalls) : null;

  return (
    <section aria-labelledby="this-over-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="this-over-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
          Over {latestBall.over + 1} · {latestBall.bowler}
        </h2>
        <p className="shrink-0 text-xs text-ink-400 tabular-nums">{plural(runs, 'run')}</p>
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

      {previous && (
        <div className="mt-4 hidden border-t border-ink-700 pt-4 sm:block">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-400">
              Over {previousOver + 1} · {previousBalls[0].bowler}
            </h3>
            <p className="shrink-0 text-xs text-ink-400 tabular-nums">
              {plural(previous.runs, 'run')}
              {previous.wickets > 0 && ` · ${plural(previous.wickets, 'wicket')}`}
            </p>
          </div>
          <ol aria-label={`Over ${previousOver + 1}`} className="mt-3 flex flex-wrap gap-1.5">
            {previousBalls.map((ball) => (
              <li key={ball.seq}>
                <BallChip ball={ball} size="sm" />
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
