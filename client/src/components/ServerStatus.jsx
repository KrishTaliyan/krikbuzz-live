import { useServerHealth } from '../hooks/useServerHealth.js';

const STATUS_STYLES = {
  checking: { dot: 'bg-ink-400 animate-pulse', label: 'Checking match server…' },
  online: { dot: 'bg-neon-400', label: 'Match server online' },
  offline: { dot: 'bg-red-500', label: 'Match server unreachable' },
};

export default function ServerStatus() {
  const { status, retry } = useServerHealth();
  const { dot, label } = STATUS_STYLES[status];

  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-ink-700 bg-ink-850/80 px-4 py-3">
      {/* aria-live makes screen readers announce the status when it changes */}
      <p className="flex items-center gap-2.5 text-sm text-ink-300" aria-live="polite">
        <span aria-hidden="true" className={`size-2.5 rounded-full ${dot}`} />
        {label}
      </p>
      {status === 'offline' && (
        <button
          type="button"
          onClick={retry}
          className="rounded-lg border border-ink-600 px-3 py-1.5 text-sm font-medium text-white hover:border-neon-400 hover:text-neon-400"
        >
          Retry
        </button>
      )}
    </div>
  );
}
