import { Eye, Pause, RefreshCw, WifiOff } from 'lucide-react';

const STATES = {
  connecting: { label: 'Connecting', className: 'bg-ink-800 text-ink-300', icon: RefreshCw, spin: true },
  live: { label: 'Live', className: 'bg-red-500/15 text-red-400', icon: null },
  reconnecting: { label: 'Reconnecting', className: 'bg-amber-500/15 text-amber-300', icon: RefreshCw, spin: true },
  offline: { label: 'Offline', className: 'bg-ink-800 text-ink-300', icon: WifiOff },
  // The tab was in the background for a minute; it reconnects as soon as it is in front again.
  paused: { label: 'Paused', className: 'bg-ink-800 text-ink-300', icon: Pause },
};

// Shows the WebSocket state and how many fans are watching.
export default function ConnectionBadge({ connection, watching }) {
  const { label, className, icon: Icon, spin } = STATES[connection];

  return (
    <div className="flex items-center gap-2">
      <span
        role="status"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider ${className}`}
      >
        {Icon ? (
          <Icon aria-hidden="true" className={`size-3.5 ${spin ? 'animate-spin' : ''}`} />
        ) : (
          <span aria-hidden="true" className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-red-500" />
          </span>
        )}
        {label}
      </span>
      {watching !== null && connection === 'live' && (
        <span className="inline-flex items-center gap-1 text-xs text-ink-400">
          <Eye aria-hidden="true" className="size-3.5" />
          {watching.toLocaleString()} watching
        </span>
      )}
    </div>
  );
}
