import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ballKind } from '../../utils/cricket.js';

const MOMENTS = {
  four: { text: 'FOUR!', className: 'text-neon-400' },
  six: { text: 'SIX!', className: 'bg-linear-to-r from-neon-300 to-neon-500 bg-clip-text text-transparent' },
  wicket: { text: 'WICKET!', className: 'text-red-500' },
};

// A short celebration over the score for boundaries and wickets that happen live.
// Purely visual (aria-hidden): screen readers get the same moment from the page's live region.
export default function MomentBurst({ ball }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const moment = ball ? MOMENTS[ballKind(ball)] : null;

  return (
    <AnimatePresence>
      {moment && (
        <motion.div
          key={ball.seq}
          aria-hidden="true"
          initial={{ opacity: 0, scale: still ? 1 : 0.6 }}
          animate={{ opacity: [0, 1, 1, 0], scale: still ? 1 : [0.6, 1.08, 1, 1.15] }}
          transition={{ duration: 1.6, times: [0, 0.2, 0.75, 1] }}
          className="pointer-events-none absolute inset-0 grid place-items-center bg-ink-950/40 backdrop-blur-[2px]"
        >
          <span className={`font-display text-7xl font-bold italic tracking-tight sm:text-8xl ${moment.className}`}>
            {moment.text}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
