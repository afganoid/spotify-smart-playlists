import { describe, expect, it, vi } from 'vitest';
import { isList } from '../../server/playlist-definition.js';
import { readsFrom, syncAll } from './sync';
import type { MusicProvider, SmartPlaylist, Track, WritePlan } from './types';

const track = (id: string, artist = 'A'): Track => ({
  id, uri: `u:${id}`, title: id, artists: [artist], album: '', year: 2000, durationMs: 1000, popularity: null,
});
const rule: SmartPlaylist = {
  id: 's', name: 'Mine', sourceId: 'src', targetId: 'mine', keepExistingTracks: true, match: 'all', sort: 'source',
  limit: null, rules: [{ id: 'r', field: 'artist', op: 'is', value: 'A' }],
};

function setup(library: Record<string, Track[]>, others = 0) {
  const writes: [string, WritePlan][] = [];
  const provider = {
    listPlaylists: async () => Object.keys(library).map((id) => ({ id, name: id === 'mine' ? 'Mine' : id, total: 0 })),
    getTracks: vi.fn(async (id: string, _force?: boolean) => library[id]),
    otherItems: () => others,
    writePlaylist: vi.fn(async (id: string, plan: WritePlan, desired: Track[]) => {
      writes.push([id, plan]);
      library[id] = desired;
    }),
  } as unknown as MusicProvider;
  const hooks = { patch: vi.fn(), log: vi.fn() };
  return { provider, writes, hooks, library };
}
const ids = (tracks: Track[]) => tracks.map((t) => t.id);

