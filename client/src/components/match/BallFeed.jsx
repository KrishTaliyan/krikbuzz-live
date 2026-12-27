import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { pickCommentary } from '../../utils/commentary.js';
import { ballKind, describeBall, overBall, plural } from '../../utils/cricket.js';
import BallChip from './BallChip.jsx';

const FEED_LENGTH = 72; // about the last 12 overs
const OPEN_OVERS = 2; // the over in progress and the one before stay open; older overs fold away

// Ball-by-ball commentary feed, newest first, grouped by over. The newest two overs are open; each
// older over folds into one line (its balls, runs and the score after it) with a button that shows
// its commentary.
// Each ball has a factual line and a commentary line under it. Every ball arrives with a line the
// server wrote from its data; the AI line replaces it a few seconds later, pushed live as a separate
// message (`commentary` maps ball seq → { text, source }) or stored on the ball for a replay. AI
// lines carry an "AI" tag; the server's own lines do not.
export default function BallFeed({ balls, commentary = {} }) {
  const [toggled, setToggled] = useState({}); // over key → opened or closed by the fan
  const overs = groupByOver(balls.slice(-FEED_LENGTH));

  if (overs.length === 0) {
    return <p className="py-10 text-center text-ink-400">The first ball is about to be bowled.</p>;
  }

  return (
    <ol aria-label="Overs, newest first" className="space-y-3">
      {overs.map((over, index) => {
        const open = toggled[over.key] ?? index < OPEN_OVERS;
        const newInnings = index > 0 && overs[index - 1].innings !== over.innings;
        const last = over.balls.at(-1);
        return (
          <li key={over.key}>
            {newInnings && (
              <p className="mb-3 mt-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-ink-400">
                <span className="h-px flex-1 bg-ink-700" />
                {last.battingTeam} innings · {last.scoreAfter.runs}/{last.scoreAfter.wickets}
                <span className="h-px flex-1 bg-ink-700" />
              </p>
            )}
            <OverGroup
              over={over}
              open={open}
              foldable={index >= OPEN_OVERS || toggled[over.key] !== undefined}
              onToggle={() => setToggled((current) => ({ ...current, [over.key]: !open }))}
              commentary={commentary}
            />
          </li>
        );
      })}
    </ol>
  );
}

function OverGroup({ over, open, foldable, onToggle, commentary }) {
  const last = over.balls.at(-1);
  const panelId = `over-${over.key}`;
  const summary = (
    <>
      <span className="font-semibold uppercase tracking-wider text-ink-300">
        {over.complete ? `Over ${over.number}` : `Over ${over.number} · in progress`}
      </span>
      <span className="ml-auto shrink-0 text-ink-300 tabular-nums">
        {plural(over.runs, 'run')}
        {over.wickets > 0 && <span className="text-red-400"> · {plural(over.wickets, 'wkt')}</span>}
        {over.complete && (
          <span className="hidden sm:inline">
            {' '}
            · {last.battingTeam} {last.scoreAfter.runs}/{last.scoreAfter.wickets}
          </span>
        )}
      </span>
    </>
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-ink-700/70 bg-ink-850/60">
      {foldable ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 bg-ink-800/60 px-3 py-2 text-left text-xs transition-colors hover:bg-ink-800"
        >
          {summary}
          <span className="flex w-full items-center gap-2">
            <span aria-hidden="true" className="flex flex-wrap gap-1">
              {over.balls.map((ball) => (
                <BallChip key={ball.seq} ball={ball} size="sm" />
              ))}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1 font-semibold text-neon-300">
              {open ? 'Hide commentary' : 'Over commentary'}
              <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            </span>
          </span>
        </button>
      ) : (
        <div className="flex items-center gap-3 bg-ink-800/60 px-3 py-2 text-xs">{summary}</div>
      )}
      {open && (
        <ol id={panelId} className="divide-y divide-ink-700/60 px-2">
          <AnimatePresence initial={false}>
            {[...over.balls].reverse().map((ball) => (
              <BallRow key={ball.seq} ball={ball} line={pickCommentary(ball, commentary[ball.seq])} />
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}

function BallRow({ ball, line }) {
  const still = useReducedMotion(); // reduced motion: fade only, never move or scale
  const kind = ballKind(ball);
  return (
    <motion.li
      data-seq={ball.seq}
      layout={!still}
      initial={{ opacity: 0, y: still ? 0 : -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="flex gap-3 rounded-xl px-1.5 py-3 transition-colors hover:bg-ink-800/30"
    >
      <div className="flex w-12 shrink-0 flex-col items-center gap-1">
        <BallChip ball={ball} size="sm" />
        <span className="text-xs text-ink-400 tabular-nums">{overBall(ball)}</span>
      </div>
      <div className="min-w-0 pt-0.5">
        <p className={`text-sm ${kind === 'wicket' ? 'font-semibold text-red-400' : kind === 'six' || kind === 'four' ? 'font-semibold text-neon-300' : 'text-white'}`}>
          {describeBall(ball)}
        </p>
        {line && (
          // Keyed by source: when the AI line replaces the server's line, it fades in.
          <motion.p
            key={line.source}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
            className={`mt-1.5 border-l-2 pl-2.5 text-sm leading-relaxed ${line.source === 'ai' ? 'border-neon-400/35 text-ink-300' : 'border-ink-700 text-ink-400'}`}
          >
            {line.source === 'ai' && (
              <span
                title="Written by AI from this ball's data"
                className="mr-1.5 rounded bg-ink-700 px-1 py-px align-[1px] text-[10px] font-bold tracking-wider text-neon-300"
              >
                AI
              </span>
            )}
            {line.text}
          </motion.p>
        )}
        {ball.freeHit && <p className="mt-1 text-xs font-semibold uppercase text-amber-300">Free hit</p>}
      </div>
    </motion.li>
  );
}

// Balls (oldest first) → overs, newest first. An over is complete after its sixth legal ball or
// when its innings ended. The oldest over is left out if the feed starts in the middle of it.
function groupByOver(balls) {
  const overs = [];
  for (const ball of balls) {
    const key = `${ball.game}-${ball.innings}-${ball.over}`;
    let over = overs.at(-1);
    if (over?.key !== key) {
      over = { key, number: ball.over + 1, innings: `${ball.game}-${ball.innings}`, balls: [], runs: 0, wickets: 0, complete: false };
      overs.push(over);
    }
    over.balls.push(ball);
    over.runs += ball.runs + ball.extras;
    if (ball.wicket) over.wickets += 1;
  }
  overs.forEach((over, index) => {
    const last = over.balls.at(-1);
    over.complete = index < overs.length - 1 || (last.ball === 6 && !['wide', 'noball'].includes(last.extraType));
  });
  if (overs.length > 1 && overs[0].balls[0].ball !== 1) overs.shift();
  return overs.reverse();
}
