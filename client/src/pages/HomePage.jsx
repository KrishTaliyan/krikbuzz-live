import LiveMatchCard from '../components/LiveMatchCard.jsx';

export default function HomePage() {
  return (
    <div className="mx-auto grid max-w-6xl items-center gap-10 py-6 sm:py-12 lg:grid-cols-[1.1fr_1fr]">
      <section aria-labelledby="home-heading">
        <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-neon-400">Live cricket match centre</p>
        <h1
          id="home-heading"
          className="font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-7xl"
        >
          Your Match.
          <br />
          Your Moment. <span className="text-neon-400">Live.</span>
        </h1>
        <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-300 sm:text-lg">
          Every ball reaches every fan in under a second. Lose your signal and you catch up on every
          ball you missed, in order, the moment you are back.
        </p>
      </section>

      <LiveMatchCard matchId="demo" />
    </div>
  );
}
