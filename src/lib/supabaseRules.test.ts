import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSpotifyState, importStaticSmartPlaylists, updateSpotifyLists } from './auth';
import type { SmartPlaylist } from './types';

function rule(id: string, name = id): SmartPlaylist {
  return {
    id, name, sourceId: 'liked', targetId: `t-${id}`, match: 'all', sort: 'source', limit: null,
    rules: [{ id: 'r', field: 'year', op: 'after', value: '1980' }],
  };
}

vi.mock('../../smart-playlists.json', () => ({ default: [rule('published')] }));

let row: { playlists: SmartPlaylist[]; updated_at: string } | undefined;
let table: boolean;
let writes: string[];
let onWrite: (() => void) | undefined;

/** A browser signed in as `me`, sharing the fake cloud with every other one. */
function browser(session: string, local?: SmartPlaylist[]) {
  const stored: Record<string, any> = {
    setItem(key: string, value: string) { Object.defineProperty(this, key, { value, enumerable: true, configurable: true, writable: true }); },
    getItem(key: string) { return this[key] ?? null; },
    removeItem(key: string) { delete this[key]; },
  };
  for (const key of ['setItem', 'getItem', 'removeItem']) Object.defineProperty(stored, key, { enumerable: false });
  stored.setItem('ssp.tokens', JSON.stringify({ clientId: 'c', accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, session }));
  if (local) stored.setItem('ssp.data.spotify.me', JSON.stringify({ smartPlaylists: local, log: [] }));
  vi.stubGlobal('localStorage', stored);
  return stored;
}

beforeEach(() => {
  row = undefined;
  table = true;
  writes = [];
  onWrite = undefined;
  vi.stubEnv('VITE_STATIC_MODE', 'true');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.test');
  vi.stubGlobal('fetch', vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== 'db.test') {
      const items = url.pathname === '/v1/me/playlists' ? [{ id: 't-published', name: 'published', owner: { id: 'me' } }] : [];
      return Response.json(url.pathname === '/v1/me' ? { id: 'me' } : { items, total: 0, next: null });
    }
    expect((init?.headers as Record<string, string>)['x-spotify-user-id']).toBe('me');
    if (!table) return Response.json({ code: 'PGRST205' }, { status: 404 });
    if (!init?.method) return Response.json(row ? [row] : []);
    onWrite?.();
    const body = JSON.parse(String(init.body));
    if (init.method === 'POST' && row) return Response.json({}, { status: 409 });
    if (init.method === 'PATCH' && url.searchParams.get('updated_at') !== `eq.${row?.updated_at}`) return Response.json([]);
    writes.push(init.method);
    row = { playlists: body.playlists, updated_at: `${body.updated_at}-${writes.length}` };
    return Response.json([row]);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const names = (lists: SmartPlaylist[]) => lists.map((list) => list.name).sort();
const load = async (session: string) => names((await getSpotifyState(session)).smartPlaylists);
const saved = () => names(row?.playlists ?? []);

describe('rules kept in Supabase', () => {
  it('are seeded from this browser and the site, then read by another device', async () => {
    browser('seed', [rule('local')]);
    expect(await load('seed')).toEqual(['local', 'published']);
    await vi.waitFor(() => expect(saved()).toEqual(['local', 'published']));
    browser('other');
    expect(await load('other')).toEqual(['local', 'published']);
  });

  it('follow creations, edits, deletions and imports across devices', async () => {
    row = { playlists: [rule('a')], updated_at: '1' };
    const first = browser('first');
    expect(await load('first')).toEqual(['a']);
    await updateSpotifyLists('first', [rule('a', 'a edited'), rule('b')]);
    await vi.waitFor(() => expect(saved()).toEqual(['a edited', 'b']));

    browser('second');
    expect(await load('second')).toEqual(['a edited', 'b']);
    await updateSpotifyLists('second', [rule('b')]);
    await vi.waitFor(() => expect(saved()).toEqual(['b']));
    await importStaticSmartPlaylists('second', JSON.stringify([rule('c')]));
    await vi.waitFor(() => expect(saved()).toEqual(['b', 'c']));

    vi.stubGlobal('localStorage', first);
    first.setItem('ssp.account', JSON.stringify({ session: 'first', id: 'me' }));
    expect(await load('first')).toEqual(['b', 'c']);
  });

  it('do not bring back a published rule deleted on another device', async () => {
    row = { playlists: [], updated_at: '1' };
    browser('deleted');
    expect(await load('deleted')).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('keep what another device wrote between the read and the write', async () => {
    row = { playlists: [rule('a')], updated_at: '1' };
    browser('race');
    await load('race');
    onWrite = () => {
      onWrite = undefined;
      row = { playlists: [rule('a'), rule('theirs')], updated_at: '2' };
    };
    await updateSpotifyLists('race', [rule('a'), rule('mine')]);
    await vi.waitFor(() => expect(saved()).toEqual(['a', 'mine', 'theirs']));
  });

  it('stay in the browser, silently, without the table or the network', async () => {
    table = false;
    browser('missing', [rule('local')]);
    expect(await load('missing')).toEqual(['local', 'published']);
    const spotify = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://db.test')) throw new TypeError('offline');
      return spotify(input, init);
    });
    expect(await load('missing')).toEqual(['local', 'published']);
    expect(writes).toEqual([]);
  });

  it('are left alone when the row holds something else', async () => {
    row = { playlists: [{ id: 'broken' } as SmartPlaylist], updated_at: '1' };
    browser('broken', [rule('local')]);
    expect(await load('broken')).toEqual(['local']);
    expect(writes).toEqual([]);
  });
});
