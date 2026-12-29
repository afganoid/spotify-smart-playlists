import { SpotifyError } from './errors';
import { normalize } from './rules';
import { t } from './i18n';

// Spotify no longer sends artist genres, and never sent their country, so both come from MusicBrainz.
const API = 'https://musicbrainz.org/ws/2';
const USER_AGENT = 'spotify-smart-playlists/1.0 (https://github.com/afganoid/spotify-smart-playlists)';
const ATTEMPTS = 15;
// More than this and the minor tags muddy genre rules.
const MAX_GENRES = 2;

export interface ArtistInfo {
  genres: string[];
  /** ISO 3166-1 alpha-2 code; empty when MusicBrainz doesn't say. */
  country: string;
}

export type GenreLookup = (
  artists: Map<string, string>,
  /** Called with the answers so far, each time there are more. */
  onProgress?: (known: Map<string, ArtistInfo>) => void,
) => Promise<Map<string, ArtistInfo>>;

type Entry = [at: number, genres: string[], country: string];

/** Keeps answers between visits: artist id to when it was looked up, its genres and its country. */
export interface GenreStore {
  load(): Record<string, Entry>;
  save(entries: Record<string, Entry>): void;
}

const TTL_MS = 30 * 24 * 60 * 60_000;
const STORE_KEY = 'ssp.genres';

export const browserGenreStore = (): GenreStore | undefined =>
  typeof window === 'undefined' || typeof localStorage === 'undefined' ? undefined : {
    load() {
      try {
        return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') ?? {};
      } catch {
        return {};
      }
    },
    save(entries) {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(entries));
      } catch {
        // No room left: the answers stay in memory.
      }
    },
  };

interface MbArtist {
  id: string;
  name: string;
  tags?: { name: string; count: number }[];
  country?: string;
  area?: { 'iso-3166-1-codes'?: string[] };
}

const spotifyUrl = (id: string) => `https://open.spotify.com/artist/${id}`;
const quote = (name: string) => `artist:"${name.replace(/[\\"]/g, '\\$&')}"`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** Tags are voted by users: the rarely voted ones are mostly noise. */
function genresOf(artist: MbArtist | undefined): string[] {
  const tags = artist?.tags ?? [];
  const minimum = Math.max(1, ...tags.map((tag) => tag.count / 10));
  return tags.filter((tag) => tag.count >= minimum).sort((a, b) => b.count - a.count).slice(0, MAX_GENRES).map((tag) => tag.name);
}

const infoOf = (artist: MbArtist | undefined): ArtistInfo =>
  ({ genres: genresOf(artist), country: artist?.country ?? artist?.area?.['iso-3166-1-codes']?.[0] ?? '' });

/** The most common genres and countries among the artists already looked up. Asks nothing. */
export function knownTops(store = browserGenreStore(), size = 5) {
  const entries = Object.values(store?.load() ?? {}).filter((entry) => entry.length === 3);
  const top = (values: string[]) => {
    const counts = new Map<string, number>();
    values.forEach((value) => value && counts.set(value, (counts.get(value) ?? 0) + 1));
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, size);
  };
  return { genres: top(entries.flatMap(([, genres]) => genres.slice(0, MAX_GENRES))), countries: top(entries.map(([, , country]) => country)) };
}

/** Looks up genres and countries by Spotify artist id (mapped to their name), remembering every answer. */
export function createGenreLookup(fetcher: typeof fetch, gapMs = 1100, store?: GenreStore): GenreLookup {
  // Entries saved before countries were kept are looked up again.
  const fresh = Object.entries(store?.load() ?? {}).filter(([, entry]) => entry.length === 3 && Date.now() - entry[0] < TTL_MS);
  const saved = Object.fromEntries(fresh);
  const known = new Map<string, ArtistInfo>(fresh.map(([id, [, genres, country]]) => [id, { genres: genres.slice(0, MAX_GENRES), country }]));
  const listeners = new Set<() => void>();
  const remember = (answers: [string, ArtistInfo][]) => {
    for (const [id, info] of answers) {
      known.set(id, info);
      saved[id] = [Date.now(), info.genres, info.country];
    }
    store?.save(saved);
    listeners.forEach((listener) => listener());
  };
  let next = 0;
  let queue: Promise<unknown> = Promise.resolve();

  /** MusicBrainz allows one request per second and often answers 503 when busy. */
  async function get(path: string): Promise<any> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      await sleep(Math.max(0, next - Date.now()));
      next = Date.now() + gapMs;
      const response = await fetcher(`${API}${path}`, {
        headers: typeof window === 'undefined' ? { 'User-Agent': USER_AGENT } : {},
      }).catch(() => null);
      if (response?.status === 404) return {};
      const data = response?.ok ? await response.json().catch(() => null) : null;
      if (data) return data;
    }
    throw new SpotifyError('api_error', t.errors.genres);
  }

  const search = (query: string): Promise<{ artists?: MbArtist[] }> =>
    get(`/artist?fmt=json&limit=100&query=${encodeURIComponent(query)}`);

  async function load(missing: [string, string][]) {
    for (const batch of chunks(missing, 100)) {
      const resources = batch.map(([id]) => `resource=${encodeURIComponent(spotifyUrl(id))}`).join('&');
      const data = await get(`/url?${resources}&inc=artist-rels&fmt=json`);
      // A single resource comes back on its own, not in a list.
      const urls: any[] = data.urls ?? (data.resource ? [data] : []);
      const linked = new Map<string, string>(
        urls.flatMap((url) => {
          const mbid = url.relations?.find((r: any) => r.artist)?.artist.id;
          return mbid ? [[url.resource, mbid]] : [];
        }),
      );
      const mbids = [...new Set(linked.values())];
      if (mbids.length) {
        const found = new Map((await search(`arid:(${mbids.join(' OR ')})`)).artists?.map((a) => [a.id, a]));
        remember(batch.flatMap(([id]) => {
          const mbid = linked.get(spotifyUrl(id));
          return mbid ? [[id, infoOf(found.get(mbid))]] : [];
        }));
      }
      // Artists without a Spotify link are matched by name, only when no other artist shares it.
      for (const unlinked of chunks(batch.filter(([id]) => !linked.has(spotifyUrl(id))), 10)) {
        const { artists = [] } = await search(unlinked.map(([, name]) => quote(name)).join(' OR '));
        remember(unlinked.map(([id, name]) => {
          const same = artists.filter((a) => normalize(a.name) === normalize(name));
          return [id, infoOf(same.length === 1 ? same[0] : undefined)];
        }));
      }
    }
  }

  return (artists, onProgress) => {
    const report = () => onProgress?.(new Map([...artists.keys()].flatMap((id) => (known.has(id) ? [[id, known.get(id)!]] : []))));
    const answer = () => new Map([...artists.keys()].map((id) => [id, known.get(id) ?? { genres: [], country: '' }]));
    // Nothing to ask: don't wait behind a slow lookup.
    if ([...artists.keys()].every((id) => known.has(id))) return Promise.resolve(answer());
    if (onProgress) {
      listeners.add(report);
      report();
    }
    const result = queue.then(async () => {
      await load([...artists].filter(([id]) => !known.has(id)));
      return answer();
    }).finally(() => listeners.delete(report));
    queue = result.catch(() => {});
    return result;
  };
}
