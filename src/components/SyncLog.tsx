import { useEffect, useRef } from 'react';
import type { LogEntry, SmartPlaylist } from '../lib/types';
import { lang, logMessage, t } from '../lib/i18n';

const color = { created: 'text-accent', updated: 'text-sky-400', error: 'text-red-400' };

interface Props {
  entries: LogEntry[];
  smart?: SmartPlaylist[];
  onOpen?(id: string): void;
  onClose?(): void;
  /** Kept as a column beside the lists on wide screens. */
  docked?: boolean;
  /** Slid over the page on narrow screens. */
  drawer?: boolean;
}

export function SyncLog({ entries, smart = [], onOpen, onClose, docked = true, drawer = false }: Props) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!drawer) return;
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const wide = window.matchMedia('(min-width: 64rem)');
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current?.();
    const onWide = () => wide.matches && close.current?.();
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
      opener?.focus({ preventScroll: true });
    };
  }, [drawer]);
  // Entries saved without an ID are matched by name.
  const target = (e: LogEntry) => smart.find((s) => (e.listId ? s.id === e.listId : s.name === e.playlistName));
  return (
    <>
      {drawer && <div data-backdrop className="fixed inset-0 z-30 bg-black/70 lg:hidden" onClick={onClose} />}
      <aside
        id="activity"
        role={drawer ? 'dialog' : undefined}
        aria-modal={drawer || undefined}
        aria-label={drawer ? t.activity.title : undefined}
        className={`relative shrink-0 overflow-y-auto border-line bg-panel p-3 lg:w-56 lg:border-l ${docked ? '' : 'lg:hidden'} ${
          drawer ? 'max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-80 max-lg:max-w-[85vw] max-lg:border-l max-lg:shadow-2xl' : 'max-lg:hidden'
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-neutral-500">{t.activity.title}</h2>
          {onClose && (
            <button
              ref={closeButton}
              type="button"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md text-neutral-400 hover:bg-raised hover:text-neutral-100 max-lg:size-11"
              aria-label={t.activity.hide}
              title={t.activity.hide}
              onClick={onClose}
            >
              ✕
            </button>
          )}
        </div>
        {entries.length === 0 && <p className="text-sm text-neutral-500">{t.activity.empty}</p>}
        <ul>
          {entries.map((e) => {
            const list = onOpen && target(e);
            const name = `min-w-0 font-bold max-lg:[overflow-wrap:anywhere] lg:truncate ${color[e.kind]}`;
            return (
              <li key={e.id} className="border-b border-dotted border-neutral-600 py-2 text-sm last:border-b-0">
                <div className="flex justify-between gap-2">
                  {list
                    ? <button type="button" className={`${name} cursor-pointer text-left hover:underline`} onClick={() => onOpen(list.id)}>{e.playlistName}</button>
                    : <b className={name}>{e.playlistName}</b>}
                  <time className="shrink-0 text-xs text-neutral-500">{new Date(e.at).toLocaleTimeString(lang)}</time>
                </div>
                <div className="text-xs text-neutral-400">{logMessage(e.message)}</div>
              </li>
            );
          })}
        </ul>
      </aside>
    </>
  );
}
