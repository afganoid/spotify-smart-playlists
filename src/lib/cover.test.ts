import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activeSources, compressJpeg, eraLabel, googleImagesUrl, pastedImage, MAX_COVER_BYTES, pageOf, pickArtwork, readCover, searchPhotos, suggestedSearch, textByDefault, uploadCovers, writeCover,
} from './cover';
import { SpotifyError } from './errors';
import { createSpotifyProvider, toTrack } from './spotify';
import type { Rule, SmartPlaylist, Track } from './types';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const track = (patch: Partial<Track>): Track => ({
  id: 'x', uri: 'x', title: 'x', artists: ['A'], artistIds: ['a'], album: 'x', year: 1986, durationMs: 1, popularity: null, ...patch,
});
const rule = (patch: Partial<Rule>): Rule => ({ id: 'r', field: 'year', op: 'between', value: '1980', value2: '1989', ...patch });
const jpeg = (length: number) => `data:image/jpeg;base64,${'a'.repeat(length)}`;

describe('cover size limit', () => {
  it('lowers quality and then size until the Base64 body fits', () => {
    const tried: [number, number][] = [];
    const url = compressJpeg((size) => (quality) => {
      tried.push([size, quality]);
      return jpeg(size === 640 ? MAX_COVER_BYTES + 1 : MAX_COVER_BYTES);
    });
    expect(url).toBe(jpeg(MAX_COVER_BYTES));
    expect(tried.at(-1)).toEqual([480, 0.92]);
    expect(tried).toHaveLength(7);
  });

  it('fails instead of returning an image over the limit', () => {
    expect(() => compressJpeg(() => () => jpeg(MAX_COVER_BYTES + 1))).toThrow('256 KB');
  });
});

describe('cover text and artwork', () => {
  it('takes the era from the year rules, else from the tracks', () => {
    const tracks = [track({ year: 1984 }), track({ year: 1991 }), track({ year: null })];
    expect(eraLabel({ match: 'all', rules: [rule({})] }, tracks)).toBe('Años 80');
    expect(eraLabel({ match: 'all', rules: [rule({ op: 'equals', value: '1986' })] }, tracks)).toBe('1986');
    expect(eraLabel({ match: 'all', rules: [rule({ op: 'after' })] }, tracks)).toBe('1984–1991');
    expect(eraLabel({ match: 'any', rules: [rule({}), rule({ field: 'artist' })] }, tracks)).toBe('1984–1991');
    expect(eraLabel({ match: 'all', rules: [] }, [])).toBe('');
  });

  it('suggests the artist, then the genre, then the name', () => {
    const artist = rule({ field: 'artist', op: 'contains', value: 'Metallica' });
    const genre = rule({ field: 'genre', op: 'contains', value: 'metal' });
    expect(suggestedSearch({ name: 'Mía', rules: [genre, artist] })).toBe('Metallica');
    expect(suggestedSearch({ name: 'Mía', rules: [{ id: 'g', match: 'all', rules: [genre] }] })).toBe('metal');
    expect(suggestedSearch({ name: 'Mía', rules: [{ ...artist, op: 'isNot' }] })).toBe('Mía');
  });

  it('uses the artist photo for a single artist, otherwise four distinct album covers or one', async () => {
    const tracks = ['1', '1', '2', '3', '4', '5'].map((n) => track({ albumImageUrl: n }));
    const artistImage = vi.fn(async () => 'photo');
    expect(await pickArtwork(tracks, artistImage)).toEqual(['photo']);
    expect(await pickArtwork(tracks, async () => { throw new Error('no'); })).toEqual(['1', '2', '3', '4']);
    expect(await pickArtwork([...tracks, track({ artistIds: ['b'] })], artistImage)).toEqual(['1', '2', '3', '4']);
    expect(await pickArtwork(tracks.slice(0, 3))).toEqual(['1']);
    expect(await pickArtwork([])).toEqual([]);
    expect(artistImage).toHaveBeenCalledTimes(1);
  });

  it('keeps the album image of a Spotify track', () => {
    const raw = { type: 'track', id: 'a', artists: [], album: { images: [{ url: 'big' }, { url: 'small' }] } };
    expect(toTrack(raw)?.albumImageUrl).toBe('big');
  });
});

