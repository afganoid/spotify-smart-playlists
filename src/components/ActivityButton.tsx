import { t } from '../lib/i18n';

export function ActivityButton({ open, onClick, className = '' }: { open: boolean; onClick(): void; className?: string }) {
  const label = open ? t.activity.hide : t.activity.show;
  return (
    <button
      type="button"
      className={`btn max-lg:px-0 ${open ? 'border-accent text-accent' : ''} ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={open}
      aria-controls="activity"
      onClick={onClick}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 4h16v16H4zM15 4v16" />
      </svg>
    </button>
  );
}