describe('rules on an existing playlist', () => {
  it('only appends the matches it lacks, keeping what was there in its order', async () => {
    // It repeats a track and holds one that matches nothing: neither is touched.
    const t = setup({ src: [track('1'), track('2'), track('3', 'B')], mine: [track('x', 'B'), track('2'), track('x', 'B')] }, 1);
    await syncAll(t.provider, [rule], t.hooks);
    expect(t.writes).toEqual([['mine', { strategy: 'incremental', added: ['u:1'], removed: [] }]]);
    expect(ids(t.library.mine)).toEqual(['x', '2', 'x', '1']);
    expect(t.hooks.patch).toHaveBeenCalledWith('s', expect.objectContaining({ trackCount: 4 }));

    t.library.src = [];
    await syncAll(t.provider, [rule], t.hooks);
    expect(t.writes).toHaveLength(1);
  });

  const song = (id: string, patch: Partial<Track>): Track => ({ ...track(id), ...patch });
  const sorted = [
    ['yearAsc', ['old', 'mid', 'new', 'late']],
    ['title', ['late', 'mid', 'new', 'old']],
    ['artist', ['mid', 'new', 'late', 'old']],
  ] as const;

  it.each(sorted)('sorts the whole playlist by %s, losing nothing, and then leaves it alone', async (sort, order) => {
    const old = song('old', { title: 'd', year: 1970, artists: ['C'] });
    const fresh = song('new', { title: 'c', year: 1990 });
    const mid = song('mid', { title: 'b', year: 1980, artists: ['A'] });
    const late = song('late', { title: 'a', year: 2000, artists: ['B'] });
    // «old», «mid» and «late» were there; only «new» and «mid» match.
    const t = setup({ src: [fresh, mid], mine: [late, old, mid] });
    await syncAll(t.provider, [{ ...rule, sort }], t.hooks);
    expect(ids(t.library.mine)).toEqual(order);
    expect(t.writes).toEqual([['mine', { strategy: 'replace', added: ['u:new'], removed: [] }]]);
    await syncAll(t.provider, [{ ...rule, sort }], t.hooks);
    expect(t.writes).toHaveLength(1);
  });

  it('appends when that already leaves the playlist sorted, repeats and all', async () => {
    const first = song('1', { year: 1970 });
    const t = setup({ src: [song('2', { year: 1990 })], mine: [first, first] });
    await syncAll(t.provider, [{ ...rule, sort: 'yearAsc' }], t.hooks);
    expect(t.writes).toEqual([['mine', { strategy: 'incremental', added: ['u:2'], removed: [] }]]);
  });

  it('keeps the order when reordering would drop items that are not tracks', async () => {
    const t = setup({ src: [song('1', { year: 1970 })], mine: [song('2', { year: 1990 })] }, 1);
    await syncAll(t.provider, [{ ...rule, sort: 'yearAsc' }], t.hooks);
    expect(t.writes).toEqual([['mine', { strategy: 'incremental', added: ['u:1'], removed: [] }]]);
  });

  it('rewrites from a fresh read of the playlist', async () => {
    const t = setup({ src: [], mine: [song('b', { year: 1990 }), song('a', { year: 1980 })] });
    const added = song('by-hand', { year: 2001 });
    vi.mocked(t.provider.getTracks).mockImplementation(async (id, force) =>
      id === 'mine' && force ? [...t.library.mine, added] : t.library[id]);
    await syncAll(t.provider, [{ ...rule, sort: 'yearAsc' }], t.hooks);
    expect(ids(t.library.mine)).toEqual(['a', 'b', 'by-hand']);
  });

  it('dates tracks by the source lists, so that rewriting does not move them again', async () => {
    const at = (day: number) => `2024-01-0${day}T00:00:00Z`;
    const t = setup({
      src: [song('1', { addedAt: at(1) }), song('2', { addedAt: at(2) })],
      mine: [song('x', { artists: ['B'], addedAt: at(9) }), song('1', { addedAt: at(8) })],
    });
    await syncAll(t.provider, [{ ...rule, sort: 'addedDesc' }], t.hooks);
    expect(ids(t.library.mine)).toEqual(['2', '1', 'x']);
    // As Spotify leaves them after a rewrite.
    t.library.mine = t.library.mine.map((item) => ({ ...item, addedAt: at(9) }));
    await syncAll(t.provider, [{ ...rule, sort: 'addedDesc' }], t.hooks);
    expect(t.writes).toHaveLength(1);
  });

  it('reads the playlist afresh before appending', async () => {
    const t = setup({ src: [track('1')], mine: [] });
    vi.mocked(t.provider.getTracks).mockImplementation(async (id, force) =>
      id === 'mine' && force ? [track('1')] : t.library[id]);
    await syncAll(t.provider, [rule], t.hooks);
    expect(t.writes).toEqual([]);
  });

  it('mirrors the rules when asked not to keep the tracks', async () => {
    const t = setup({ src: [track('1')], mine: [track('x', 'B')] });
    await syncAll(t.provider, [{ ...rule, keepExistingTracks: false }], t.hooks);
    expect(ids(t.library.mine)).toEqual(['1']);
  });

  it('carries a track through a chain of rules in one round, whatever their order', async () => {
    const t = setup({ src: [track('1')], mine: [track('2')], next: [] });
    const next = { ...rule, id: 'n', name: 'next', sourceId: 'mine', targetId: 'next', keepExistingTracks: undefined };
    await syncAll(t.provider, [next, rule], t.hooks);
    expect(ids(t.library.next)).toEqual(['2', '1']);
    expect(readsFrom([next, rule], 'next', 'src')).toBe(true);
    expect(readsFrom([next, rule], 'src', 'next')).toBe(false);
  });

  it('refuses a playlist that reads itself', async () => {
    const t = setup({ mine: [track('1')] });
    await syncAll(t.provider, [{ ...rule, sourceId: 'mine' }], t.hooks);
    expect(t.writes).toEqual([]);
    expect(t.hooks.patch).toHaveBeenCalledWith('s', { error: expect.stringContaining('su propia lista origen') });
  });

  it('accepts the flag only as a boolean', () => {
    expect(isList(rule)).toBe(true);
    expect(isList({ ...rule, keepExistingTracks: 'yes' })).toBeFalsy();
  });
});
