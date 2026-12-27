import { ballChipLabel, ballKind, describeBall, overBall } from '../../utils/cricket.js';

const KIND_CLASSES = {
  wicket: 'bg-red-500 text-white shadow-[0_0_14px_-3px] shadow-red-500/70',
  six: 'bg-neon-400 text-on-neon shadow-[0_0_14px_-3px] shadow-neon-400/80',
  four: 'bg-neon-400/20 text-neon-300 ring-1 ring-neon-400/60',
  extra: 'bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/40',
  dot: 'bg-ink-800 text-ink-400',
  run: 'bg-ink-700 text-white',
};

export default function BallChip({ ball, size = 'md' }) {
  const sizeClass = size === 'sm' ? 'size-7 text-xs' : 'size-9 text-sm';
  return (
    <span
      title={`${overBall(ball)}: ${describeBall(ball)}`}
      aria-label={`${overBall(ball)}: ${describeBall(ball)}`}
      className={`inline-grid shrink-0 place-items-center rounded-full font-bold tabular-nums ${sizeClass} ${KIND_CLASSES[ballKind(ball)]}`}
    >
      {ballChipLabel(ball)}
    </span>
  );
}
