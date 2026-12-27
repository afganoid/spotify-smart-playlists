import { useId, useRef, useState } from 'react';
import type { PlaylistInfo, SmartPlaylist } from '../lib/types';
import { LIKED_ID } from '../lib/types';

export type Selection = { kind: 'source' | 'smart'; id: string } | { kind: 'home' };

interface Props {
  sources: PlaylistInfo[];
  smart: SmartPlaylist[];
  selection: Selection | null;
  canCreate: boolean;
  onSelect(selection: Selection): void;
  onNew(): void;
  /** Absent while nothing can be deleted. */
  onDelete?(selection: { kind: 'source' | 'smart'; id: string }): void;
}

export function Sidebar({ sources, smart, selection, canCreate, onSelect, onNew, onDelete }: Props) {
  const [expanded, setExpanded] = useState(false);
  const listsId = useId();
  const toggleButton = useRef<HTMLButtonElement>(null);
  const choose = (action: () => void) => {
    setExpanded(false);
    if (expanded && toggleButton.current?.getClientRects().length) {
      toggleButton.current.focus({ preventScroll: true });
      if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
    }
    action();
  };
  const item = (kind: 'source' | 'smart', id: string, icon: string, name: string, count?: number, failed?: boolean) => (
    <li key={id} className="group flex items-center gap-1">
      <button
        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm max-lg:min-h-11 ${
          selection?.kind === kind && selection.id === id ? 'bg-accent/20 text-white' : 'hover:bg-raised'
        }`}
        onClick={() => choose(() => onSelect({ kind, id }))}
      >
        <span className="w-4 text-center text-accent">{icon}</span>
        <span className="min-w-0 flex-1 max-lg:[overflow-wrap:anywhere] lg:truncate">{name}</span>
        {failed && <span title="Error al sincronizar">⚠️</span>}
        <span className="text-xs text-neutral-500">{count}</span>
      </button>
      {onDelete && id !== LIKED_ID ? (
        <button
          type="button"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-neutral-500 opacity-0 group-hover:opacity-100 hover:bg-red-950 hover:text-red-300 focus-visible:opacity-100 max-lg:size-11 [@media(hover:none)]:opacity-100"
          aria-label={`Borrar playlist ${name}`}
          title="Borrar playlist"
          onClick={() => onDelete({ kind, id })}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
          </svg>
        </button>
      ) : (
        // Keeps the counts aligned.
        onDelete && <span className="size-7 shrink-0 max-lg:size-11" />
      )}
    </li>
  );
  const heading = 'mb-1 px-2 text-xs font-semibold uppercase tracking-widest text-neutral-500';

  return (
    <nav className="shrink-0 overflow-y-auto max-lg:overflow-visible border-b border-line bg-panel p-3 lg:w-64 lg:border-r lg:border-b-0">
      <div className="flex gap-2 lg:hidden">
        <button ref={toggleButton} className="btn flex-1" aria-expanded={expanded} aria-controls={listsId} onClick={() => setExpanded(!expanded)}>
          Listas <span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
        </button>
        <a className="btn flex-1" href="#activity" onClick={() => setExpanded(false)}>Actividad</a>
      </div>
      <div id={listsId} className={`space-y-5 max-lg:pt-3 ${expanded ? '' : 'max-lg:hidden'}`}>
        <div className="sticky top-0 z-10 -mx-3 space-y-2 bg-panel px-3 py-2 lg:-top-3 lg:-mt-3 lg:pt-3">
          <button
            type="button"
            className={`menu-item text-sm ${selection?.kind === 'home' ? 'bg-accent/20 text-white' : ''}`}
            aria-current={selection?.kind === 'home' ? 'page' : undefined}
            onClick={() => choose(() => onSelect({ kind: 'home' }))}
          >
            <span aria-hidden="true" className="w-4 text-center text-accent">⌂</span> Inicio
          </button>
          <button className="btn-primary w-full" onClick={() => choose(onNew)} disabled={!canCreate}>
            + Nueva
          </button>
        </div>
        <div className="!mt-2">
          <h2 className={heading}>Playlists inteligentes</h2>
          <ul>{smart.map((s) => item('smart', s.id, '⚙', s.name, s.trackCount, Boolean(s.error)))}</ul>
        </div>
        <div>
          <h2 className={heading}>Listas origen</h2>
          <ul>{sources.map((p) => item('source', p.id, p.id === LIKED_ID ? '★' : '♪', p.name, p.total))}</ul>
        </div>
      </div>
    </nav>
  );
}
