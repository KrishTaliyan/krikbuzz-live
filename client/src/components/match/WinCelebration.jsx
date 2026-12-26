import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo } from 'react';
import { BADGE_ICONS } from '../rewards.jsx';
import { plural } from '../../utils/cricket.js';
import { bucketLabel } from '../../utils/predictions.js';

const CONFETTI_COLOURS = ['bg-neon-400', 'bg-neon-300', 'bg-amber-300', 'bg-white', 'bg-red-400', 'bg-sky-400'];
const SHOW_MS = 3800;

// Shown when one of the fan's predictions has just been scored with points, a badge is earned or
// a level is reached. Everything in it comes from the server's scored record.
export default function WinCelebration({ celebration, onDone }) {
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!celebration) return undefined;
    const timer = setTimeout(onDone, SHOW_MS);
    return () => clearTimeout(timer);
  }, [celebration, onDone]);

  return (
    <AnimatePresence>
      {celebration && (
        <motion.div
          key={celebration.key}
          role="status"
          initial={{ opacity: 0, y: -24, scale: reduceMotion ? 1 : 0.8 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16 }}
          transition={{ type: 'spring', stiffness: 380, damping: 22 }}
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
        >
          <div className="relative">
            {!reduceMotion && <Confetti seed={celebration.key} />}
            <Card celebration={celebration} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Card({ celebration }) {
  const { points, wins, newBadges, levelUp } = celebration;
  // The title comes from the best pick; every scored pick gets its own line below it.
  const best = [...wins].sort((a, b) => b.points - a.points)[0] ?? null;
  let title = levelUp ? 'Level up!' : 'Badge unlocked!';
  if (best) title = best.market === 'wicket' ? 'Called it!' : best.points >= 10 ? 'Bullseye!' : 'Close call!';

  return (
    <div className="relative min-w-72 rounded-3xl border border-neon-400/40 bg-ink-900/95 px-6 py-5 text-center shadow-2xl shadow-neon-400/20 backdrop-blur">
      {points > 0 && <p className="font-display text-6xl leading-none font-bold text-neon-400 tabular-nums">+{points}</p>}
      <p className="mt-1 font-display text-2xl font-bold uppercase">{title}</p>
      {wins.map((win) => (
        <p key={win.id} className="mt-1 flex items-baseline justify-center gap-2 text-sm text-ink-300">
          <span>{describeWin(win)}</span>
          {wins.length > 1 && <span className="font-semibold text-neon-400 tabular-nums">+{win.points}</span>}
        </p>
      ))}
      {levelUp && (
        <p className="mt-3 rounded-xl bg-neon-400/10 px-3 py-1.5 text-sm font-semibold text-neon-300">
          New level: {levelUp.name}
        </p>
      )}
      {newBadges.map((badge) => {
        const Icon = BADGE_ICONS[badge.id];
        return (
          <p key={badge.id} className="mt-2 flex items-center justify-center gap-2 text-sm font-semibold text-amber-300">
            {Icon && <Icon aria-hidden="true" className="size-4" />}
            Badge: {badge.name}
          </p>
        );
      })}
    </div>
  );
}

function describeWin(prediction) {
  const over = `Over ${prediction.over + 1}`;
  if (prediction.market === 'wicket') return `${over}: ${prediction.actualWickets > 0 ? 'a wicket fell' : 'no wicket'}. You called it.`;
  return `${over}: ${plural(prediction.actualRuns, 'run')}. You picked ${bucketLabel(prediction.bucket)}.`;
}

// A one-off burst of paper pieces from the card's centre. Decorative only.
function Confetti({ seed }) {
  const pieces = useMemo(() => {
    let state = seed % 2147483647 || 1;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 36 }, (_, index) => {
      const angle = random() * Math.PI * 2;
      const distance = 90 + random() * 150;
      return {
        id: index,
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance * 0.7 - 30,
        rotate: random() * 720 - 360,
        delay: random() * 0.15,
        colour: CONFETTI_COLOURS[index % CONFETTI_COLOURS.length],
        wide: random() > 0.5,
      };
    });
  }, [seed]);

  return (
    <div aria-hidden="true" className="absolute top-1/2 left-1/2">
      {pieces.map((piece) => (
        <motion.span
          key={piece.id}
          className={`absolute block rounded-[2px] ${piece.colour} ${piece.wide ? 'h-1.5 w-3' : 'h-3 w-1.5'}`}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 0.6 }}
          animate={{ x: piece.x, y: [0, piece.y, piece.y + 120], rotate: piece.rotate, opacity: [1, 1, 0], scale: 1 }}
          transition={{ duration: 1.8, delay: piece.delay, ease: 'easeOut', times: [0, 0.45, 1] }}
        />
      ))}
    </div>
  );
}
