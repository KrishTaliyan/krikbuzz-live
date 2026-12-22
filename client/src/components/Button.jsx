import Spinner from './Spinner.jsx';

const VARIANT_CLASSES = {
  primary: 'bg-neon-400 text-ink-950 hover:bg-neon-300',
  secondary: 'border border-ink-600 text-white hover:border-neon-400 hover:text-neon-400',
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
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {isLoading && <Spinner />}
      {children}
    </button>
  );
}
