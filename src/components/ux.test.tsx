import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDemoLibrary, createDemoProvider } from '../lib/demo';
import { knownTops } from '../lib/genres';
import { createSpotifyProvider } from '../lib/spotify';
import { LIKED_ID, type LogEntry, type PlaylistInfo, type SmartPlaylist } from '../lib/types';
import { Home, homeCards } from './Home';
import { Sidebar } from './Sidebar';
import { SyncLog } from './SyncLog';

const rule: SmartPlaylist = {
  id: 'r', name: 'Metal', sourceId: LIKED_ID, targetId: 't', match: 'all', rules: [], sort: 'source', limit: null,
};
const playlists: PlaylistInfo[] = [
  { id: LIKED_ID, name: 'Canciones que te gustan', total: 5 },
  { id: 'a', name: 'Lista A', total: 2, imageUrl: 'https://img.test/a.jpg' },
  { id: 't', name: 'Metal', total: 3, imageUrl: 'https://img.test/t.jpg' },
];
const sources = playlists.slice(0, 2);

describe('home', () => {
  it('has a card per playlist, preferring the chosen cover over the one in Spotify', () => {
    expect(homeCards([rule], sources, playlists, () => undefined).map((c) => [c.name, c.total, c.image])).toEqual([
      ['Metal', 3, 'https://img.test/t.jpg'],
      ['Canciones que te gustan', 5, undefined],
      ['Lista A', 2, 'https://img.test/a.jpg'],
    ]);
    expect(homeCards([rule], sources, playlists, () => 'data:cover')[0].image).toBe('data:cover');
  });

  it('adds up what is already loaded, and offers to create the first smart playlist', () => {
    const render = (smart: SmartPlaylist[]) => renderToStaticMarkup(
      <Home cards={homeCards(smart, sources, playlists, () => undefined)} tops={{ genres: [['rock', 2]], countries: [['AR', 1]] }} canCreate onOpen={() => {}} onNew={() => {}} />,
    );
    expect(render([rule])).toContain('Temas en tus listas</dt><dd class="text-2xl font-bold">10</dd>');
    expect(render([rule])).toContain('Argentina');
    expect(render([rule])).toContain('>Inteligente</span>');
    expect(render([rule])).not.toContain('Nueva playlist inteligente');
    expect(render([])).toContain('Nueva playlist inteligente');
  });

  it('ranks the genres and countries of the artists already looked up', () => {
    const store = { load: () => ({ a: [0, ['rock'], 'AR'], b: [0, ['pop', 'rock'], ''] }) as Record<string, [number, string[], string]>, save() {} };
    expect(knownTops(store)).toEqual({ genres: [['rock', 2], ['pop', 1]], countries: [['AR', 1]] });
  });
});

describe('sidebar', () => {
  const render = (onDelete?: () => void) => renderToStaticMarkup(
    <Sidebar smart={[rule]} sources={sources} selection={{ kind: 'home' }} canCreate onSelect={() => {}} onNew={() => {}} onDelete={onDelete} />,
  );

  it('can delete smart and conventional playlists, but never the liked songs', () => {
    const html = render(() => {});
    expect(html).toContain('aria-label="Borrar playlist Metal"');
    expect(html).toContain('aria-label="Borrar playlist Lista A"');
    expect(html).not.toContain('Borrar playlist Canciones que te gustan');
    expect(render()).not.toContain('Borrar playlist');
  });

  it('keeps «Inicio» and «+ Nueva» stuck above the lists', () => {
    expect(render()).toMatch(/class="sticky top-0[^"]*">.*Inicio.*\+ Nueva.*Playlists inteligentes/);
  });
});

describe('activity', () => {
  const entry: LogEntry = { id: '1', at: '2026-01-01T00:00:00Z', playlistName: 'Metal', kind: 'updated', message: '+1' };
  const render = (e: LogEntry) => renderToStaticMarkup(<SyncLog entries={[e]} smart={[rule]} onOpen={() => {}} />);

  it('links the name to its playlist, when it still exists', () => {
    expect(render(entry)).toMatch(/<button[^>]*>Metal<\/button>/);
    expect(render({ ...entry, listId: 'r', playlistName: 'Old name' })).toMatch(/<button[^>]*>Old name<\/button>/);
    expect(render({ ...entry, listId: 'deleted' })).not.toContain('<button');
  });
});

describe('deleting a playlist', () => {
  it('takes it out of the Spotify library', async () => {
    const calls: string[] = [];
    const provider = createSpotifyProvider(async () => 'token', async (url, init) => {
      calls.push(`${init?.method} ${url}`);
      return new Response('');
    });
    await provider.deletePlaylist!('abc');
    expect(calls).toEqual(['DELETE https://api.spotify.com/v1/me/library?uris=spotify%3Aplaylist%3Aabc']);
  });

  it('removes it from the demo, except the liked songs', async () => {
    let library = createDemoLibrary();
    const demo = createDemoProvider(() => library, (next) => { library = next; });
    const [, second] = library.playlists;
    await demo.deletePlaylist!(second.id);
    expect(library.playlists.map((p) => p.id)).not.toContain(second.id);
    await expect(demo.deletePlaylist!(LIKED_ID)).rejects.toThrow('no se puede borrar');
  });
});
