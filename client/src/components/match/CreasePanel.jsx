import { motion } from 'framer-motion';
import { describeBall, overBall, strikeRate } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

// The two batters at the crease (striker first, marked *), the bowler of the latest ball, and that
// ball with its commentary line (`line`: the AI line once it has arrived, the server's line before).
export default function CreasePanel({ latestBall, line }) {
  if (!latestBall) return null;
  const { batters, bowler } = latestBall.scoreAfter;

  return (
    <section aria-label="At the crease" className="flex flex-col rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <table className="w-full text-sm">
        <caption className="sr-only">Batters at the crease</caption>
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-ink-400">
            <th scope="col" className="pb-2 font-medium">Batter</th>
            <th scope="col" className="pb-2 text-right font-medium">R</th>
            <th scope="col" className="pb-2 text-right font-medium">B</th>
            <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">4s</th>
            <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">6s</th>
            <th scope="col" className="pb-2 text-right font-medium">SR</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {batters.map((batter, index) => {
            const onStrike = index === 0 && !batter.out;
            return (
              <tr key={batter.name} className={batter.out ? 'text-ink-400 line-through' : onStrike ? 'bg-neon-400/[0.06]' : ''}>
                <th scope="row" className="py-1.5 text-left font-semibold">
                  {batter.name}
                  {onStrike && (
                    <span className="ml-1 text-neon-400" aria-label="on strike">
                      *
                    </span>
                  )}
                </th>
                <td className="py-1.5 text-right font-display text-lg font-bold">{batter.runs}</td>
                <td className="py-1.5 text-right text-ink-300">{batter.balls}</td>
                <td className="hidden py-1.5 text-right text-ink-300 sm:table-cell">{batter.fours}</td>
                <td className="hidden py-1.5 text-right text-ink-300 sm:table-cell">{batter.sixes}</td>
                <td className="py-1.5 text-right text-ink-300">{strikeRate(batter.runs, batter.balls)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {bowler && (
        <table className="mt-3 w-full border-t border-ink-700 pt-3 text-sm">
          <caption className="sr-only">Current bowler</caption>
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-ink-400">
              <th scope="col" className="pb-2 pt-3 font-medium">Bowler</th>
              <th scope="col" className="pb-2 pt-3 text-right font-medium">O</th>
              <th scope="col" className="pb-2 pt-3 text-right font-medium">R</th>
              <th scope="col" className="pb-2 pt-3 text-right font-medium">W</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            <tr>
              <th scope="row" className="py-1.5 text-left font-semibold">{bowler.name}</th>
              <td className="py-1.5 text-right text-ink-300">{bowler.overs}</td>
              <td className="py-1.5 text-right text-ink-300">{bowler.runs}</td>
              <td className="py-1.5 text-right font-display text-lg font-bold">{bowler.wickets}</td>
            </tr>
          </tbody>
        </table>
      )}

      <div className="mt-auto pt-4">
        <p className="border-t border-ink-700 pt-3 text-xs font-medium uppercase tracking-wider text-ink-400">Latest ball · {overBall(latestBall)}</p>
        <div className="mt-2 flex gap-3">
          <BallChip ball={latestBall} size="sm" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{describeBall(latestBall)}</p>
            {line && (
              <motion.p
                key={`${latestBall.seq}-${line.source}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4 }}
                className="mt-1 text-sm leading-snug text-ink-300"
              >
                {line.source === 'ai' && (
                  <span className="mr-1.5 rounded bg-ink-700 px-1 py-px align-[1px] text-[10px] font-bold tracking-wider text-neon-300">AI</span>
                )}
                {line.text}
              </motion.p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
