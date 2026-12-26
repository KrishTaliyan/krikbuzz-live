import { strikeRate } from '../../utils/cricket.js';

// The two batters at the crease (striker first, marked *) and the bowler of the latest ball.
export default function CreasePanel({ latestBall }) {
  if (!latestBall) return null;
  const { batters, bowler } = latestBall.scoreAfter;

  return (
    <section aria-label="At the crease" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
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
    </section>
  );
}
