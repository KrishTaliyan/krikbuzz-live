import { CloudOff } from 'lucide-react';

// Shown when the server could not be reached and the match came from the copy saved on this device
// (by the service worker), so the fan knows the score may be out of date and how old it is.
export default function SavedCopyNotice({ savedAt }) {
  const time = savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const sameDay = savedAt.toDateString() === new Date().toDateString();
  const when = sameDay ? time : `${savedAt.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;

  return (
    <p role="status" className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
      <CloudOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong className="font-semibold">No connection.</strong> Showing the scorecard saved on this device at {when}. It
        updates by itself when you are back online.
      </span>
    </p>
  );
}
