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
