import type { LogEntry, SmartPlaylist } from '../lib/types';

const color = { created: 'text-accent', updated: 'text-sky-400', error: 'text-red-400' };

interface Props {
  entries: LogEntry[];
  smart?: SmartPlaylist[];
  onOpen?(id: string): void;
}

export function SyncLog({ entries, smart = [], onOpen }: Props) {
  // Entries saved without an ID are matched by name.
  const target = (e: LogEntry) => smart.find((s) => (e.listId ? s.id === e.listId : s.name === e.playlistName));
  return (
    <aside id="activity" className="shrink-0 overflow-y-auto border-t border-line bg-panel p-3 max-lg:max-h-64 lg:w-56 lg:border-t-0 lg:border-l">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-widest text-neutral-500">Actividad</h2>
      {entries.length === 0 && <p className="text-sm text-neutral-500">Sin cambios todavía.</p>}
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
                <time className="shrink-0 text-xs text-neutral-500">{new Date(e.at).toLocaleTimeString('es')}</time>
              </div>
              <div className="text-xs text-neutral-400">{e.message}</div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
