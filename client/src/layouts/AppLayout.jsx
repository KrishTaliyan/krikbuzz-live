import { NavLink, Outlet } from 'react-router';
import Logo from '../components/Logo.jsx';

// Navigation only lists pages that actually exist. Entries are added as features ship.
const NAV_ITEMS = [{ to: '/', label: 'Home', end: true }];

function navLinkClass({ isActive }) {
  return [
    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-ink-800 text-neon-400' : 'text-ink-300 hover:text-white',
  ].join(' ');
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
          <nav aria-label="Main">
            <ul className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => (
                <li key={item.to}>
                  {/* NavLink sets aria-current="page" on the active link automatically */}
                  <NavLink to={item.to} end={item.end} className={navLinkClass}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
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
