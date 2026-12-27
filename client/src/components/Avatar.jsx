// A round avatar with the fan's initial. The colour is picked from the user id, so the same fan
// has the same colour on the leaderboard and in the chat. Decorative: the name is always shown
// next to it, so screen readers skip it.
const COLOURS = [
  'bg-neon-400 text-on-neon',
  'bg-sky-400 text-on-neon',
  'bg-amber-300 text-on-neon',
  'bg-violet-400 text-on-neon',
  'bg-orange-400 text-on-neon',
  'bg-emerald-400 text-on-neon',
  'bg-pink-400 text-on-neon',
];

function colourFor(id = '') {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return COLOURS[hash % COLOURS.length];
}

export default function Avatar({ id, name, size = 'md', className = '' }) {
  const sizeClass = size === 'sm' ? 'size-7 text-sm' : 'size-9 text-base';
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 place-items-center rounded-full font-display font-bold ${sizeClass} ${colourFor(id)} ${className}`}
    >
      {(name ?? '?').trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
