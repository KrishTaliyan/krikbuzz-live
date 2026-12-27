import { House, MessagesSquare, Radio, Target, Trophy } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import Logo from '../components/Logo.jsx';
import PageFade from '../components/PageFade.jsx';
import { useAuth } from '../hooks/useAuth.js';
import ThemeToggle from '../components/ThemeToggle.jsx';

// The app has one always-live demo match, so the match pages link straight to it.
const MATCH = '/match/demo';

// Navigation only lists pages that actually exist. Laptops get them in the header; phones and
// tablets get the same pages in a bottom bar, where a thumb can reach them. The profile is the
// avatar in the header on every screen.
const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: MATCH, label: 'Live Match', shortLabel: 'Live', icon: Radio, end: true },
  { to: `${MATCH}/predict`, label: 'Predictions', shortLabel: 'Predict', icon: Target },
  { to: `${MATCH}/leaderboard`, label: 'Leaderboard', shortLabel: 'Ranks', icon: Trophy },
  { to: `${MATCH}/fans`, label: 'Fan Zone', shortLabel: 'Fans', icon: MessagesSquare },
];

function headerLinkClass({ isActive }) {
  return [
    'whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-ink-800 text-neon-400' : 'text-ink-300 hover:text-white',
  ].join(' ');
}

function AccountLink() {
  const { user, isRestoring } = useAuth();

  // Avoid flashing "Log in" while a saved session is still being checked.
  if (isRestoring) return <span className="h-9 w-20 animate-pulse rounded-lg bg-ink-800" aria-hidden="true" />;

  if (!user) {
    return (
      <Link
        to="/login"
        className="whitespace-nowrap rounded-lg bg-neon-400 px-3.5 py-2 text-sm font-semibold text-on-neon hover:bg-neon-300"
      >
        Log in
      </Link>
    );
  }

  return (
    <NavLink
      to="/profile"
      aria-label={`Your profile (${user.name})`}
      className={({ isActive }) =>
        `flex items-center gap-2 rounded-lg py-1 pl-1 pr-1 text-sm font-medium sm:pr-3 ${isActive ? 'bg-ink-800 text-neon-400' : 'text-ink-300 hover:text-white'}`
      }
    >
      <span
        aria-hidden="true"
        className="grid size-7 place-items-center rounded-md bg-neon-400 font-display font-bold text-on-neon"
      >
        {user.name.charAt(0).toUpperCase()}
      </span>
      <span className="hidden max-w-32 truncate sm:inline">{user.name}</span>
    </NavLink>
  );
}

export default function AppLayout() {
  // Each section of the app fades in when the fan arrives. All match pages count as one section:
  // the key must not change between them, or the match layout (and its live connection) would be
  // rebuilt on every tap. The match layout animates its own pages.
  const { pathname } = useLocation();
  const section = pathname.split('/')[1];

  return (
    // On phones and tablets the bottom bar is fixed, so the page leaves room for it at the end.
    <div className="flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Lets keyboard users jump past the header straight to the page content */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-neon-400 focus:px-4 focus:py-2 focus:font-semibold focus:text-on-neon"
      >
        Skip to content
      </a>

      <header className="on-pitch sticky top-0 z-40 border-b border-ink-700/60 bg-ink-950/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 lg:h-16">
          <Logo />
          <div className="flex items-center gap-2">
            <nav aria-label="Main" className="hidden lg:block">
              <ul className="flex items-center gap-1">
                {NAV_ITEMS.map((item) => (
                  <li key={item.to}>
                    {/* NavLink sets aria-current="page" on the active link automatically */}
                    <NavLink to={item.to} end={item.end} className={headerLinkClass}>
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <ThemeToggle />
            <AccountLink />
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:py-8">
        <PageFade key={section}>
          <Outlet />
        </PageFade>
      </main>

      <footer className="border-t border-ink-700/60 py-6 text-center text-xs text-ink-400">
        Krikbuzz Live · demo match data is simulated
      </footer>

      <nav
        aria-label="Main"
        className="on-pitch fixed inset-x-0 bottom-0 z-40 border-t border-ink-700/80 bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto grid h-16 max-w-xl grid-cols-5">
          {NAV_ITEMS.map(({ to, label, shortLabel, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                aria-label={label}
                className={({ isActive }) =>
                  `flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                    isActive ? 'text-neon-400' : 'text-ink-400 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${isActive ? 'bg-neon-400/15' : ''}`}>
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <span aria-hidden="true">{shortLabel ?? label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
