import type { LogEntry, SmartPlaylist } from '../lib/types';
import { lang, logMessage, t } from '../lib/i18n';

const color = { created: 'text-accent', updated: 'text-sky-400', error: 'text-red-400' };

interface Props {
  entries: LogEntry[];
  smart?: SmartPlaylist[];
  onOpen?(id: string): void;
  onClose?(): void;
}

export function SyncLog({ entries, smart = [], onOpen, onClose }: Props) {
  // Entries saved without an ID are matched by name.
  const target = (e: LogEntry) => smart.find((s) => (e.listId ? s.id === e.listId : s.name === e.playlistName));
  return (
    <aside id="activity" className="relative shrink-0 overflow-y-auto border-t border-line bg-panel p-3 max-lg:max-h-64 lg:w-56 lg:border-t-0 lg:border-l">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-neutral-500">{t.activity.title}</h2>
        {onClose && (
          <button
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
  );
}
