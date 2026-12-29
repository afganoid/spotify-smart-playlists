import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GithubModal } from '../components/GithubModal';
import { getSpotifyState, getStaticSmartPlaylists, importStaticSmartPlaylists, reconcileRules, updateSpotifyLists } from './auth';
import {
  clearGithubConfig, getGithubConfig, getGithubStatus, mergeRules, NEW_TOKEN_URL, saveGithubConfig,
} from './githubRules';
import type { SmartPlaylist } from './types';

vi.mock('../../smart-playlists.json', () => ({ default: [] }));

function rule(id: string, targetId?: string, name = id): SmartPlaylist {
  return {
    id, name, sourceId: 'liked', targetId, match: 'all', sort: 'source', limit: null,
    rules: [{ id: 'r', field: 'year', op: 'after', value: '1980' }],
  };
}

const encode = (lists: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(lists))));
const decode = (content: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content), (c) => c.charCodeAt(0))));

/** A browser signed in to Spotify, and a GitHub that checks the sha like the Contents API. */
function setup(session: string, { remote = [] as SmartPlaylist[], local = [] as SmartPlaylist[], token = 'pat' } = {}) {
  const stored: Record<string, any> = {
    setItem(key: string, value: string) { Object.defineProperty(this, key, { value, enumerable: true, configurable: true, writable: true }); },
    getItem(key: string) { return this[key] ?? null; },
    removeItem(key: string) { delete this[key]; },
  };
  for (const key of ['setItem', 'getItem', 'removeItem']) Object.defineProperty(stored, key, { enumerable: false });
  stored.setItem('ssp.tokens', JSON.stringify({ clientId: 'c', accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, session }));
  stored.setItem('ssp.account', JSON.stringify({ session, id: 'u' }));
  stored.setItem('ssp.data.spotify.u', JSON.stringify({ smartPlaylists: local, log: [] }));
  const github = { lists: remote, sha: 1, puts: [] as any[], gets: 0, fail: 0, conflicts: 0 };
  vi.stubGlobal('localStorage', stored);
  vi.stubEnv('VITE_STATIC_MODE', 'true');
  vi.stubGlobal('fetch', vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== 'api.github.com') {
      return new Response(JSON.stringify(url.pathname === '/v1/me' ? { id: 'u' } : { items: [], total: 0, next: null }));
    }
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer pat');
    if (github.fail) return new Response('{}', { status: github.fail });
    if (init?.method !== 'PUT') {
      github.gets++;
      return Response.json({ sha: String(github.sha), content: encode(github.lists).replace(/.{60}/g, '$&\n') });
    }
    const body = JSON.parse(init.body as string);
    if (github.conflicts) {
      github.conflicts--;
      github.sha++;
      return new Response('{}', { status: 409 });
    }
    expect(body.sha).toBe(String(github.sha));
    github.puts.push(body);
    github.lists = decode(body.content);
    github.sha++;
    return Response.json({});
  }));
  if (token) saveGithubConfig({ token, repo: '', branch: '', account: 'u' });
  return github;
}

const names = (lists: SmartPlaylist[] | null) => lists!.map((list) => list.name);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('merging rules', () => {
  const base = [rule('a', 't1'), rule('b', 't2')];

  it('takes remote changes and removals for rules untouched here', () => {
    expect(mergeRules(base, base, [rule('a', 't1', 'renamed'), rule('c', 't3')]).map((l) => l.name)).toEqual(['renamed', 'c']);
  });

  it('keeps what changed here', () => {
    const local = [rule('a', 't1', 'edited'), rule('new')];
    expect(mergeRules(base, local, base).map((l) => l.name)).toEqual(['edited', 'new']);
  });

  it('ignores sync results and key order, and keeps those results', () => {
    const { name, ...rest } = rule('a', 't1');
    const local = [{ ...rest, name, lastSync: 'now', trackCount: 3 }];
    expect(mergeRules([rule('a', 't1')], local, [rule('a', 't1', 'renamed')])[0]).toMatchObject({ name: 'renamed', trackCount: 3 });
  });

  it('never leaves two rules writing to one playlist', () => {
    expect(mergeRules([], [rule('mine', 't1')], [rule('theirs', 't1')]).map((l) => l.id)).toEqual(['mine']);
  });
});

