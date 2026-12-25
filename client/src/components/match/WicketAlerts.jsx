import { BellOff, BellRing } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import Button from '../Button.jsx';

// "Wicket alerts" on the live match screen. Hidden where push is not possible at all.
export default function WicketAlerts({ alerts }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();
  const { state, minGapMinutes, busy, error, turnOn, turnOff } = alerts;
  if (['checking', 'unsupported', 'unavailable'].includes(state) || isRestoring) return null;

  const often = minGapMinutes > 0 ? ` (at most one every ${minGapMinutes} minutes)` : '';
  let text;
  let action = null;
  if (state === 'ios-install') {
    text = 'On iPhone, add Krikbuzz to your Home Screen first (Share, then Add to Home Screen), then turn on wicket alerts from there.';
  } else if (state === 'blocked') {
    text = 'Notifications are blocked for this site. Allow them in your browser settings to get wicket alerts.';
  } else if (state === 'on') {
    text = `Wicket alerts are on: a notification when a wicket falls${often}.`;
    action = (
      <Button variant="secondary" onClick={turnOff} isLoading={busy} className="px-4 py-2 text-sm whitespace-nowrap">
        Turn off
      </Button>
    );
  } else if (!user) {
    text = `Get a notification when a wicket falls, even with the app closed${often}.`;
    action = (
      <Link
        to="/login"
        state={{ from: location.pathname }}
        className="rounded-xl bg-neon-400 px-4 py-2 text-sm font-semibold whitespace-nowrap text-ink-950 hover:bg-neon-300"
      >
        Log in for alerts
      </Link>
    );
  } else {
    text = `Get a notification when a wicket falls, even with the app closed${often}.`;
    action = (
      <Button onClick={turnOn} isLoading={busy} className="px-4 py-2 text-sm whitespace-nowrap">
        Turn on wicket alerts
      </Button>
    );
  }

  const Icon = state === 'on' ? BellRing : BellOff;
  return (
    <section aria-label="Wicket alerts" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-start gap-2.5 text-sm text-ink-300">
          <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${state === 'on' ? 'text-neon-400' : 'text-ink-400'}`} />
          <span>{text}</span>
        </p>
        {action}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
