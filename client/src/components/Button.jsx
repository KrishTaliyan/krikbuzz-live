import Spinner from './Spinner.jsx';

const VARIANT_CLASSES = {
  primary: 'bg-neon-400 text-ink-950 enabled:hover:bg-neon-300',
  secondary: 'border border-ink-600 text-white hover:border-neon-400 hover:text-neon-400',
};
// A button that cannot be used yet looks clearly off; one that is busy keeps its colour.
const OFF_CLASSES = {
  primary: 'disabled:bg-ink-700 disabled:text-ink-400',
  secondary: 'disabled:opacity-60',
};

export default function Button({
  variant = 'primary',
  type = 'button',
  isLoading = false,
  disabled = false,
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold transition-colors disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${isLoading ? 'disabled:opacity-80' : OFF_CLASSES[variant]} ${className}`}
      {...props}
    >
      {isLoading && <Spinner />}
      {children}
    </button>
  );
}
