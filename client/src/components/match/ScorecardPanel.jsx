import { strikeRate } from '../../utils/cricket.js';

function economy(runs, legalBalls) {
  return legalBalls === 0 ? '0.00' : ((runs * 6) / legalBalls).toFixed(2);
}

// The full scorecard of the current game, as calculated by the server from the stored balls.
// The batter on strike (from the latest ball) is highlighted in the innings being played.
export default function ScorecardPanel({ scoreboard, latestBall }) {
  const striker = latestBall?.scoreAfter.batters.find((batter, index) => index === 0 && !batter.out)?.name;
  const live = (innings) => latestBall && latestBall.game === scoreboard.game && latestBall.innings === innings.number && !innings.completed;
  return (
    <div className="space-y-8">
      {scoreboard.innings.map((innings) => (
        <InningsCard key={innings.number} innings={innings} striker={live(innings) ? striker : null} />
      ))}
    </div>
  );
}

function InningsCard({ innings, striker }) {
  const yetToBat = innings.battingOrder.slice(innings.nextBatterIndex);

  return (
    <section aria-labelledby={`innings-${innings.number}-heading`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`innings-${innings.number}-heading`} className="font-display text-xl font-bold uppercase">
          {innings.battingTeam}
        </h3>
        <p className="font-display text-xl font-bold tabular-nums">
          {innings.runs}/{innings.wickets} <span className="text-base text-ink-300">({innings.overs} ov)</span>
        </p>
      </div>

      <div className="mt-3">
        <table className="w-full text-sm">
          <caption className="sr-only">{innings.battingTeam} batting</caption>
          <thead>
            <tr className="border-b border-ink-700 text-left text-xs uppercase tracking-wider text-ink-400">
              <th scope="col" className="py-2 font-medium">Batter</th>
              <th scope="col" className="py-2 text-right font-medium">R</th>
              <th scope="col" className="py-2 text-right font-medium">B</th>
              <th scope="col" className="py-2 text-right font-medium">4s</th>
              <th scope="col" className="py-2 text-right font-medium">6s</th>
              <th scope="col" className="py-2 text-right font-medium">SR</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {innings.batters.map((batter) => {
              const onStrike = batter.name === striker;
              return (
              <tr key={batter.name} className={`border-b border-ink-700/50 ${onStrike ? 'bg-neon-400/[0.06]' : ''}`}>
                <th scope="row" className={`py-2 pr-2 text-left font-semibold ${onStrike ? 'border-l-2 border-neon-400 pl-2' : ''}`}>
                  {batter.name}
                  {onStrike && (
                    <span className="ml-1 text-neon-400" aria-label="on strike">
                      *
                    </span>
                  )}
                  <span className="block text-xs font-normal text-ink-400">{batter.out ? batter.dismissal : 'not out'}</span>
                </th>
                <td className="py-2 text-right font-semibold">{batter.runs}</td>
                <td className="py-2 text-right text-ink-300">{batter.balls}</td>
                <td className="py-2 text-right text-ink-300">{batter.fours}</td>
                <td className="py-2 text-right text-ink-300">{batter.sixes}</td>
                <td className="py-2 text-right text-ink-300">{strikeRate(batter.runs, batter.balls)}</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-2 text-sm text-ink-300">
        Extras <span className="font-semibold text-white tabular-nums">{innings.extras.total}</span>{' '}
        <span className="text-ink-400 tabular-nums">
          (wd {innings.extras.wides}, nb {innings.extras.noBalls}, b {innings.extras.byes}, lb {innings.extras.legByes})
        </span>
      </p>
      {yetToBat.length > 0 && !innings.completed && (
        <p className="mt-1 text-sm text-ink-400">Yet to bat: {yetToBat.join(', ')}</p>
      )}
      {innings.fallOfWickets.length > 0 && (
        <p className="mt-1 text-sm text-ink-400">
          Fall of wickets:{' '}
          {innings.fallOfWickets.map((fall) => `${fall.runs}-${fall.wicket} (${fall.batter}, ${fall.overs})`).join(', ')}
        </p>
      )}

      <div className="mt-4">
        <table className="w-full text-sm">
          <caption className="sr-only">{innings.bowlingTeam} bowling</caption>
          <thead>
            <tr className="border-b border-ink-700 text-left text-xs uppercase tracking-wider text-ink-400">
              <th scope="col" className="py-2 font-medium">Bowler</th>
              <th scope="col" className="py-2 text-right font-medium">O</th>
              <th scope="col" className="py-2 text-right font-medium">R</th>
              <th scope="col" className="py-2 text-right font-medium">W</th>
              <th scope="col" className="py-2 text-right font-medium">Econ</th>
              <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">Extras</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {innings.bowlers.map((bowler) => (
              <tr key={bowler.name} className="border-b border-ink-700/50">
                <th scope="row" className="py-2 text-left font-semibold">{bowler.name}</th>
                <td className="py-2 text-right text-ink-300">{bowler.overs}</td>
                <td className="py-2 text-right text-ink-300">{bowler.runs}</td>
                <td className="py-2 text-right font-semibold">{bowler.wickets}</td>
                <td className="py-2 text-right text-ink-300">{economy(bowler.runs, bowler.legalBalls)}</td>
                <td className="hidden py-2 text-right text-ink-400 sm:table-cell">
                  {bowler.wides}wd {bowler.noBalls}nb
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