describe('photo search', () => {
  const bodies: Record<string, unknown> = {
    'api.openverse.org': { results: [{ thumbnail: 'o1', title: 'O', foreign_landing_url: 'po', creator: 'Bo', license: 'by-sa', license_version: '2.0' }] },
    'itunes.apple.com': { results: [{ artworkUrl100: 'https://a/x.png/100x100bb.jpg', artistName: 'Band', collectionName: 'Album', collectionViewUrl: 'pi' }] },
    'api.unsplash.com': { results: [{ urls: { regular: 'u1', small: 'us' }, links: { html: 'pu' }, user: { name: 'Uma' } }] },
    'api.pexels.com': { photos: [{ src: { large: 'x1', medium: 'xm' }, url: 'px', photographer: 'Pia' }] },
  };
  const server = (down: string[] = []) => vi.fn<typeof fetch>(async (input) => {
    const { host } = new URL(String(input));
    return down.includes(host) ? new Response('nope', { status: 429 }) : Response.json(bodies[host]);
  });

  it('takes turns between the free sources and keeps their attribution', async () => {
    const fetcher = server();
    const { photos, failed } = await searchPhotos('rock & roll', {}, fetcher);
    expect(photos.map((p) => p.url)).toEqual(['o1', 'https://a/x.png/600x600bb.jpg']);
    expect(photos.map((p) => p.by)).toEqual(['Bo · CC BY-SA 2.0', 'Band']);
    expect(photos[0]).toMatchObject({ title: 'O', page: 'po', source: 'openverse' });
    expect(failed).toEqual([]);
    const urls = fetcher.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.map((url) => url.host)).toEqual(['api.openverse.org', 'itunes.apple.com']);
    expect(urls[0].searchParams.get('mature')).toBe('false');
    expect(urls[1].searchParams.get('term')).toBe('rock & roll');
  });

  it('asks Unsplash and Pexels only with a key, sent in the header', async () => {
    const fetcher = server();
    const { photos } = await searchPhotos('x', { unsplash: ' uk ', pexels: 'pk' }, fetcher);
    expect(photos.filter((p) => p.source === 'unsplash' || p.source === 'pexels').map((p) => p.url)).toEqual(['u1', 'x1']);
    expect(fetcher.mock.calls.slice(2).map(([, init]) => init?.headers)).toEqual([{ Authorization: 'Client-ID uk' }, { Authorization: 'pk' }]);
    expect(activeSources({ unsplash: ' ' })).toEqual(['openverse', 'itunes']);
  });

  it('goes on without a failing source, and fails when all do', async () => {
    const { photos, failed } = await searchPhotos('x', {}, server(['api.openverse.org']));
    expect(failed).toEqual(['openverse']);
    expect(photos.map((p) => p.source)).toEqual(['itunes']);
    await expect(searchPhotos('x', {}, async () => { throw new TypeError('offline'); })).rejects.toThrow('Ninguna fuente');
  });

  it('sends every word of a search, accents included, to each source', async () => {
    const fetcher = server();
    const query = 'Charly García rock & roll';
    await searchPhotos(query, { unsplash: 'u', pexels: 'p' }, fetcher);
    const sent = fetcher.mock.calls.map(([url]) => new URL(String(url)).searchParams);
    expect(sent.map((params) => params.get('q') ?? params.get('term') ?? params.get('query'))).toEqual([query, query, query, query]);
  });

  it('links to Google Images with the whole search', () => {
    const url = new URL(googleImagesUrl('rock & roll García'));
    expect(url.origin + url.pathname).toBe('https://www.google.com/search');
    expect(url.searchParams.get('tbm')).toBe('isch');
    expect(url.searchParams.get('q')).toBe('rock & roll García');
  });

  it('takes the first image on the clipboard and ignores anything else', () => {
    const text = new File(['a'], 'a.txt', { type: 'text/plain' });
    const image = new File(['b'], 'image.png', { type: 'image/png' });
    expect(pastedImage({ files: [text, image] as unknown as FileList })).toBe(image);
    expect(pastedImage({ files: [text] as unknown as FileList })).toBeUndefined();
    expect(pastedImage(null)).toBeUndefined();
  });

  it('pages four at a time within the results there are', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(pageOf(items, 1)).toEqual({ page: 1, pages: 3, items: [5, 6, 7, 8] });
    expect(pageOf(items, 9)).toEqual({ page: 2, pages: 3, items: [9] });
    expect(pageOf([], 0)).toEqual({ page: 0, pages: 1, items: [] });
  });
});

