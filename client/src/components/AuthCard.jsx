// Shared frame for the login and signup pages.
export default function AuthCard({ title, subtitle, children, footer }) {
  return (
    <section aria-labelledby="auth-heading" className="mx-auto w-full max-w-md py-6 sm:py-12">
      <div className="rounded-3xl border border-ink-700 bg-ink-850/90 p-6 shadow-2xl shadow-black/40 sm:p-8">
        <h1 id="auth-heading" className="font-display text-4xl font-bold uppercase tracking-tight">
          {title}
        </h1>
        <p className="mt-2 text-ink-300">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </div>
      {footer && <p className="mt-6 text-center text-sm text-ink-300">{footer}</p>}
    </section>
  );
}
