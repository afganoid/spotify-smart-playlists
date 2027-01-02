import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { PlaylistInfo, SmartPlaylist } from '../lib/types';
import { isMergedPlaylist, LIKED_ID } from '../lib/types';
import { lang, t } from '../lib/i18n';
import { MergedIcon } from './MergedIcon';
import { normalize } from '../lib/rules';

export type Selection = { kind: 'source' | 'smart'; id: string } | { kind: 'home' };

const ORDERS = t.sidebar.orders;

export type Order = keyof typeof ORDERS;

/** Unknown counts go last either way. */
export function sortLists<T extends { name: string }>(lists: T[], order: Order, count: (list: T) => number | undefined) {
  if (order === 'original') return lists;
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, lang, { numeric: true });
  return [...lists].sort((a, b) => {
    if (order === 'az') return byName(a, b);
    if (order === 'za') return byName(b, a);
    const x = count(a);
    const y = count(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || byName(a, b);
    return (order === 'most' ? y - x : x - y) || byName(a, b);
  });
}

/** Ignores case and accents. */
export function filterLists<T extends { name: string }>(lists: T[], query: string) {
  const needle = normalize(query);
  return needle ? lists.filter((list) => normalize(list.name).includes(needle)) : lists;
}

interface Props {
  initialQuery?: string;
  sources: PlaylistInfo[];
  smart: SmartPlaylist[];
  selection: Selection | null;
  canCreate: boolean;
  onSelect(selection: Selection): void;
  onNew(): void;
  /** Absent while nothing can be deleted. */
  onDelete?(selection: { kind: 'source' | 'smart'; id: string }): void;
}

