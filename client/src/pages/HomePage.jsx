import ServerStatus from '../components/ServerStatus.jsx';

export default function HomePage() {
  return (
    <section aria-labelledby="home-heading" className="mx-auto max-w-2xl py-10 sm:py-16">
      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-neon-400">
        Live cricket match centre
      </p>
      <h1
        id="home-heading"
        className="font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-7xl"
      >
        Your Match.
        <br />
        Your Moment. <span className="text-neon-400">Live.</span>
      </h1>
      <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-300 sm:text-lg">
        Ball-by-ball scores in under a second, over-by-over predictions, a live fan chat and an AI
        assistant that answers from real match data.
      </p>

      <div className="mt-10">
        <ServerStatus />
      </div>
    </section>
  );
}
