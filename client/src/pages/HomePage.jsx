import { History, MessagesSquare, Radio, Smartphone, Sparkles, Target } from 'lucide-react';
import LiveMatchCard from '../components/LiveMatchCard.jsx';

// What a fan can do in the app. Every line describes something the live app really does.
const FEATURES = [
  { icon: Radio, title: 'Every ball, live', text: 'Each delivery reaches every fan within a second, with a line of commentary.' },
  { icon: History, title: 'Never miss a ball', text: 'Lose your signal and the app replays every ball you missed, in order, then carries on live.' },
  { icon: Target, title: 'Predict the over', text: 'Pick how many runs the next over brings and whether a wicket falls. Level up, keep a streak and earn badges.' },
  { icon: Sparkles, title: 'Ask the match', text: "Type or say a question. Answers use only this match's live data, and say so when it can't answer." },
  { icon: MessagesSquare, title: 'Chat with fans', text: 'Every message is checked before anyone else sees it.' },
  { icon: Smartphone, title: 'Made for your phone', text: 'Install it on your home screen. Offline, it shows the last scorecard it saved; wicket alerts reach you with the app closed.' },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl py-6 sm:py-12">
      <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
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

      <section aria-labelledby="features-heading" className="mt-14 sm:mt-20">
        <h2 id="features-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-400">
          On match day
        </h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-4 rounded-2xl border border-ink-700 bg-ink-850/60 p-4 sm:block sm:p-5">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-neon-400/10 text-neon-400">
                <Icon className="size-5" />
              </span>
              <div>
                <h3 className="font-display text-xl font-bold uppercase sm:mt-4">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-300 sm:mt-1.5">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
