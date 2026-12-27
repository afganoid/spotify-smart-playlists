import { useEffect, useState } from 'react';
import { countryName } from '../lib/countries';
import type { PlayHistory } from '../lib/plays';
import type { MusicProvider, Track } from '../lib/types';
import { lang, t } from '../lib/i18n';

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
  return (track: Track, key: K) => {
    const value = track[key] ?? (found.get(track.uri)?.[key] as Track[K]);
    return { value, loading: !value && Boolean(lookup) && failed !== tracks };
  };
}

/** Long texts stop at two lines, with the rest in the tooltip. Phones have no hover, so they show it all. */
const CLAMP = 'sm:line-clamp-2';

const textCell = (text: string) => <div className={CLAMP} title={text}>{text}</div>;

function listCell({ value, loading }: { value?: string[]; loading: boolean }) {
  if (value?.length) return <span className={CLAMP} title={value.join(', ')}>{value.slice(0, 2).join(', ')}</span>;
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
  if (column === 'number') return null;
  if (sort?.column !== column) return { column, direction: 'asc' };
  return sort.direction === 'asc' ? { column, direction: 'desc' } : null;
}

const collator = new Intl.Collator(lang, { sensitivity: 'base' });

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

export function TrackTable({ tracks, provider, playCounts, withPopularity, withAdded, emptyMessage = t.table.empty, onRemoveTrack }: Props) {
  // One lookup brings both the genres and the countries.
  const artists = useColumns<'genres' | 'artistCountries'>(tracks, provider?.withGenres);
  const plays = useColumns<'playCount'>(tracks, playCounts ? undefined : provider?.withPlayCounts);
  const [sort, setSort] = useState<Sort | null>(null);
  if (tracks.length === 0) {
    return <p className="rounded-md border border-dashed border-line p-6 text-center text-sm text-neutral-500">{emptyMessage}</p>;
  }
  const playsOf = (track: Track) => (playCounts ? playCounts[track.uri] : plays(track, 'playCount').value) ?? 0;
  const columns: Record<string, (track: Track) => SortValue> = {
    number: () => null,
    title: (track) => track.title,
    artist: (track) => track.artists.join(', '),
    album: (track) => track.album,
    year: (track) => track.year,
    duration: (track) => track.durationMs,
    genre: (track) => artists(track, 'genres').value?.join(', '),
    country: (track) => artists(track, 'artistCountries').value?.map(countryName).join(', '),
    ...(withPopularity ? { popularity: (track: Track) => track.popularity } : {}),
    ...(withAdded ? { added: (track: Track) => (track.addedAt ? Date.parse(track.addedAt) : null) } : {}),
    plays: playsOf,
  };
  const header = (column: string) => (column === 'number' ? '#' : t.table.columns[column as keyof typeof t.table.columns]);
  const numbered = tracks.map((track, index) => ({ track, index }));
  const sorted = sort && Object.hasOwn(columns, sort.column);
  const rows = sorted ? sortRows(numbered, sort.direction, (row) => columns[sort.column](row.track)) : numbered;
  const arrow = sort?.direction === 'desc' ? '↓' : '↑';
  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <div className="flex gap-2 border-b border-line p-2 sm:hidden">
        <select
          className="field min-w-0 flex-1"
          aria-label={t.table.sortTracksBy}
          value={sorted ? sort.column : 'number'}
          onChange={(e) => setSort(nextSort(null, e.target.value))}
        >
          {Object.keys(columns).map((h) => <option key={h} value={h}>{h === 'number' ? t.table.originalOrder : header(h)}</option>)}
        </select>
        {sorted && (
          <button
            type="button"
            className="btn"
            aria-label={sort.direction === 'asc' ? t.table.ascending : t.table.descending}
            onClick={() => setSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
          >
            {arrow}
          </button>
        )}
      </div>
      <table role="table" aria-label={t.table.label} className="w-full text-left text-sm max-sm:block">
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
                  className={`py-2 font-semibold ${h === 'plays' ? 'w-px px-2' : 'px-3'}`}
                >
                  <span className="sm:hidden">{header(h)}</span>
                  <button
                    type="button"
                    className={`cursor-pointer font-semibold uppercase whitespace-nowrap hover:text-neutral-100 max-sm:hidden ${active ? 'text-accent' : ''}`}
                    title={h === 'number' ? t.table.originalOrder : t.table.sortBy(header(h))}
                    onClick={() => setSort(nextSort(sort, h))}
                  >
                    {h === 'plays' ? <abbr title={header(h)}>{t.table.playsShort}</abbr> : header(h)}
                    {/* Always takes its space, so sorting doesn't move the columns. */}
                    {h !== 'number' && <span aria-hidden="true" className={`ml-1 inline-block w-2 ${active ? '' : 'invisible'}`}>{arrow}</span>}
                  </button>
                </th>
              );
            })}
            {onRemoveTrack && <th role="columnheader" scope="col" className="px-3 py-2 text-right font-semibold">{t.table.actions}</th>}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map(({ track, index: i }) => (
            <tr key={`${track.uri}-${i}`} role="row" className="odd:bg-panel hover:bg-accent/10 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-3 max-sm:py-2 max-sm:[overflow-wrap:anywhere]">
              <td role="cell" className="text-neutral-500 max-sm:row-span-3 sm:px-3 sm:py-1.5">{i + 1}</td>
              <td role="cell" className="font-medium max-sm:col-start-2 max-sm:row-start-1 sm:px-3 sm:py-1.5">{textCell(track.title)}</td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-2 sm:px-3 sm:py-1.5">{textCell(track.artists.join(', '))}</td>
              <td role="cell" className="text-neutral-400 max-sm:col-start-2 max-sm:row-start-3 sm:px-3 sm:py-1.5">{textCell(track.album)}</td>
              <td role="cell" className="max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right max-sm:text-neutral-400 sm:px-3 sm:py-1.5 sm:whitespace-nowrap">{track.year ?? '—'}</td>
              <td role="cell" className="max-sm:col-start-3 max-sm:row-start-1 max-sm:text-right sm:px-3 sm:py-1.5 sm:whitespace-nowrap">{clock(track.durationMs)}</td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-4 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                <span aria-hidden="true" className="sm:hidden">{t.table.columns.genre}: </span>{listCell(artists(track, 'genres'))}
              </td>
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-5 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                <span aria-hidden="true" className="sm:hidden">{t.table.columns.country}: </span>{countryCell(artists(track, 'artistCountries'))}
              </td>
              {withPopularity && (
                <td role="cell" className="max-sm:col-start-2 max-sm:row-start-6 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5">
                  <span aria-hidden="true" className="sm:hidden">{t.table.columns.popularity}: </span>{track.popularity ?? '—'}
                </td>
              )}
              {withAdded && (
                <td role="cell" className="max-sm:col-start-2 max-sm:row-start-7 max-sm:text-xs max-sm:text-neutral-400 sm:px-3 sm:py-1.5 sm:whitespace-nowrap">
                  <span aria-hidden="true" className="sm:hidden">{t.table.columns.added}: </span>{track.addedAt ? new Date(track.addedAt).toLocaleDateString(lang) : '—'}
                </td>
              )}
              <td role="cell" className="max-sm:col-start-2 max-sm:row-start-8 max-sm:text-xs max-sm:text-neutral-400 sm:w-px sm:px-2 sm:py-1.5 sm:whitespace-nowrap">
                <span aria-hidden="true" className="sm:hidden">{t.table.columns.plays}: </span>{playsOf(track)}
              </td>
              {onRemoveTrack && (
                <td role="cell" className="text-right max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-3 max-sm:self-end sm:px-3 sm:py-1.5">
                  <button type="button" className="btn" aria-label={t.table.removeNamed(track.title)} onClick={() => onRemoveTrack(track)}>
                    {t.table.remove}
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
