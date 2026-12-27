import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ScrollText } from 'lucide-react';
import { teamStyle } from '../../utils/teams.js';

const INNINGS = { 1: '1st innings', 2: '2nd innings' };

// The latest finished innings: a headline and three highlights. The server writes one from its own
// figures the moment the innings ends, and the AI's checked version (tagged "AI") replaces it.
export default function InningsSummary({ summary, currentGame }) {
  const still = useReducedMotion();
  if (!summary) return null;
  const { color, code } = teamStyle(summary.battingTeam);

  return (
    <section aria-labelledby="summary-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-400">
        <ScrollText aria-hidden="true" className="size-4 text-neon-400" />
        <h2 id="summary-heading">Innings summary</h2>
        <span className="ml-auto flex items-center gap-1.5 text-right normal-case tracking-normal">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          {code} {INNINGS[summary.innings]}
          {summary.game !== currentGame && ', last game'}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${summary.game}-${summary.innings}-${summary.source}`}
          initial={{ opacity: 0, y: still ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <p className="mt-2 font-display text-2xl leading-tight font-bold">{summary.headline}</p>
          <p className="mt-0.5 text-sm text-ink-300 tabular-nums">
            {summary.battingTeam} {summary.score}
            {summary.source === 'ai' && (
              <span
                title="Written by AI; every number and name comes from the match data"
                className="ml-2 rounded bg-ink-700 px-1 py-px align-[1px] text-[10px] font-bold tracking-wider text-neon-300"
              >
                AI
              </span>
            )}
          </p>
          <ol className="mt-3 space-y-2">
            {summary.highlights.map((highlight, index) => (
              <li key={highlight.text} className="flex gap-3 text-sm leading-snug">
                <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-neon-400/15 text-xs font-bold text-neon-400">
                  {index + 1}
                </span>
                <span className="min-w-0">{highlight.text}</span>
              </li>
            ))}
          </ol>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
