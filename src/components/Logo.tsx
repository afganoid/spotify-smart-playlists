/** A list with a spark: playlists that fill themselves. */
export function Logo() {
  return (
    <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-lg border border-white/5 bg-white/[0.04] text-accent">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 6h9M3 12h7M3 18h5" />
        <path d="M18.5 3l1.1 2.9L22.5 7l-2.9 1.1L18.5 11l-1.1-2.9L14.5 7l2.9-1.1z" fill="currentColor" stroke="none" />
        <circle cx="14" cy="18" r="2.5" />
        <path d="M16.5 18v-6l3.5 1.5" />
      </svg>
    </span>
  );
}
