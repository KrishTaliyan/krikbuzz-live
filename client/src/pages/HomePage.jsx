import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, History, MessagesSquare, Radio, Smartphone, Sparkles, Target, Trophy } from 'lucide-react';
import { Link } from 'react-router';
import LiveMatchCard from '../components/LiveMatchCard.jsx';
import { useAuth } from '../hooks/useAuth.js';

const MATCH = '/match/demo';

// One tap to each thing a fan does during the match.
const QUICK_LINKS = [
  { to: `${MATCH}/predict`, icon: Target, title: 'Predict the next over', text: '10 points for the right bucket, 3 for the one next to it.' },
  { to: `${MATCH}/leaderboard`, icon: Trophy, title: 'Leaderboard', text: 'See where you rank. It updates after every over.' },
  { to: `${MATCH}/fans`, icon: MessagesSquare, title: 'Fan Zone', text: 'Chat with other fans and ask the match anything.' },
];

// What makes the app work on match day. Every line describes something the live app really does.
const FEATURES = [
  { icon: Radio, title: 'Every ball, live', text: 'Each delivery reaches every fan within a second, with a line of commentary.' },
  { icon: History, title: 'Never miss a ball', text: 'Lose your signal and the app replays every ball you missed, in order, then carries on live.' },
  { icon: Sparkles, title: 'Answers from the data', text: "Ask the match uses only this match's live data, and says so when it can't answer." },
  { icon: Smartphone, title: 'Made for your phone', text: 'Install it on your home screen. Offline, it shows the last scorecard it saved; wicket alerts reach you with the app closed.' },
];

export default function HomePage() {
  const { user } = useAuth();
  const reduceMotion = useReducedMotion(); // with reduced motion the tiles only fade in

  return (
    <div className="mx-auto max-w-6xl py-2 sm:py-10">
      <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-10">
        <section aria-labelledby="home-heading">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-neon-400">
            {user ? `Welcome back, ${user.name.split(' ')[0]}` : 'Live cricket match centre'}
          </p>
          <h1
            id="home-heading"
            className="font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-7xl"
          >
            Your Match.
            <br />
            Your Moment. <span className="text-neon-400">Live.</span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-300 sm:text-lg">
            Follow every ball as it happens, call the next over, and chat with fans watching the same match.
          </p>
        </section>

        <LiveMatchCard matchId="demo" />
      </div>

      <nav aria-label="Quick access" className="mt-10 sm:mt-14">
        <ul className="grid gap-3 sm:grid-cols-3">
          {QUICK_LINKS.map(({ to, icon: Icon, title, text }, index) => (
            <motion.li
              key={to}
              initial={{ opacity: 0, y: reduceMotion ? 0 : 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.05 * index }}
            >
              <Link
                to={to}
                className="group flex h-full items-center gap-4 rounded-2xl border border-ink-700 bg-ink-850/80 p-4 transition-colors hover:border-neon-400/60 sm:p-5"
              >
                <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-neon-400/10 text-neon-400">
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-xl font-bold uppercase">{title}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-ink-300">{text}</span>
                </span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-ink-400 transition-colors group-hover:text-neon-400" />
              </Link>
            </motion.li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="features-heading" className="mt-12 sm:mt-16">
        <h2 id="features-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-400">
          On match day
        </h2>
        <ul className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-3.5">
              <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-neon-400" />
              <div>
                <h3 className="font-semibold text-white">{title}</h3>
                <p className="mt-0.5 text-sm leading-relaxed text-ink-300">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
