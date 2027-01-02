import { t } from '../lib/i18n';

export function MergedIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg role="img" aria-label={t.merged.badge} viewBox="0 0 24 24" className={`shrink-0 text-accent ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <title>{t.merged.badge}</title>
      <path d="m12 3 9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5" />
    </svg>
  );
}
