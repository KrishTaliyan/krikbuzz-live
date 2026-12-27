import { motion } from 'framer-motion';
import { Info } from 'lucide-react';
import { teamStyle } from '../../utils/teams.js';
import { battingWinChance, winPercentages } from '../../utils/winPredictor.js';

// Who is on top: a bar split by each side's chance of winning, recalculated on every ball from
// runs, wickets and balls left (see utils/winPredictor.js).
export default function WinPredictor({ score, innings, battingTeam, bowlingTeam, oversPerInnings }) {
  const { batting, bowling } = winPercentages(battingWinChance(score, innings, oversPerInnings));
  const sides = [
    { team: battingTeam, percent: batting },
    { team: bowlingTeam, percent: bowling },
  ];

  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-400">
        Win predictor
        <span title="Worked out on every ball from runs, wickets and balls left (not AI)" className="text-ink-400">
          <Info aria-hidden="true" className="size-3.5" />
          <span className="sr-only">, worked out on every ball from runs, wickets and balls left</span>
        </span>
      </p>
      <div className="mt-2 flex items-center justify-between gap-3 text-sm font-semibold tabular-nums">
        {sides.map(({ team, percent }, index) => (
          <p key={team} className={`flex items-center gap-1.5 ${index === 1 ? 'flex-row-reverse text-right' : ''}`}>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: teamStyle(team).color }} />
            <span className="truncate">{teamStyle(team).code}</span>
            <span className="font-display text-lg">{percent}%</span>
            <span className="sr-only">{`chance for ${team}`}</span>
          </p>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-ink-800">
        <motion.div
          className="h-full"
          style={{ backgroundColor: teamStyle(battingTeam).color }}
          initial={false}
          animate={{ width: `${batting}%` }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
        <div className="h-full flex-1" style={{ backgroundColor: teamStyle(bowlingTeam).color, opacity: 0.85 }} />
      </div>
    </div>
  );
}
