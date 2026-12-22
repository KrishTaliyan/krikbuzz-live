import { Navigate, useLocation } from 'react-router';
import Spinner from './Spinner.jsx';
import { useAuth } from '../hooks/useAuth.js';

// Wrap a page that needs a logged-in fan. Visitors are sent to /login and brought back afterwards.
// This only improves the experience: the server checks the token on every protected request anyway.
export default function RequireAuth({ children }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();

  if (isRestoring) {
    return (
      <p role="status" className="flex items-center justify-center gap-3 py-20 text-ink-300">
        <Spinner className="size-5 text-neon-400" />
        Restoring your session…
      </p>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return children;
}
