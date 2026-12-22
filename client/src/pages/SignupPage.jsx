import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import AuthCard from '../components/AuthCard.jsx';
import Button from '../components/Button.jsx';
import TextField from '../components/TextField.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { toFieldErrors } from '../utils/fieldErrors.js';

export default function SignupPage() {
  const { user, signup } = useAuth();
  const location = useLocation();
  const redirectTo = location.state?.from ?? '/';

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (user) return <Navigate to={redirectTo} replace />;

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await signup(form);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setIsSubmitting(false);
    }
  }

  const fieldErrors = toFieldErrors(error?.details);

  return (
    <AuthCard
      title="Join the crowd"
      subtitle="Create a free fan account. It takes ten seconds."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={location.state} className="font-semibold text-neon-400 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <title>Sign up · Krikbuzz Live</title>
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && !error.details && (
          <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error.message}
          </p>
        )}
        <TextField
          label="Display name"
          name="name"
          autoComplete="nickname"
          required
          minLength={2}
          maxLength={40}
          hint="Shown on the leaderboard and in fan chat."
          value={form.name}
          onChange={updateField}
          error={fieldErrors.name}
        />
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
          autoComplete="new-password"
          required
          minLength={8}
          hint="At least 8 characters."
          value={form.password}
          onChange={updateField}
          error={fieldErrors.password}
        />
        <Button type="submit" isLoading={isSubmitting} className="w-full">
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthCard>
  );
}
