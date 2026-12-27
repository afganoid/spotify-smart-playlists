import { t } from '../lib/i18n';

export function HomeButton({ active, onClick }: { active: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      className={`btn max-lg:hidden ${active ? 'border-accent text-accent' : ''}`}
      aria-label={t.home}
      title={t.home}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5" />
      </svg>
    </button>
  );
}
