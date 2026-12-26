import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { plural } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const EARLIER_OVERS_SHOWN = 3;

const overTotals = (balls) => ({
  runs: balls.reduce((sum, ball) => sum + ball.runs + ball.extras, 0),
  wickets: balls.filter((ball) => ball.wicket).length,
});

// The over being bowled as large chips, then the overs before it, one row each. An earlier over
// is listed only when every ball of it is on screen: a fan who just opened the page has only the
// last few balls, and a partly loaded over would show a wrong total.
export default function RecentOvers({ balls, latestBall }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  if (!latestBall) return null;
  const inInnings = balls.filter((ball) => ball.game === latestBall.game && ball.innings === latestBall.innings);
  const byOver = new Map();
  for (const ball of inInnings) byOver.set(ball.over, [...(byOver.get(ball.over) ?? []), ball]);

  const current = byOver.get(latestBall.over) ?? [];
  const earliestLoaded = Math.min(...byOver.keys());
  const earlier = [...byOver.entries()]
    .filter(([over, overBalls]) => over < latestBall.over && isFullyLoaded(over, overBalls, earliestLoaded))
    .sort(([a], [b]) => b - a)
    .slice(0, EARLIER_OVERS_SHOWN);

  return (
    <section aria-labelledby="this-over-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="this-over-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
          Over {latestBall.over + 1} · {latestBall.bowler}
        </h2>
        <p className="shrink-0 text-xs text-ink-400 tabular-nums">{plural(overTotals(current).runs, 'run')}</p>
      </div>
      <ol aria-label={`Over ${latestBall.over + 1}, ball by ball`} className="mt-3 flex flex-wrap gap-2">
        <AnimatePresence initial={false}>
          {current.map((ball) => (
            <motion.li
              key={ball.seq}
              initial={{ scale: still ? 1 : 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            >
              <BallChip ball={ball} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>

      {earlier.length > 0 && (
        <ol aria-label="Earlier overs" className="mt-4 divide-y divide-ink-700/70 border-t border-ink-700">
          {earlier.map(([over, overBalls]) => {
            const totals = overTotals(overBalls);
            return (
              <li key={over} className="flex items-center gap-3 py-2.5">
                <span className="w-10 shrink-0 text-xs font-semibold text-ink-400 tabular-nums">Ov {over + 1}</span>
                <ol aria-label={`Over ${over + 1}`} className="flex min-w-0 flex-1 flex-wrap gap-1">
                  {overBalls.map((ball) => (
                    <li key={ball.seq}>
                      <BallChip ball={ball} size="sm" />
                    </li>
                  ))}
                </ol>
                <span className="shrink-0 text-right text-xs text-ink-300 tabular-nums">
                  {plural(totals.runs, 'run')}
                  {totals.wickets > 0 && <span className="block text-red-400">{plural(totals.wickets, 'wkt')}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-3 text-[11px] text-ink-400">
        <span className="font-semibold text-ink-300">wd</span> wide · <span className="font-semibold text-ink-300">nb</span> no-ball ·{' '}
        <span className="font-semibold text-ink-300">b</span> bye · <span className="font-semibold text-ink-300">lb</span> leg bye
      </p>
    </section>
  );
}

// Every over after the earliest loaded one is complete (the balls arrive in order with no gaps).
// The earliest loaded over is complete only if it is the innings' first over and its balls add up
// to the score at its end.
function isFullyLoaded(over, overBalls, earliestLoaded) {
  if (over > earliestLoaded) return true;
  return over === 0 && overTotals(overBalls).runs === overBalls.at(-1).scoreAfter.runs;
}
