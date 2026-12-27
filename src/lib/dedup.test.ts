import { describe, expect, it, vi } from 'vitest';
import { evaluate, songKey } from './rules';
import { syncAll } from './sync';
import type { MusicProvider, SmartPlaylist, Track } from './types';

const track = (id: string, title: string, extra: Partial<Track> = {}): Track => ({
  id, uri: `u:${id}`, title, artists: ['Metallica'], album: '', year: 1986, durationMs: 1000, popularity: null, ...extra,
});
const key = (title: string, artist = 'Metallica') => songKey(track(title, title, { artists: [artist] }));

const rule: SmartPlaylist = {
  id: 's', name: 'Mine', sourceId: 'a', extraSourceIds: ['b', 'c'], targetId: 'mine', match: 'all', sort: 'source',
  limit: null, rules: [{ id: 'r', field: 'artist', op: 'is', value: 'Metallica' }],
};

function setup(library: Record<string, Track[]>) {
  const provider = {
    listPlaylists: async () => Object.keys(library).map((id) => ({ id, name: id === 'mine' ? 'Mine' : id, total: 0 })),
    getTracks: async (id: string) => library[id],
    writePlaylist: vi.fn(async (id: string, _plan, desired: Track[]) => void (library[id] = desired)),
  } as unknown as MusicProvider;
  const sync = (list = rule) => syncAll(provider, [list], { patch: () => {}, log: () => {} });
  return { provider, library, sync };
}
const ids = (tracks: Track[]) => tracks.map((t) => t.id);

describe('songKey', () => {
  it.each([
    'Master of Puppets (Remastered)', 'Master of Puppets - 2017 Remaster', 'Master of Puppets - Remastered 2017',
    'Master Of Puppets (Deluxe Edition)', 'Master of Puppets - Single Version', 'Master of Puppets (Album Version)',
    'Master of Puppets - Radio Edit', 'Master of Puppets [Bonus Track]', 'Master of Puppets - Mono',
    'Master of Puppets (Stereo)', 'Master of Puppets (Remasterizado)', 'Master of Puppets (30th Anniversary Edition)',
    '  master   of puppets. ',
  ])('treats “%s” as the original', (title) => expect(key(title)).toBe(key('Master of Puppets')));

  it.each(['Live', 'Live at Seattle 1989', 'Acoustic', 'Unplugged', 'Demo', 'Remix', 'Instrumental', 'Cover', 'Karaoke',
    'Acapella', 'Radio Mix', 'Version 2', 'Part 2'])('keeps the “%s” version apart', (version) => {
    expect(key(`Battery (${version})`)).not.toBe(key('Battery'));
    expect(key(`Battery - ${version}`)).toBe(key(`Battery (${version})`));
  });

  it('ignores a remaster note on a distinct version', () => {
    expect(key('Battery - Live / Remastered 2011')).toBe(key('Battery (Live)'));
    expect(key('Battery (Live, 2011 Remaster)')).toBe(key('Battery - Live'));
  });

  it('ignores accents and punctuation but not the artist or a title made of release words', () => {
    expect(key('Canción del Árbol', 'Café Tacvba')).toBe(key('cancion del arbol', 'CAFE TACVBA'));
    expect(key('Don’t Tread on Me')).toBe(key("Don't Tread On Me"));
    expect(key('Battery', 'Apocalyptica')).not.toBe(key('Battery'));
    expect(key('Stereo')).not.toBe(key('Mono'));
    expect(key('?')).not.toBe(key('!'));
  });
});

describe('one copy of each song', () => {
  it('keeps the first matching copy, so a reissue does not hide the original from a year rule', () => {
    const found = evaluate(
      [track('new', 'Battery - Remastered', { year: 2017 }), track('old', 'Battery'), track('live', 'Battery - Live')],
      { ...rule, rules: [{ id: 'y', field: 'year', op: 'between', value: '1980', value2: '1989' }] },
    );
    expect(ids(found)).toEqual(['old', 'live']);
  });

  it('counts a song once across three sources, before the limit, and cleans up a mirrored list', async () => {
    const t = setup({
      a: [track('1', 'Battery')],
      b: [track('2', 'Battery (Remastered)'), track('3', 'One')],
      c: [track('4', 'One - 2018 Remaster'), track('5', 'Orion')],
      mine: [track('1', 'Battery'), track('2', 'Battery (Remastered)')],
    });
    await t.sync({ ...rule, limit: 3 });
    expect(ids(t.library.mine)).toEqual(['1', '3', '5']);
  });

  it('does not append another release of a song the list already keeps', async () => {
    const t = setup({
      a: [track('1', 'Battery (Remastered)'), track('2', 'Battery - Live')], b: [], c: [],
      mine: [track('x', 'Battery'), track('y', 'Battery - Single Version')],
    });
    await t.sync({ ...rule, keepExistingTracks: true });
    expect(ids(t.library.mine)).toEqual(['x', 'y', '2']);
    await t.sync({ ...rule, keepExistingTracks: true });
    expect(t.provider.writePlaylist).toHaveBeenCalledTimes(1);
  });
});
