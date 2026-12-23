import { Link } from 'react-router';

export default function Logo() {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 rounded-md" aria-label="Krikbuzz Live home">
      <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-neon-400">
        <span className="size-3.5 rounded-full border-2 border-dashed border-ink-950" />
      </span>
      <span className="whitespace-nowrap font-display text-xl font-bold uppercase tracking-wide">
        Krikbuzz <span className="text-neon-400">Live</span>
      </span>
    </Link>
  );
}
