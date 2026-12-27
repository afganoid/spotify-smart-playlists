import { useEffect, useState } from 'react';
import { countryName } from '../lib/countries';
import type { PlayHistory } from '../lib/plays';
import type { MusicProvider, Track } from '../lib/types';

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Fills in what the list itself doesn't bring, after the table is already on screen. */
function useColumns<K extends 'genres' | 'artistCountries' | 'playCount'>(
  tracks: Track[],
  lookup: ((tracks: Track[], onProgress: (partial: Track[]) => void) => Promise<Track[]>) | undefined,
) {
  // Kept by URI, so a reloaded list doesn't blank the columns.
  const [found, setFound] = useState(() => new Map<string, Track>());
  const [failed, setFailed] = useState<Track[] | null>(null);
  useEffect(() => {
    if (!lookup || tracks.length === 0) return;
    let cancelled = false;
    const keep = (result: Track[]) => {
      if (!cancelled) setFound((old) => new Map([...old, ...result.map((t) => [t.uri, t] as const)]));
    };
    lookup(tracks, keep).then(
      keep,
      () => !cancelled && setFailed(tracks),
    );
    return () => void (cancelled = true);
  }, [tracks, lookup]);
  return (t: Track, key: K) => {
    const value = t[key] ?? (found.get(t.uri)?.[key] as Track[K]);
    return { value, loading: !value && Boolean(lookup) && failed !== tracks };
  };
}

function listCell({ value, loading }: { value?: string[]; loading: boolean }) {
  if (value?.length) return <span title={value.join(', ')}>{value.slice(0, 2).join(', ')}</span>;
  return loading ? '…' : '—';
}

const countryCell = ({ value, loading }: { value?: string[]; loading: boolean }) =>
  listCell({ value: value?.map(countryName), loading });

type SortValue = string | number | null | undefined;

export interface Sort {
  column: string;
  direction: 'asc' | 'desc';
}

/** Ascending, descending, then back to the list's own order. */
export function nextSort(sort: Sort | null, column: string): Sort | null {
  if (column === '#') return null;
  if (sort?.column !== column) return { column, direction: 'asc' };
  return sort.direction === 'asc' ? { column, direction: 'desc' } : null;
}

const collator = new Intl.Collator('es', { sensitivity: 'base' });

/** Unknown values go last either way, and ties keep the list's order. */
export function sortRows<T>(rows: T[], direction: Sort['direction'], value: (row: T) => SortValue) {
  const unknown = (v: SortValue): v is null | undefined | '' => v === null || v === undefined || v === '';
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (unknown(x) || unknown(y)) return Number(unknown(x)) - Number(unknown(y));
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
  });
}

interface Props {
  tracks: Track[];
  provider?: MusicProvider;
  playCounts?: PlayHistory['counts'];
  withPopularity: boolean;
  withAdded?: boolean;
  emptyMessage?: string;
  onRemoveTrack?: (track: Track) => void;
}

