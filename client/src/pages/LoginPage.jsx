import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import AuthCard from '../components/AuthCard.jsx';
import Button from '../components/Button.jsx';
import TextField from '../components/TextField.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { toFieldErrors } from '../utils/fieldErrors.js';

export default function LoginPage() {
  const { user, login } = useAuth();
  const location = useLocation();
  // RequireAuth sends fans here with the page they wanted; go back there after logging in.
  const redirectTo = location.state?.from ?? '/';

  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Already logged in (or just logged in): leave the login page.
  if (user) return <Navigate to={redirectTo} replace />;

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(form);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setIsSubmitting(false);
    }
  }

  const fieldErrors = toFieldErrors(error?.details);

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Log in to predict overs, climb the leaderboard and chat with fans."
      footer={
        <>
          New to Krikbuzz?{' '}
          <Link to="/signup" state={location.state} className="font-semibold text-neon-400 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <title>Log in · Krikbuzz Live</title>
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && !error.details && (
          <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error.message}
          </p>
        )}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={updateField}
          error={fieldErrors.email}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={form.password}
          onChange={updateField}
          error={fieldErrors.password}
        />
        <Button type="submit" isLoading={isSubmitting} className="w-full">
          {isSubmitting ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
    </AuthCard>
  );
}
