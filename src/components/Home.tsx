import { countryName } from '../lib/countries';
import { isMergedPlaylist, LIKED_ID, type PlaylistInfo, type SmartPlaylist } from '../lib/types';
import { lang, t } from '../lib/i18n';
import { MergedIcon } from './MergedIcon';

export interface HomeCard {
  kind: 'source' | 'smart';
  id: string;
  name: string;
  total?: number;
  image?: string;
  failed?: boolean;
  merged?: boolean;
}

export function homeCards(
  smart: SmartPlaylist[],
  sources: PlaylistInfo[],
  playlists: PlaylistInfo[],
  coverOf: (ruleId: string) => string | undefined,
): HomeCard[] {
  const byId = new Map(playlists.map((p) => [p.id, p]));
  return [
    ...smart.map((s): HomeCard => {
      const target = s.targetId ? byId.get(s.targetId) : undefined;
      return { kind: 'smart', id: s.id, name: s.name, total: s.trackCount ?? target?.total, image: coverOf(s.id) ?? target?.imageUrl, failed: Boolean(s.error), merged: isMergedPlaylist(s) };
    }),
    ...sources.map((p): HomeCard => ({ kind: 'source', id: p.id, name: p.name, total: p.total, image: p.imageUrl })),
  ];
}

interface Props {
  cards: HomeCard[];
  tops: { genres: [string, number][]; countries: [string, number][] };
  canCreate: boolean;
  onOpen(card: { kind: 'source' | 'smart'; id: string }): void;
  onNew(): void;
}

export function Home({ cards, tops, canCreate, onOpen, onNew }: Props) {
  const smart = cards.filter((c) => c.kind === 'smart').length;
  const stats = [
    [t.overview.playlists, cards.length],
    [t.overview.smart, smart],
    // A song in two lists counts in both.
    [t.overview.tracks, cards.reduce((sum, c) => sum + (c.total ?? 0), 0)],
  ] as const;
  const ranking = (title: string, rows: [string, number][], label: (value: string) => string) =>
    rows.length > 0 && (
      <div className="rounded-xl border border-line bg-panel p-3">
        <h3 className="mb-1 text-xs uppercase tracking-widest text-neutral-500">{title}</h3>
        <ol className="text-sm">
          {rows.map(([value, count]) => (
            <li key={value} className="flex justify-between gap-3">
              <span>{label(value)}</span>
              <span className="text-neutral-500">{count} {t.overview.artists(count)}</span>
            </li>
          ))}
        </ol>
      </div>
    );

  return (
    <>
      <h2 className="mb-4 text-2xl font-bold">{t.home}</h2>
      <dl className="mb-4 grid grid-cols-3 gap-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-panel p-3">
            <dt className="text-xs uppercase tracking-widest text-neutral-500">{label}</dt>
            <dd className="text-2xl font-bold">{value.toLocaleString(lang)}</dd>
          </div>
        ))}
      </dl>
      {(tops.genres.length > 0 || tops.countries.length > 0) && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {ranking(t.overview.topGenres, tops.genres, (genre) => genre)}
          {ranking(t.overview.topCountries, tops.countries, countryName)}
        </div>
      )}
      {smart === 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3 text-sm text-neutral-400">
          <span className="min-w-60 flex-1">{t.overview.noSmart}</span>
          <button className="btn-primary" onClick={onNew} disabled={!canCreate}>{t.overview.newSmart}</button>
        </div>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
        {cards.map((card) => (
          <li key={`${card.kind}-${card.id}`}>
            <button
              type="button"
              className="flex h-full w-full cursor-pointer flex-col rounded-xl border border-line bg-panel p-3 text-left hover:border-neutral-500"
              onClick={() => onOpen(card)}
            >
              {card.image ? (
                <img src={card.image} alt="" loading="lazy" className="mb-2 aspect-square w-full rounded-lg object-cover" />
              ) : (
                <span aria-hidden="true" className="mb-2 flex aspect-square w-full items-center justify-center rounded-lg bg-raised text-4xl text-accent">
                  {card.id === LIKED_ID ? '★' : card.kind === 'smart' ? '⚙' : '♪'}
                </span>
              )}
              <span className="font-semibold [overflow-wrap:anywhere]">
                {card.merged && <MergedIcon className="mr-1 inline size-4 align-[-0.125em]" />}
                {card.name}
              </span>
              <span className="text-xs text-neutral-500">
                {card.total === undefined ? t.overview.notSynced : t.overview.trackCount(card.total)}
                {card.failed && ` · ⚠️ ${t.overview.failed}`}
              </span>
              {card.kind === 'smart' && (
                <span className="mt-1 flex flex-wrap gap-1">
                  <span className="rounded-full border border-accent px-2 text-xs text-accent">{t.overview.badge}</span>
                  {card.merged && <span className="rounded-full bg-accent px-2 text-xs font-semibold text-black">{t.merged.badge}</span>}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
