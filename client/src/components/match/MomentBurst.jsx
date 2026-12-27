import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ballKind } from '../../utils/cricket.js';

const MOMENTS = {
  four: {
    text: 'FOUR!',
    pill: 'bg-ink-850 text-neon-400 ring-2 ring-neon-400/80 shadow-lg shadow-neon-400/25',
    wash: 'via-neon-400/15',
  },
  six: {
    text: 'SIX!',
    pill: 'bg-neon-400 text-on-neon ring-2 ring-neon-300 shadow-xl shadow-neon-400/40',
    wash: 'via-neon-400/25',
  },
  wicket: {
    text: 'WICKET!',
    pill: 'bg-red-500 text-white ring-2 ring-red-400 shadow-xl shadow-red-500/40',
    wash: 'via-red-500/20',
  },
};

// A short celebration on the score panel for boundaries and wickets that happen live: a soft
// sweep of colour across the panel and a pill that pops in over the top row, so the score itself
// stays readable the whole time. Purely visual (aria-hidden): screen readers get the same moment
// from the page's live region.
export default function MomentBurst({ ball }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const moment = ball ? MOMENTS[ballKind(ball)] : null;

  return (
    <AnimatePresence>
      {moment && (
        <motion.div
          key={ball.seq}
          aria-hidden="true"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"
        >
          {!still && (
            <motion.div
              className={`absolute inset-y-0 left-0 w-1/2 bg-linear-to-r from-transparent ${moment.wash} to-transparent`}
              initial={{ x: '-100%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            />
          )}
          <div className="absolute inset-x-0 top-3 flex justify-center sm:top-4">
            <motion.span
              className={`rounded-2xl px-5 py-1 font-display text-3xl font-bold italic tracking-tight sm:text-4xl ${moment.pill}`}
              initial={{ opacity: 0, y: still ? 0 : -14, scale: still ? 1 : 0.85 }}
              animate={{ opacity: [0, 1, 1, 0], y: 0, scale: still ? 1 : [0.85, 1.06, 1, 1] }}
              transition={{ duration: 1.8, times: [0, 0.18, 0.8, 1], ease: 'easeOut' }}
            >
              {moment.text}
            </motion.span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
