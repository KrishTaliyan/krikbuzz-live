import Button from '../components/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';

export default function ProfilePage() {
  // RequireAuth guarantees a user is logged in before this page renders.
  const { user, logout } = useAuth();

  return (
    <section aria-labelledby="profile-heading" className="mx-auto max-w-md py-6 sm:py-12">
      <title>Profile · Krikbuzz Live</title>
      <div className="rounded-3xl border border-ink-700 bg-ink-850/90 p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-14 place-items-center rounded-2xl bg-neon-400 font-display text-2xl font-bold text-ink-950"
          >
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h1 id="profile-heading" className="truncate font-display text-3xl font-bold uppercase">
              {user.name}
            </h1>
            <p className="truncate text-sm text-ink-300">{user.email}</p>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-ink-700 bg-ink-900 p-4">
            <dt className="text-xs uppercase tracking-wider text-ink-400">Role</dt>
            <dd className="mt-1 font-semibold capitalize text-neon-400">{user.role}</dd>
          </div>
          <div className="rounded-2xl border border-ink-700 bg-ink-900 p-4">
            <dt className="text-xs uppercase tracking-wider text-ink-400">Account ID</dt>
            <dd className="mt-1 truncate font-mono text-sm text-ink-300">{user.id}</dd>
          </div>
        </dl>

        <Button variant="secondary" onClick={logout} className="mt-8 w-full">
          Log out
        </Button>
      </div>
    </section>
  );
}