export function TrackTable({ tracks, provider, playCounts, withPopularity, withAdded, emptyMessage = 'Sin temas.', onRemoveTrack }: Props) {
  // One lookup brings both the genres and the countries.
  const artists = useColumns<'genres' | 'artistCountries'>(tracks, provider?.withGenres);
  const plays = useColumns<'playCount'>(tracks, playCounts ? undefined : provider?.withPlayCounts);
  const [sort, setSort] = useState<Sort | null>(null);
  if (tracks.length === 0) {
    return <p className="rounded-md border border-dashed border-line p-6 text-center text-sm text-neutral-500">{emptyMessage}</p>;
  }
  const playsOf = (t: Track) => (playCounts ? playCounts[t.uri] : plays(t, 'playCount').value) ?? 0;
  const columns: Record<string, (t: Track) => SortValue> = {
    '#': () => null,
    'Título': (t) => t.title,
    'Artista': (t) => t.artists.join(', '),
    'Álbum': (t) => t.album,
    'Año': (t) => t.year,
    'Duración': (t) => t.durationMs,
    'Género': (t) => artists(t, 'genres').value?.join(', '),
    'País': (t) => artists(t, 'artistCountries').value?.map(countryName).join(', '),
    ...(withPopularity ? { Popularidad: (t: Track) => t.popularity } : {}),
    ...(withAdded ? { Agregado: (t: Track) => (t.addedAt ? Date.parse(t.addedAt) : null) } : {}),
    'Reproducciones': playsOf,
  };
  const numbered = tracks.map((track, index) => ({ track, index }));
  const sorted = sort && Object.hasOwn(columns, sort.column);
  const rows = sorted ? sortRows(numbered, sort.direction, (row) => columns[sort.column](row.track)) : numbered;
  const arrow = sort?.direction === 'desc' ? '↓' : '↑';
  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <div className="flex gap-2 border-b border-line p-2 sm:hidden">
        <select
          className="field min-w-0 flex-1"
          aria-label="Ordenar temas por"
          value={sorted ? sort.column : '#'}
          onChange={(e) => setSort(nextSort(null, e.target.value))}
        >
          {Object.keys(columns).map((h) => <option key={h} value={h}>{h === '#' ? 'Orden original' : h}</option>)}
        </select>
        {sorted && (
          <button
            type="button"
            className="btn"
            aria-label={sort.direction === 'asc' ? 'Orden ascendente; cambiar a descendente' : 'Orden descendente; cambiar a ascendente'}
            onClick={() => setSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
          >
            {arrow}
          </button>
        )}
      </div>
      <table role="table" aria-label="Temas" className="w-full text-left text-sm max-sm:block">
        <thead role="rowgroup" className="bg-raised text-xs uppercase text-neutral-400 max-sm:sr-only">
          <tr role="row">
            {Object.keys(columns).map((h) => {
              const active = sorted && sort.column === h;
              return (
                <th
                  key={h}
                  role="columnheader"
                  scope="col"
                  aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="px-3 py-2 font-semibold"
                >
                  <span className="sm:hidden">{h}</span>
                  <button
                    type="button"
                    className={`cursor-pointer font-semibold uppercase whitespace-nowrap hover:text-neutral-100 max-sm:hidden ${active ? 'text-accent' : ''}`}
                    title={h === '#' ? 'Orden original' : `Ordenar por ${h.toLowerCase()}`}
                    onClick={() => setSort(nextSort(sort, h))}
                  >
                    {h}
                    {/* Always takes its space, so sorting doesn't move the columns. */}
                    {h !== '#' && <span aria-hidden="true" className={`ml-1 inline-block w-2 ${active ? '' : 'invisible'}`}>{arrow}</span>}
                  </button>
                </th>
              );
            })}
            {onRemoveTrack && <th role="columnheader" scope="col" className="px-3 py-2 text-right font-semibold">Acciones</th>}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map(({ track: t, index: i }) => (
            <tr key={`${t.uri}-${i}`} role="row" className="odd:bg-panel hover:bg-accent/10 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-3 max-sm:py-2 max-sm:[overflow-wrap:anywhere]">
              <td role="cell" className="text-neutral-500 max-sm:row-span-3 sm:px-3 sm:py-1.5">{i + 1}</td>
              <td role="cell" className="font-medium max-sm:col-start-2 max-sm:row-start-1 sm:px-3 sm:py-1.5">{t.title}</td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-2 sm:px-3 sm:py-1.5">{t.artists.join(', ')}</td>
              <td role="cell" className="text-neutral-400 max-sm:col-start-2 max-sm:row-start-3 sm:px-3 sm:py-1.5">{t.album}</td>
              <td role="cell" className="max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right max-sm:text-neutral-400 sm:px-3 sm:py-1.5">{t.year ?? '—'}</td>
              <td role="cell" className="max-sm:col-start-3 max-sm:row-start-1 max-sm:text-right sm:px-3 sm:py-1.5">{clock(t.durationMs)}</td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-4 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                <span aria-hidden="true" className="sm:hidden">Género: </span>{listCell(artists(t, 'genres'))}
              </td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-5 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                <span aria-hidden="true" className="sm:hidden">País: </span>{countryCell(artists(t, 'artistCountries'))}
              </td>
              {withPopularity && (
                <td role="cell" className="max-sm:col-start-2 max-sm:row-start-6 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                  <span aria-hidden="true" className="sm:hidden">Popularidad: </span>{t.popularity ?? '—'}
                </td>
              )}
              {withAdded && (
                <td role="cell" className="max-sm:col-start-2 max-sm:row-start-7 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                  <span aria-hidden="true" className="sm:hidden">Agregado: </span>{t.addedAt ? new Date(t.addedAt).toLocaleDateString('es') : '—'}
                </td>
              )}
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-8 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                <span aria-hidden="true" className="sm:hidden">Reproducciones: </span>{playsOf(t)}
              </td>
              {onRemoveTrack && (
                <td role="cell" className="text-right max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-3 max-sm:self-end sm:px-3 sm:py-1.5">
                  <button type="button" className="btn" aria-label={`Quitar de la lista: ${t.title}`} onClick={() => onRemoveTrack(t)}>
                    Quitar
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
