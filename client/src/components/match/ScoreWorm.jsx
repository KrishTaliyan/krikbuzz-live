import { useEffect, useRef, useState } from 'react';
import { teamStyle } from '../../utils/teams.js';

const HEIGHT = 190;
const PAD = { left: 30, right: 10, top: 10, bottom: 22 };

// How the score grew: runs against overs for both innings of the current game (the "worm"), with a
// dot for each wicket. Built from the stored balls' scoreAfter snapshots, so it matches the scorecard.
export default function ScoreWorm({ balls, oversPerInnings }) {
  // Drawn at its real width, so labels stay the same size on a phone and a laptop.
  const frame = useRef(null);
  const [WIDTH, setWidth] = useState(340);
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const innings = [1, 2]
    .map((number) => inningsLine(balls.filter((ball) => ball.innings === number)))
    .filter(Boolean);
  if (innings.length === 0) return null;

  const target = innings[1]?.target ?? null;
  const topRuns = Math.max(40, target ?? 0, ...innings.map((line) => line.runs));
  const yMax = Math.ceil(topRuns / 50) * 50;
  const x = (overs) => PAD.left + (overs / oversPerInnings) * (WIDTH - PAD.left - PAD.right);
  const y = (runs) => HEIGHT - PAD.bottom - (runs / yMax) * (HEIGHT - PAD.top - PAD.bottom);
  const runTicks = Array.from({ length: yMax / 50 + 1 }, (_, i) => i * 50);
  const overTicks = Array.from({ length: Math.floor(oversPerInnings / 5) + 1 }, (_, i) => i * 5);

  const summary = innings.map((line) => `${line.team} ${line.runs}/${line.wickets} after ${line.overs} overs`).join('; ');

  return (
    <section aria-labelledby="worm-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="worm-heading" className="text-xs font-semibold uppercase tracking-wider text-ink-400">
          Score progression
        </h2>
        <ul className="flex flex-wrap gap-x-3 text-xs font-semibold text-ink-300">
          {innings.map((line) => (
            <li key={line.team} className="flex items-center gap-1.5 tabular-nums">
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ backgroundColor: teamStyle(line.team).color }} />
              {teamStyle(line.team).code} {line.runs}/{line.wickets}
            </li>
          ))}
        </ul>
      </div>
      <div ref={frame} className="mt-3">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} role="img" aria-label={`Runs by over: ${summary}`} className="block max-w-full">
        {runTicks.map((runs) => (
          <g key={runs}>
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(runs)} y2={y(runs)} className="stroke-ink-700" strokeWidth="1" strokeDasharray={runs === 0 ? undefined : '2 4'} />
            <text x={PAD.left - 6} y={y(runs) + 3.5} textAnchor="end" className="fill-ink-400 text-[10px] tabular-nums">
              {runs}
            </text>
          </g>
        ))}
        {overTicks.map((over) => (
          <text key={over} x={x(over)} y={HEIGHT - 6} textAnchor="middle" className="fill-ink-400 text-[10px] tabular-nums">
            {over}
          </text>
        ))}
        {target && (
          <g>
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(target)} y2={y(target)} className="stroke-neon-400" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="5 4" />
            <text x={WIDTH - PAD.right} y={y(target) - 4} textAnchor="end" className="fill-neon-400 text-[10px] font-semibold">
              Target {target}
            </text>
          </g>
        )}
        {innings.map((line) => {
          const color = teamStyle(line.team).color;
          return (
            <g key={line.team}>
              <polyline
                points={line.points.map((point) => `${x(point.overs)},${y(point.runs)}`).join(' ')}
                fill="none"
                stroke={color}
                strokeWidth="2.25"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {line.wicketPoints.length > 0 &&
                line.wicketPoints.map((point) => (
                  <circle key={point.seq} cx={x(point.overs)} cy={y(point.runs)} r="3.25" className="fill-ink-950" stroke={color} strokeWidth="2" />
                ))}
            </g>
          );
        })}
      </svg>
      </div>
      <p className="mt-1 text-center text-[11px] text-ink-400">Overs · circles are wickets</p>
    </section>
  );
}

// One innings as points: the start, the score after every legal ball, and its wickets.
function inningsLine(balls) {
  if (balls.length === 0) return null;
  const last = balls.at(-1);
  const points = [{ overs: 0, runs: 0 }];
  const wicketPoints = [];
  for (const ball of balls) {
    const overs = ball.scoreAfter.legalBalls / 6;
    points.push({ overs, runs: ball.scoreAfter.runs });
    if (ball.wicket) wicketPoints.push({ seq: ball.seq, overs, runs: ball.scoreAfter.runs });
  }
  return {
    team: last.battingTeam,
    runs: last.scoreAfter.runs,
    wickets: last.scoreAfter.wickets,
    overs: last.scoreAfter.overs,
    target: last.scoreAfter.target ?? null,
    points,
    wicketPoints,
  };
}