describe('cover upload', () => {
  const list = { id: 'l', name: 'Metallica', targetId: 'p1' } as SmartPlaylist;

  it('PUTs the bare Base64 as image/jpeg', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
    await createSpotifyProvider(async () => 'token', fetcher).uploadCover!('p1', 'QUJD');
    expect(fetcher).toHaveBeenCalledWith('https://api.spotify.com/v1/playlists/p1/images', {
      method: 'PUT', headers: { Authorization: 'Bearer token', 'Content-Type': 'image/jpeg' }, body: 'QUJD',
    });
  });

  it.each([401, 403])('asks to reconnect on %i without closing the session', async (status) => {
    const invalidate = vi.fn();
    const provider = createSpotifyProvider(async () => 'token', async () => new Response(null, { status }), invalidate);
    await expect(provider.uploadCover!('p1', 'QUJD')).rejects.toMatchObject({ status: 403, message: expect.stringContaining('Desconectar') });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('waits for the playlist, uploads once, and again only for a new image or playlist', async () => {
    writeCover('l', { mode: 'auto', image: jpeg(4) });
    const uploadCover = vi.fn(async () => {});
    const attempted = new Set<string>();
    expect(await uploadCovers([{ ...list, targetId: undefined }], { uploadCover }, 's', attempted)).toBeUndefined();
    expect(await uploadCovers([list], { uploadCover }, 's', attempted)).toBe('');
    writeCover('l', { mode: 'auto', image: jpeg(4) });
    expect(await uploadCovers([list], { uploadCover }, 's', attempted)).toBeUndefined();
    expect(uploadCover).toHaveBeenCalledExactlyOnceWith('p1', 'aaaa');
    await uploadCovers([{ ...list, targetId: 'p2' }], { uploadCover }, 's', attempted);
    writeCover('l', { mode: 'upload', image: jpeg(8) });
    await uploadCovers([{ ...list, targetId: 'p2' }], { uploadCover }, 's', attempted);
    expect(uploadCover).toHaveBeenCalledTimes(3);
  });

  it('keeps the cover pending after a failure; a missing scope waits for a new sign-in', async () => {
    writeCover('l', { mode: 'auto', image: jpeg(4) });
    const uploadCover = vi.fn(async () => { throw new SpotifyError('api_error', 'Sin permiso.', undefined, 403); });
    const attempted = new Set<string>();
    expect(await uploadCovers([list], { uploadCover }, 's', attempted)).toContain('Sin permiso.');
    await uploadCovers([list], { uploadCover }, 's', attempted);
    expect(uploadCover).toHaveBeenCalledTimes(1);
    await uploadCovers([list], { uploadCover }, 'new', attempted);
    expect(uploadCover).toHaveBeenCalledTimes(2);
    expect(readCover('l')?.uploadedTo).toBeUndefined();
  });
});

describe('text on uploaded images', () => {
  const saved = { mode: 'upload' as const, image: jpeg(10) };

  it('is on for every new upload, and as saved for the saved one', () => {
    expect(textByDefault(null, jpeg(1))).toBe(true);
    expect(textByDefault({ mode: 'auto', image: jpeg(10) }, jpeg(1))).toBe(true);
    expect(textByDefault(saved, jpeg(1))).toBe(true);
    expect(textByDefault(saved, saved.image)).toBe(false);
    expect(textByDefault({ ...saved, original: jpeg(2) }, jpeg(2))).toBe(true);
  });

  it('keeps the cover without its original when both do not fit', () => {
    const { setItem } = localStorage;
    localStorage.setItem = (k, v) => {
      if (v.length > 200) throw new Error('QuotaExceededError');
      setItem(k, v);
    };
    writeCover('l', { ...saved, image: jpeg(50), original: jpeg(500) });
    expect(readCover('l')).toEqual({ mode: 'upload', image: jpeg(50) });
    expect(() => writeCover('l', { ...saved, image: jpeg(500) })).toThrow('Quota');
  });
});
