import { useState } from 'react';
import { activeSources, pageOf, SOURCES, type Photo, type PhotoKeys, type Source } from '../lib/cover';
import { t } from '../lib/i18n';

interface Props {
  photos: Photo[];
  failed: Source[];
  keys: PhotoKeys;
  selected?: string;
  onSelect(photo: Photo): void;
}

export function PhotoResults({ photos, failed, keys, selected, onSelect }: Props) {
  const [filter, setFilter] = useState<Source | 'all'>('all');
  const [page, setPage] = useState(0);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const [shownFor, setShownFor] = useState(photos);
  if (shownFor !== photos) {
    setShownFor(photos);
    setPage(0);
  }

  const sources = activeSources(keys);
  const chosen = filter !== 'all' && sources.includes(filter) ? filter : 'all';
  const usable = photos.filter((p) => !broken.has(p.url) && sources.includes(p.source) && (chosen === 'all' || p.source === chosen));
  const current = pageOf(usable, page);
  const down = failed.filter((source) => chosen === 'all' || source === chosen);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t.cover.photoSource}>
        {(['all', ...sources] as const).map((source) => (
          <button key={source} type="button" aria-pressed={chosen === source} className={`${chosen === source ? 'btn-primary' : 'btn'} text-xs`} onClick={() => (setFilter(source), setPage(0))}>
            {source === 'all' ? t.cover.all : SOURCES[source]}
          </button>
        ))}
      </div>
      {down.length > 0 && <p className="text-xs text-amber-300">{t.cover.noAnswer(down.map((source) => SOURCES[source]).join(', '))}</p>}
      {usable.length ? (
        <>
          <div className="grid max-w-[21.5rem] grid-cols-4 gap-2">
            {current.items.map((p) => {
              const label = `${p.title} (${SOURCES[p.source]})`;
              return (
                <button key={p.url} type="button" title={label} aria-label={label} aria-pressed={selected === p.url} onClick={() => onSelect(p)} className={`aspect-square overflow-hidden rounded-md border-2 ${selected === p.url ? 'border-accent' : 'border-line'}`}>
                  <img src={p.thumb ?? p.url} alt="" crossOrigin="anonymous" className="size-full object-cover" onError={() => setBroken((old) => new Set(old).add(p.url))} />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button type="button" className="btn" disabled={current.page === 0} onClick={() => setPage(current.page - 1)}>{t.cover.previous}</button>
            <span aria-live="polite">{t.cover.page(current.page + 1, current.pages)}</span>
            <button type="button" className="btn" disabled={current.page === current.pages - 1} onClick={() => setPage(current.page + 1)}>{t.cover.next}</button>
          </div>
        </>
      ) : <p className="text-xs text-neutral-500">{t.cover.noPhotos}</p>}
    </div>
  );
}
