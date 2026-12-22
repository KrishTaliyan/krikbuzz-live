import { useId } from 'react';

// A labelled input. The label, hint and error are linked to the input with ids, so screen
// readers read them out when the field is focused.
export default function TextField({ label, hint, error, className = '', ...inputProps }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink-300">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="w-full rounded-xl border border-ink-600 bg-ink-900 px-4 py-3 text-white outline-hidden transition-colors placeholder:text-ink-400 focus:border-neon-400 focus:ring-2 focus:ring-neon-400/30 aria-invalid:border-red-500"
        {...inputProps}
      />
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-ink-400">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
