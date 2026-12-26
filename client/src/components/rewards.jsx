import { Crosshair, Flag, Flame, Lock, Medal, Shield, Target, Trophy, Zap } from 'lucide-react';

// Shared pieces for levels and badges. The record itself (points, streak, level, which badges are
// earned) always comes from the server, worked out from the stored, scored predictions.

export const BADGE_ICONS = {
  'off-the-mark': Flag,
  bullseye: Target,
  'hat-trick': Flame,
  'maiden-reader': Shield,
  'carnage-call': Zap,
  'wicket-whisperer': Crosshair,
  century: Trophy,
  sharpshooter: Medal,
};

// How far the fan is from the next level, 0 to 1.
export function levelProgress(record) {
  const { level, points } = record;
  if (!level.next) return 1;
  return Math.min(1, Math.max(0, (points - level.at) / (level.next.at - level.at)));
}

export function LevelBar({ record, className = '' }) {
  const progress = levelProgress(record);
  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-label={`Progress to ${record.level.next?.name ?? 'the top level'}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-ink-700"
      >
        <div className="h-full rounded-full bg-linear-to-r from-neon-500 to-neon-300 transition-[width] duration-700" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-ink-400 tabular-nums">
        {record.level.next ? `${record.level.next.pointsToGo} pts to ${record.level.next.name}` : 'Top level reached'}
      </p>
    </div>
  );
}

export function StreakFlame({ streak }) {
  const hot = streak >= 2;
  return (
    <span
      title="Scoring picks in a row"
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${hot ? 'bg-amber-400/15 text-amber-300' : 'bg-ink-800 text-ink-400'}`}
    >
      <Flame aria-hidden="true" className={`size-3.5 ${hot ? 'fill-amber-300/40' : ''}`} />
      <span className="sr-only">Streak:</span> {streak}
    </span>
  );
}

export function BadgeGrid({ badges }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {badges.map((badge) => {
        const Icon = badge.earned ? (BADGE_ICONS[badge.id] ?? Medal) : Lock;
        return (
          <li
            key={badge.id}
            className={`flex items-start gap-2.5 rounded-2xl border p-3 ${badge.earned ? 'border-neon-400/30 bg-neon-400/5' : 'border-ink-700 bg-ink-900 opacity-60'}`}
          >
            <span
              aria-hidden="true"
              className={`grid size-8 shrink-0 place-items-center rounded-xl ${badge.earned ? 'bg-neon-400 text-ink-950' : 'bg-ink-800 text-ink-400'}`}
            >
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-white">
                {badge.name}
                <span className="sr-only">{badge.earned ? ' (earned)' : ' (not earned yet)'}</span>
              </span>
              <span className="block text-xs leading-snug text-ink-400">{badge.description}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
