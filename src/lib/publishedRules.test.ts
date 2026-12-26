import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSpotifyState, getStaticSmartPlaylists, importStaticSmartPlaylists, updateSpotifyLists } from './auth';

function rule(id: string, targetId: string, name = id) {
  return {
    id, name, sourceId: 'liked', targetId, match: 'all', sort: 'source', limit: null,
    rules: [{ id: 'r', field: 'year', op: 'after', value: '1980' }],
  };
}

vi.mock('../../smart-playlists.json', () => ({ default: [rule('mine', 't1'), rule('other', 'elsewhere')] }));

/** A new browser signed in to the account that owns the playlist `t1`. */
function browser(session: string) {
  const stored: Record<string, any> = {
    setItem(key: string, value: string) { Object.defineProperty(this, key, { value, enumerable: true, configurable: true, writable: true }); },
    getItem(key: string) { return this[key] ?? null; },
    removeItem(key: string) { delete this[key]; },
  };
  for (const key of ['setItem', 'getItem', 'removeItem']) Object.defineProperty(stored, key, { enumerable: false });
  stored.setItem('ssp.tokens', JSON.stringify({ clientId: 'c', accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, session }));
  vi.stubGlobal('localStorage', stored);
  vi.stubEnv('VITE_STATIC_MODE', 'true');
  vi.stubGlobal('fetch', vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const { pathname } = new URL(String(input));
    const items = pathname === '/v1/me/playlists' ? [{ id: 't1', name: 'mine', owner: { id: 'u' } }] : [];
    return new Response(JSON.stringify(pathname === '/v1/me' ? { id: 'u' } : { items, total: 0, next: null }));
  }));
}

const names = (lists: { name: string }[] | null) => lists!.map((list) => list.name);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('rules published with the site', () => {
  it('reach a new browser, only for playlists of this account', async () => {
    browser('new');
    expect(names((await getSpotifyState('new')).smartPlaylists)).toEqual(['mine']);
  });

  it('do not come back once deleted', async () => {
    browser('deleted');
    await getSpotifyState('deleted');
    await updateSpotifyLists('deleted', []);
    expect((await getSpotifyState('deleted')).smartPlaylists).toEqual([]);
  });

  it('leave a local edit alone', async () => {
    browser('edited');
    localStorage.setItem('ssp.data.spotify.u', JSON.stringify({ smartPlaylists: [rule('mine', 't1', 'edited here')], log: [] }));
    expect(names((await getSpotifyState('edited')).smartPlaylists)).toEqual(['edited here']);
  });
});

describe('importing a rules file', () => {
  it('adds new rules and lets the file win over the same rule', async () => {
    browser('import');
    await getSpotifyState('import');
    const file = JSON.stringify([rule('mine', 't1', 'from file'), rule('second', 't2')]);
    expect(await importStaticSmartPlaylists('import', file)).toEqual({ added: 1, updated: 1 });
    expect(names(getStaticSmartPlaylists('import'))).toEqual(['from file', 'second']);
  });

  it('rejects anything that is not an export, keeping what there was', async () => {
    browser('bad');
    await getSpotifyState('bad');
    for (const file of ['nope', '{}', '[{"id":"x"}]']) {
      await expect(importStaticSmartPlaylists('bad', file)).rejects.toThrow('no es una exportación');
    }
    expect(names(getStaticSmartPlaylists('bad'))).toEqual(['mine']);
  });
});
