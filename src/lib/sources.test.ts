import { describe, expect, it, vi } from 'vitest';
import { isList } from '../../server/playlist-definition.js';
import { createDemoData, createDemoLibrary, createDemoProvider, previewDemoTrack } from './demo';
import { readSources, syncAll } from './sync';
import { LIKED_ID, sourceIds, type MusicProvider, type SmartPlaylist, type Track } from './types';

const track = (id: string, addedAt = '2020-01-01T00:00:00Z'): Track => ({
  id, uri: `u:${id}`, title: id, artists: ['A'], album: '', year: 2000, durationMs: 1000, popularity: null, addedAt,
});
const rule: SmartPlaylist = {
  id: 's', name: 'S', sourceId: 'a', targetId: 't', match: 'all', sort: 'source', limit: null,
  rules: [{ id: 'r', field: 'artist', op: 'is', value: 'A' }],
};
const library: Record<string, Track[]> = {
  a: [track('1'), track('2')],
  b: [track('2', '2024-01-01T00:00:00Z'), track('3')],
  c: [track('3'), track('4')],
  t: [],
};
const provider = (ids = Object.keys(library)) => ({
  listPlaylists: vi.fn(async () => ids.map((id) => ({ id, name: id === 't' ? 'S' : id, total: 0 }))),
  getTracks: vi.fn(async (id: string) => library[id]),
  writePlaylist: vi.fn(),
}) as unknown as MusicProvider;
const hooks = () => ({ patch: vi.fn(), log: vi.fn() });

describe('several sources', () => {
  it('reads a rule saved with a single source as before', () => {
    expect(sourceIds(rule)).toEqual(['a']);
    expect(isList(rule)).toBe(true);
    expect(sourceIds({ ...rule, extraSourceIds: ['b', 'a', 'b'] })).toEqual(['a', 'b']);
  });

  it('accepts up to nine extra lists', () => {
    expect(isList({ ...rule, extraSourceIds: ['b', 'c'] })).toBe(true);
    for (const extraSourceIds of [['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'], 'b', [''], null]) expect(isList({ ...rule, extraSourceIds })).toBeFalsy();
  });

  it('keeps each track once, in its first position, with its latest date', async () => {
    const tracks = await readSources(provider(), ['a', 'b', 'c']);
    expect(tracks.map((t) => t.id)).toEqual(['1', '2', '3', '4']);
    expect(tracks[1].addedAt).toBe('2024-01-01T00:00:00Z');
  });

  it('syncs the matches of all of them, limited after merging', async () => {
    const spotify = provider();
    await syncAll(spotify, [{ ...rule, extraSourceIds: ['b', 'c'], limit: 3 }], hooks());
    expect(vi.mocked(spotify.writePlaylist).mock.calls[0][2].map((t) => t.id)).toEqual(['1', '2', '3']);
  });

  it('leaves the playlist alone when one of the lists is gone', async () => {
    const spotify = provider(['a', 't']);
    const report = hooks();
    await syncAll(spotify, [{ ...rule, extraSourceIds: ['b'] }], report);
    expect(spotify.writePlaylist).not.toHaveBeenCalled();
    expect(report.patch).toHaveBeenCalledWith('s', { error: expect.stringContaining('ya no está disponible') });
  });

  it('previews a track added to an extra demo list', async () => {
    const demo = createDemoLibrary();
    const [liked] = await createDemoProvider(() => demo, () => {}).getTracks(LIKED_ID);
    const list = { ...createDemoData().smartPlaylists[1], extraSourceIds: [LIKED_ID] };
    const added = { ...liked, id: 'new', uri: 'demo:track:new', artists: ['Radiohead'], year: 1995 };
    expect(previewDemoTrack(demo, LIKED_ID, added, [list])).toEqual([list]);
  });
});
