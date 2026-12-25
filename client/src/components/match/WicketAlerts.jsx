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

  const often = minGapMinutes > 0 ? ` At most one every ${minGapMinutes} minutes.` : '';
  const small = 'px-3.5 py-2 text-sm whitespace-nowrap';
  let text;
  let action = null;
  if (state === 'ios-install') {
    text = 'On iPhone, add Krikbuzz to your Home Screen first (Share, then Add to Home Screen), then turn them on from there.';
  } else if (state === 'blocked') {
    text = "Notifications are blocked for this site. Allow them in your browser's site settings.";
  } else if (state === 'on') {
    text = `On: you get a notification when a wicket falls.${often}`;
    action = (
      <Button variant="secondary" onClick={turnOff} isLoading={busy} aria-label="Turn off wicket alerts" className={small}>
        Turn off
      </Button>
    );
  } else {
    text = `A notification when a wicket falls, even with the app closed.${often}`;
    action = user ? (
      <Button onClick={turnOn} isLoading={busy} aria-label="Turn on wicket alerts" className={small}>
        Turn on
      </Button>
    ) : (
      <Link
        to="/login"
        state={{ from: location.pathname }}
        aria-label="Log in to turn on wicket alerts"
        className={`rounded-xl bg-neon-400 font-semibold text-ink-950 hover:bg-neon-300 ${small}`}
      >
        Log in
      </Link>
    );
  }

  const Icon = state === 'on' ? BellRing : BellOff;
  return (
    <section aria-label="Wicket alerts" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={`grid size-10 shrink-0 place-items-center rounded-xl ${state === 'on' ? 'bg-neon-400/15 text-neon-400' : 'bg-ink-900 text-ink-400'}`}
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white">Wicket alerts</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-300">{text}</p>
        </div>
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
