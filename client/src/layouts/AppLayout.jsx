import { Link, NavLink, Outlet } from 'react-router';
import Logo from '../components/Logo.jsx';
import { useAuth } from '../hooks/useAuth.js';

// Navigation only lists pages that actually exist. Entries are added as features ship.
// The logo already links home, so on narrow phones the separate Home link is hidden to save space.
const NAV_ITEMS = [
  { to: '/', label: 'Home', end: true, hideOnMobile: true },
  { to: '/match/demo', label: 'Live Match' },
];

function navLinkClass({ isActive }) {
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
        className="whitespace-nowrap rounded-lg bg-neon-400 px-3.5 py-2 text-sm font-semibold text-ink-950 hover:bg-neon-300"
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
        `flex items-center gap-2 rounded-lg py-1 pl-1 pr-3 text-sm font-medium ${isActive ? 'bg-ink-800 text-neon-400' : 'text-ink-300 hover:text-white'}`
      }
    >
      <span
        aria-hidden="true"
        className="grid size-7 place-items-center rounded-md bg-neon-400 font-display font-bold text-ink-950"
      >
        {user.name.charAt(0).toUpperCase()}
      </span>
      <span className="hidden max-w-32 truncate sm:inline">{user.name}</span>
    </NavLink>
  );
}

export default function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Lets keyboard users jump past the header straight to the page content */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-neon-400 focus:px-4 focus:py-2 focus:font-semibold focus:text-ink-950"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-ink-700/60 bg-ink-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Logo />
          <div className="flex items-center gap-2">
            <nav aria-label="Main">
              <ul className="flex items-center gap-1">
                {NAV_ITEMS.map((item) => (
                  <li key={item.to} className={item.hideOnMobile ? 'hidden sm:block' : undefined}>
                    {/* NavLink sets aria-current="page" on the active link automatically */}
                    <NavLink to={item.to} end={item.end} className={navLinkClass}>
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <AccountLink />
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-ink-700/60 py-6 text-center text-xs text-ink-400">
        Krikbuzz Live · demo match data is simulated
      </footer>
    </div>
  );
}