describe('saving rules to GitHub', () => {
  it('commits creations, edits and deletions, with accents intact', async () => {
    const github = setup('crud');
    await updateSpotifyLists('crud', [rule('a', undefined, 'Canción de los 80 🎸')]);
    await reconcileRules('crud');
    // No Spotify playlist yet: the scheduled sync could not use it.
    expect(github.puts).toEqual([]);

    localStorage.setItem('ssp.data.spotify.u', JSON.stringify({ log: [], smartPlaylists: [{ ...rule('a', 't1', 'Canción de los 80 🎸'), lastSync: 'now' }] }));
    await reconcileRules('crud');
    expect(github.puts).toHaveLength(1);
    expect(github.puts[0].branch).toBe('main');
    expect(github.lists).toEqual([JSON.parse(JSON.stringify(rule('a', 't1', 'Canción de los 80 🎸')))]);
    expect(getGithubStatus()).toEqual({ kind: 'ok', message: 'Reglas guardadas en GitHub.' });

    await updateSpotifyLists('crud', [rule('a', 't1', 'Ñandú')]);
    await reconcileRules('crud');
    expect(names(github.lists)).toEqual(['Ñandú']);

    await updateSpotifyLists('crud', []);
    await reconcileRules('crud');
    expect(github.lists).toEqual([]);
  });

  it('commits an import', async () => {
    const github = setup('import');
    await importStaticSmartPlaylists('import', JSON.stringify([rule('a', 't1')]));
    await reconcileRules('import');
    expect(names(github.lists)).toEqual(['a']);
  });

  it('loads what another device saved, and its deletions, without writing', async () => {
    const github = setup('load', { remote: [rule('a', 't1'), rule('b', 't2')] });
    expect(names((await getSpotifyState('load')).smartPlaylists)).toEqual(['a', 'b']);
    github.lists = [rule('b', 't2', 'edited elsewhere')];
    expect(names((await getSpotifyState('load')).smartPlaylists)).toEqual(['edited elsewhere']);
    expect(github.puts).toEqual([]);
  });

  it('reads again after a sha conflict', async () => {
    const github = setup('conflict', { local: [rule('a', 't1')] });
    github.conflicts = 1;
    await reconcileRules('conflict');
    expect(github.gets).toBe(2);
    expect(names(github.lists)).toEqual(['a']);
  });

  it('writes one at a time', async () => {
    const github = setup('queue', { local: [rule('a', 't1')] });
    await Promise.all([reconcileRules('queue'), reconcileRules('queue')]);
    expect(github.puts).toHaveLength(1);
  });

  it.each([[401, 'rechazó el token'], [404, 'Contents: Read and write'], [500, 'respondió 500']])(
    'reports HTTP %i and keeps the local rules for later', async (code, message) => {
      const github = setup(`fail${code}`, { local: [rule('a', 't1')] });
      github.fail = code;
      await reconcileRules(`fail${code}`);
      expect(getGithubStatus()).toMatchObject({ kind: 'error' });
      expect(getGithubStatus().message).toContain(message);
      expect(names(getStaticSmartPlaylists(`fail${code}`))).toEqual(['a']);
      github.fail = 0;
      await reconcileRules(`fail${code}`);
      expect(names(github.lists)).toEqual(['a']);
    });

  it('does not overwrite a file it cannot read', async () => {
    const github = setup('broken', { remote: [{ id: 'x' } as SmartPlaylist], local: [rule('a', 't1')] });
    await reconcileRules('broken');
    expect(github.puts).toEqual([]);
    expect(getGithubStatus().message).toContain('formato válido');
  });

  it('stays away from GitHub without a token or for another account', async () => {
    const github = setup('none', { local: [rule('a', 't1')], token: '' });
    clearGithubConfig();
    await reconcileRules('none');
    saveGithubConfig({ token: 'pat', repo: '', branch: '', account: 'someone else' });
    await reconcileRules('none');
    expect(github.gets).toBe(0);
  });
});

describe('the token dialog', () => {
  const dialog = () => renderToStaticMarkup(createElement(GithubModal, { session: 's', onClose() {} }));

  it('saves with the default repository, and removes', () => {
    setup('dialog', { token: '' });
    expect(dialog()).toContain(NEW_TOKEN_URL);
    expect(dialog()).not.toContain('Quitar token');
    saveGithubConfig({ token: ' pat ', repo: ' ', branch: '', account: 'u' });
    expect(getGithubConfig()).toEqual({ token: 'pat', repo: 'afganoid/spotify-smart-playlists', branch: 'main', account: 'u' });
    expect(dialog()).toContain('Quitar token');
    expect(dialog()).not.toContain('value="pat"');
    clearGithubConfig();
    expect(getGithubConfig()).toBeNull();
  });

  it('does not offer a token saved under another account', () => {
    setup('other-account', { token: '' });
    saveGithubConfig({ token: 'pat', repo: '', branch: '', account: 'someone else' });
    const html = renderToStaticMarkup(createElement(GithubModal, { session: 'other-account', onClose() {} }));
    expect(html).not.toContain('Token guardado');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Guardar/);
  });

  it('rejects an empty token or a malformed repository', () => {
    setup('invalid', { token: '' });
    expect(() => saveGithubConfig({ token: ' ', repo: '', branch: '', account: 'u' })).toThrow('token');
    expect(() => saveGithubConfig({ token: 'pat', repo: '../x/y', branch: '', account: 'u' })).toThrow('usuario/nombre');
  });
});
