export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }) {
  return (
    <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] px-6 py-10 text-center flex flex-col items-center transition-colors duration-200">
      <div className="w-12 h-12 rounded-2xl bg-[var(--nova-accent-badge)] border border-violet-500/25 flex items-center justify-center mb-4">
        <Icon className="w-5 h-5 text-[var(--nova-accent-text)]" />
      </div>
      <h3 className="text-base font-semibold text-[var(--nova-text)]">{title}</h3>
      <p className="mt-1.5 text-sm text-[var(--nova-text-muted)] max-w-md leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--nova-accent-soft)] hover:bg-violet-600/30 border border-violet-500/40 text-sm font-medium text-[var(--nova-accent-text-strong)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
