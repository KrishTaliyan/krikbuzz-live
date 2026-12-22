import { Link } from 'react-router';

export default function NotFoundPage() {
  return (
    <section aria-labelledby="not-found-heading" className="mx-auto max-w-md py-20 text-center">
      <p className="font-display text-7xl font-bold text-neon-400">404</p>
      <h1 id="not-found-heading" className="mt-2 font-display text-3xl font-bold uppercase">
        Out of the ground
      </h1>
      <p className="mt-3 text-ink-300">The page you are looking for does not exist.</p>
      <Link
        to="/"
        className="mt-8 inline-block rounded-xl bg-neon-400 px-5 py-2.5 font-semibold text-ink-950 hover:bg-neon-300"
      >
        Back to home
      </Link>
    </section>
  );
}