export function Sidebar({ sources, smart, selection, canCreate, onSelect, onNew, onDelete, initialQuery = '' }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [smartOrder, setSmartOrder] = useState<Order>('original');
  const [sourceOrder, setSourceOrder] = useState<Order>('original');
  const [query, setQuery] = useState(initialQuery);
  const searchInput = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setQuery('');
    searchInput.current?.focus();
  };
  const listsId = useId();
  const toggleButton = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const lists = useRef<HTMLDivElement>(null);
  // Opened from further down the page, the lists would be out of sight above.
  useEffect(() => {
    if (expanded && lists.current!.getBoundingClientRect().top < bar.current!.getBoundingClientRect().bottom) lists.current!.scrollIntoView();
  }, [expanded]);
  const choose = (action: () => void) => {
    setExpanded(false);
    // Only where the page itself scrolls: the toggle is shown there alone.
    if (toggleButton.current?.getClientRects().length) {
      if (expanded) toggleButton.current.focus({ preventScroll: true });
      if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
    }
    action();
  };
  const item = (kind: 'source' | 'smart', id: string, icon: ReactNode, name: string, count?: number, failed?: boolean) => (
    <li key={id} className="group relative flex items-center gap-1">
      <button
        className={`flex min-w-0 flex-1 max-lg:scroll-mt-[calc(var(--header-h,0px)+7rem)] lg:scroll-mt-32 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm max-lg:min-h-11 ${
          selection?.kind === kind && selection.id === id ? 'bg-accent/20 text-white' : 'group-hover:bg-raised'
        }`}
        onClick={() => choose(() => onSelect({ kind, id }))}
      >
        <span className="flex w-4 justify-center text-accent">{icon}</span>
        <span className="min-w-0 flex-1 max-lg:[overflow-wrap:anywhere] lg:truncate">{name}</span>
        {failed && <span title={t.sidebar.syncFailed}>⚠️</span>}
        <span
          className={`min-w-7 text-right text-xs text-neutral-500 ${
            onDelete && id !== LIKED_ID ? 'group-hover:invisible group-has-[[data-delete]:focus-visible]:invisible' : ''
          }`}
        >
          {count}
        </span>
      </button>
      {onDelete && id !== LIKED_ID ? (
        // Sits over the count; touch screens have no hover, so there it has its own place.
        <button
          type="button"
          data-delete
          className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-neutral-400 opacity-0 group-hover:opacity-100 hover:bg-red-950 hover:text-red-300 focus-visible:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:size-11 [@media(hover:none)]:shrink-0 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100"
          aria-label={t.sidebar.deleteNamed(name)}
          title={t.sidebar.deletePlaylist}
          onClick={() => onDelete({ kind, id })}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
          </svg>
        </button>
      ) : (
        // Keeps the counts aligned.
        onDelete && <span className="hidden size-11 shrink-0 [@media(hover:none)]:block" />
      )}
    </li>
  );
  const section = (title: string, order: Order, setOrder: (order: Order) => void) => (
    <div className="sticky top-0 z-[5] -mx-3 flex items-center gap-1 bg-panel px-3 py-1 max-lg:top-[calc(var(--header-h,0px)+4.25rem)] lg:top-23">
      <h2 className="min-w-0 flex-1 px-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-neutral-500">{title}</h2>
      <span className="relative flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs text-neutral-400 hover:bg-raised has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent max-lg:h-11 max-lg:min-w-11">
        <span aria-hidden="true">{ORDERS[order][0]}</span>
        <select
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label={t.sidebar.sort(title)}
          title={ORDERS[order][1]}
          value={order}
          onChange={(e) => setOrder(e.target.value as Order)}
        >
          {Object.entries(ORDERS).map(([value, [, label]]) => <option key={value} value={value} className="bg-panel text-neutral-100">{label}</option>)}
        </select>
      </span>
    </div>
  );
  // Liked songs stay on top whatever the order.
  const liked = sources.filter((p) => p.id === LIKED_ID);
  const others = sources.filter((p) => p.id !== LIKED_ID);
  const smartShown = filterLists(sortLists(smart, smartOrder, (s) => s.trackCount), query);
  const sourcesShown = filterLists([...liked, ...sortLists(others, sourceOrder, (p) => p.total)], query);
  // While searching, a section with nothing to show goes away whole.
  const searching = Boolean(normalize(query));

  return (
    <nav className="max-lg:contents relative shrink-0 overflow-y-auto max-lg:overflow-visible border-b border-line bg-panel p-3 lg:w-64 lg:border-r lg:border-b-0">
      <div ref={bar} className="sticky top-[var(--header-h,0px)] z-[24] flex h-17 shrink-0 flex-col justify-center border-b border-line bg-panel px-3 lg:hidden">
        <div className="flex gap-2 lg:hidden">
          <button ref={toggleButton} className="btn flex-1" aria-expanded={expanded} aria-controls={listsId} onClick={() => setExpanded(!expanded)}>
            {t.sidebar.lists} <span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
          </button>
          <button className="btn-primary flex-1" onClick={() => choose(onNew)} disabled={!canCreate}>
            {t.sidebar.newList}
          </button>
        </div>
      </div>
      <div
        ref={lists}
        id={listsId}
        className={`space-y-5 max-lg:scroll-mt-[calc(var(--header-h,0px)+4.25rem)] max-lg:border-b max-lg:border-line max-lg:bg-panel max-lg:p-3 ${expanded ? '' : 'max-lg:hidden'}`}
      >
        <div className="sticky -top-3 z-10 -mx-3 -mt-3 !mb-0 flex h-15 items-center bg-panel px-3 max-lg:hidden">
            <button className="btn-primary w-full" onClick={() => choose(onNew)} disabled={!canCreate}>
              {t.sidebar.newList}
            </button>
        </div>
        <div className="z-10 -mx-3 !mb-1 bg-panel px-3 lg:sticky lg:top-12 lg:h-11">
          <div className="relative">
            <input
              ref={searchInput}
              type="text"
              className="field w-full pr-9 max-lg:min-h-11"
              aria-label={t.sidebar.search}
              placeholder={t.sidebar.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            />
            {query && (
              <button
                type="button"
                className="absolute top-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-neutral-400 hover:text-white max-lg:h-11 max-lg:w-11"
                aria-label={t.sidebar.clearSearch}
                title={t.sidebar.clearSearch}
                onClick={clearSearch}
              >
                <span aria-hidden="true">✕</span>
              </button>
            )}
          </div>
        </div>
        {searching && !smartShown.length && !sourcesShown.length && (
          <p role="status" className="px-2 py-2 text-sm text-neutral-500">{t.sidebar.noMatches}</p>
        )}
        {(!searching || smartShown.length > 0) && (
          <div className="!mt-0 max-lg:!mt-3">
            {section(t.sidebar.smart, smartOrder, setSmartOrder)}
            <ul>{smartShown.map((s) => item('smart', s.id, isMergedPlaylist(s) ? <MergedIcon /> : '⚙', s.name, s.trackCount, Boolean(s.error)))}</ul>
          </div>
        )}
        {(!searching || sourcesShown.length > 0) && (
          <div>
            {section(t.sidebar.sources, sourceOrder, setSourceOrder)}
            <ul>{sourcesShown.map((p) => item('source', p.id, p.id === LIKED_ID ? '★' : '♪', p.name, p.total))}</ul>
          </div>
        )}
      </div>
    </nav>
  );
}
