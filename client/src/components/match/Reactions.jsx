import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import { apiRequest } from '../../services/api.js';

const REACTIONS = [
  { id: 'fire', emoji: '🔥', label: 'Fire' },
  { id: 'clap', emoji: '👏', label: 'Applause' },
  { id: 'wow', emoji: '😮', label: 'Wow' },
  { id: 'sad', emoji: '😢', label: 'Gutted' },
];
const EMOJI = Object.fromEntries(REACTIONS.map((reaction) => [reaction.id, reaction.emoji]));
const MAX_FLOATING_PER_SECOND = 14; // a busy second shows a handful, not thousands

// Live reactions: tap one and it floats up for every fan watching. The server adds up each second's
// taps and sends them once (`burst`: { counts, id } from useLiveMatch), so this shows that second's
// emoji rising from the bar. Your own tap shows straight away.
export default function Reactions({ matchId, burst }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const still = useReducedMotion();
  const [floating, setFloating] = useState([]);
  const [notice, setNotice] = useState('');
  const nextId = useRef(0);

  const launch = (reactionIds) => {
    const items = reactionIds.map((reaction) => ({
      key: (nextId.current += 1),
      emoji: EMOJI[reaction],
      left: 8 + Math.random() * 84, // % across the bar
      drift: (Math.random() - 0.5) * 40,
      delay: Math.random() * 0.6,
    }));
    setFloating((current) => [...current, ...items].slice(-40));
  };

  useEffect(() => {
    if (!burst) return;
    const ids = Object.entries(burst.counts).flatMap(([reaction, count]) => (EMOJI[reaction] ? Array(count).fill(reaction) : []));
    launch(ids.sort(() => Math.random() - 0.5).slice(0, MAX_FLOATING_PER_SECOND));
  }, [burst]);

  const react = async (reaction) => {
    if (!token) {
      navigate('/login');
      return;
    }
    launch([reaction]);
    try {
      await apiRequest(`/api/matches/${matchId}/reactions`, { method: 'POST', token, body: { reaction } });
      setNotice('');
    } catch (error) {
      setNotice(error.status === 429 ? 'Easy there! Try again in a moment.' : 'That reaction did not go through.');
    }
  };

  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-full h-40 overflow-hidden">
        <AnimatePresence>
          {floating.map((item) => (
            <motion.span
              key={item.key}
              className="absolute bottom-0 text-2xl"
              style={{ left: `${item.left}%` }}
              initial={{ opacity: 0, y: 0, x: 0, scale: still ? 1 : 0.6 }}
              animate={{ opacity: [0, 1, 1, 0], y: still ? 0 : -150, x: still ? 0 : item.drift, scale: 1 }}
              transition={{ duration: 2.2, delay: item.delay, ease: 'easeOut' }}
              onAnimationComplete={() => setFloating((current) => current.filter((entry) => entry.key !== item.key))}
            >
              {item.emoji}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
      <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">React live</p>
        <div className="flex gap-1.5" role="group" aria-label="React live">
          {REACTIONS.map((reaction) => (
            <motion.button
              key={reaction.id}
              type="button"
              whileTap={still ? undefined : { scale: 0.85 }}
              onClick={() => react(reaction.id)}
              aria-label={token ? reaction.label : `${reaction.label} (log in to react)`}
              className="grid size-9 place-items-center rounded-full border border-ink-700 bg-ink-900/70 text-lg transition-colors hover:border-neon-400/60"
            >
              {reaction.emoji}
            </motion.button>
          ))}
        </div>
      </div>
      <p role="status" className="absolute right-0 top-full mt-1 whitespace-nowrap text-right text-xs text-amber-300 empty:hidden">
        {notice}
      </p>
    </div>
  );
}
