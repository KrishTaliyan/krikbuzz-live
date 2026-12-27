import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { History, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { describeBall, overBall, plural } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const MAX_LISTED = 6; // the latest few in words; every missed ball as a chip

// "While you were away": after a reconnect (signal lost, or the app was in the background), the
// balls the fan missed, replayed from the server, with how the score moved. Stays until dismissed
// or the next catch-up. `catchUp` is { count, lastSeq, id } from useLiveMatch.
export default function MissedBalls({ catchUp, balls }) {
  const still = useReducedMotion();
  const [dismissedId, setDismissedId] = useState(null);
  const [missed, setMissed] = useState([]);

  // Taken once per catch-up (keyed by its id), so balls that arrive afterwards do not change the list.
  useEffect(() => {
    if (!catchUp) return;
    setMissed(balls.filter((ball) => ball.seq <= catchUp.lastSeq).slice(-catchUp.count));
  }, [catchUp?.id]);

  const show = catchUp && dismissedId !== catchUp.id && missed.length > 0;
  const first = missed[0];
  const last = missed.at(-1);
  const before = show ? balls.find((ball) => ball.seq === first.seq - 1 && ball.innings === first.innings && ball.game === first.game) : null;
  const wickets = missed.filter((ball) => ball.wicket).length;
  const runs = missed.reduce((total, ball) => total + ball.runs + ball.extras, 0);

  return (
    <AnimatePresence>
      {show && (
        <motion.section
          key={catchUp.id}
          aria-labelledby="missed-heading"
          initial={{ opacity: 0, y: still ? 0 : -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="rounded-3xl border border-neon-400/40 bg-neon-400/[0.06] p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-neon-400/15 text-neon-400">
              <History className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="missed-heading" className="font-semibold">
                While you were away: {plural(missed.length, 'ball')}
              </h2>
              <p className="text-sm text-ink-300">
                {plural(runs, 'run')}
                {wickets > 0 && <span className="font-semibold text-red-400">, {plural(wickets, 'wicket')}</span>}
                {' · '}
                {last.battingTeam} {before ? `${before.scoreAfter.runs}/${before.scoreAfter.wickets} → ` : 'now '}
                <span className="font-semibold text-white">
                  {last.scoreAfter.runs}/{last.scoreAfter.wickets}
                </span>{' '}
                ({last.scoreAfter.overs} ov)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedId(catchUp.id)}
              aria-label="Dismiss the balls you missed"
              className="grid size-8 shrink-0 place-items-center rounded-full text-ink-400 transition-colors hover:bg-ink-800 hover:text-white"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <ol aria-label="Missed balls in order" className="mt-3 flex flex-wrap gap-1.5">
            {missed.map((ball) => (
              <li key={ball.seq}>
                <BallChip ball={ball} size="sm" />
              </li>
            ))}
          </ol>

          <ol aria-label="The latest missed balls" className="mt-3 space-y-1.5 border-t border-ink-700/70 pt-3">
            {missed.slice(-MAX_LISTED).reverse().map((ball) => (
              <li key={ball.seq} className="flex gap-2.5 text-sm">
                <span className="w-9 shrink-0 text-xs text-ink-400 tabular-nums leading-5">{overBall(ball)}</span>
                <span className={ball.wicket ? 'font-semibold text-red-400' : ball.runs >= 4 ? 'font-semibold text-neon-300' : 'text-ink-300'}>
                  {describeBall(ball)}
                </span>
              </li>
            ))}
            {missed.length > MAX_LISTED && (
              <li className="text-xs text-ink-400">and {plural(missed.length - MAX_LISTED, 'earlier ball')} in the feed below</li>
            )}
          </ol>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
