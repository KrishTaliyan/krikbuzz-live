import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { plural } from '../../utils/cricket.js';

const VISIBLE_MS = 4000;

// "Back online, caught up on 7 balls": proof that reconnect replay worked, shown for a few seconds.
export default function CatchUpToast({ catchUp }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const [visibleId, setVisibleId] = useState(null);

  useEffect(() => {
    if (!catchUp) return undefined;
    setVisibleId(catchUp.id);
    const timer = setTimeout(() => setVisibleId(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [catchUp]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 lg:bottom-6 flex justify-center px-4">
      <AnimatePresence>
        {catchUp && visibleId === catchUp.id && (
          <motion.p
            key={catchUp.id}
            initial={{ opacity: 0, y: still ? 0 : 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: still ? 0 : 24 }}
            className="flex items-center gap-2 rounded-full border border-neon-400/40 bg-ink-850 px-4 py-2.5 text-sm font-semibold shadow-2xl shadow-black/60"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 text-neon-400" />
            Back online · caught up on {plural(catchUp.count, 'missed ball')}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
