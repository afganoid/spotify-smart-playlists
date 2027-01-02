import { describe, expect, it, vi } from 'vitest';
import { isList } from '../../server/playlist-definition.js';
import { describeCriteria } from './labels';
import { evaluate } from './rules';
import { syncAll } from './sync';
import { MAX_SOURCES, type MusicProvider, type PlaylistInfo, type SmartPlaylist, type Track } from './types';

const track = (id: string): Track => ({
  id, uri: `spotify:track:${id}`, title: id, artists: [`Artist ${id}`], album: id, durationMs: 1000, year: 2000, popularity: 0,
});

const list = (patch: Partial<SmartPlaylist> = {}): SmartPlaylist => ({
  id: 'r', name: 'All', sourceId: 's0', targetId: 'out', match: 'all', rules: [], sort: 'source', limit: null, ...patch,
});

const ids = (count: number) => Array.from({ length: count }, (_, i) => `s${i}`);

describe('a smart playlist without rules', () => {
  it('takes every track once, under either way of combining, and still sorts and limits', () => {
    const tracks = [track('b'), track('a'), track('b')];
    for (const match of ['all', 'any'] as const) {
      expect(evaluate(tracks, list({ match })).map((t) => t.id)).toEqual(['b', 'a']);
    }
    expect(evaluate(tracks, list({ sort: 'title', limit: 1 })).map((t) => t.id)).toEqual(['a']);
    expect(describeCriteria(list({ match: 'any' }))).toBe('Todos los temas');
  });

  it('is accepted with up to ten sources, and no more', () => {
    expect(MAX_SOURCES).toBe(10);
    expect(isList(list({ extraSourceIds: ids(10).slice(1) }))).toBe(true);
    expect(isList(list({ extraSourceIds: ids(11).slice(1) }))).toBe(false);
  });

  it('syncs the union of ten lists, one of them filled by another smart playlist', async () => {
    const contents = new Map(ids(9).map((id) => [id, [track(id), track('shared')]]));
    contents.set('mixed', []);
    contents.set('out', []);
    const provider = {
      listPlaylists: async (): Promise<PlaylistInfo[]> =>
        [...contents].map(([id, tracks]) => ({ id, name: id === 'out' ? 'All' : id === 'mixed' ? 'Mixed' : id, total: tracks.length })),
      getTracks: async (id: string) => contents.get(id)!,
      writePlaylist: vi.fn(async (id: string, _plan, desired: Track[]) => void contents.set(id, desired)),
      renamePlaylist: async () => {},
      createPlaylist: async () => { throw new Error('unexpected'); },
    } as unknown as MusicProvider;
    const errors: unknown[] = [];
    const hooks = { patch: (_: string, patch: { error?: string }) => void (patch.error && errors.push(patch.error)), log: () => {} };
    const union = list({ extraSourceIds: [...ids(9).slice(1), 'mixed'] });
    const mixed = list({ id: 'm', name: 'Mixed', sourceId: 's0', extraSourceIds: ['s1'], targetId: 'mixed' });

    await syncAll(provider, [union, mixed], hooks);

    expect(errors).toEqual([]);
    expect(contents.get('mixed')!.map((t) => t.id)).toEqual(['s0', 'shared', 's1']);
    expect(contents.get('out')!.map((t) => t.id).sort()).toEqual([...ids(9), 'shared'].sort());
    vi.mocked(provider.writePlaylist).mockClear();
    await syncAll(provider, [union, mixed], hooks);
    expect(provider.writePlaylist).not.toHaveBeenCalled();
  });
});
