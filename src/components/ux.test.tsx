import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDemoLibrary, createDemoProvider } from '../lib/demo';
import { knownTops } from '../lib/genres';
import { createSpotifyProvider } from '../lib/spotify';
import { LIKED_ID, type LogEntry, type PlaylistInfo, type SmartPlaylist } from '../lib/types';
import { Home, homeCards } from './Home';
import { HomeButton } from './HomeButton';
import { filterLists, Sidebar, sortLists } from './Sidebar';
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

  it('marks the merged lists, and only those', () => {
    const filtered: SmartPlaylist = { ...rule, rules: [{ id: 'x', field: 'artist', op: 'contains', value: 'a' }] };
    const page = (smart: SmartPlaylist) => [
      renderToStaticMarkup(<Home cards={homeCards([smart], sources, playlists, () => undefined)} tops={{ genres: [], countries: [] }} canCreate onOpen={() => {}} onNew={() => {}} />),
      renderToStaticMarkup(<Sidebar smart={[smart]} sources={sources} selection={{ kind: 'home' }} canCreate onSelect={() => {}} onNew={() => {}} />),
    ];
    const [home, sidebar] = page(rule);
    expect(home).toContain('aria-label="Combinada"');
    expect(home).toContain('>Combinada</span>');
    expect(sidebar).toContain('aria-label="Combinada"');
    for (const html of page(filtered)) expect(html).not.toContain('Combinada');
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

  it('keeps «+ Nueva» and the section titles stuck, without «Inicio»', () => {
    const html = render();
    expect(html).not.toContain('Inicio');
    expect(html).toMatch(/class="sticky -top-3[^"]*">.*\+ Nueva/);
    expect(html.match(/class="sticky top-0 z-\[5\]/g)).toHaveLength(2);
  });

  it('offers «+ Nueva» beside the lists button on a stacked layout, in place of the activity link', () => {
    const html = render();
    expect(html).toMatch(/<div class="flex gap-2 lg:hidden"><button[^>]*>Listas [^]*?<\/button><button class="btn-primary flex-1">\+ Nueva<\/button><\/div>/);
    expect(html).toMatch(/class="sticky [^"]*max-lg:hidden"><button[^>]*>\+ Nueva/);
    expect(html).not.toContain('href="#activity"');
  });

  const search = (initialQuery: string) => renderToStaticMarkup(
    <Sidebar smart={[rule]} sources={sources} selection={null} canCreate onSelect={() => {}} onNew={() => {}} initialQuery={initialQuery} />,
  );

  it('matches names ignoring case and accents', () => {
    const lists = [{ name: 'Canción Animal' }, { name: 'METAL' }, { name: 'Pop' }];
    expect(filterLists(lists, 'cancion')).toEqual([lists[0]]);
    expect(filterLists(lists, ' MÉTAL ')).toEqual([lists[1]]);
    expect(filterLists(lists, '  ')).toBe(lists);
  });

  it('searches both sections, with a button to clear the text', () => {
    const all = search('');
    expect(all).toContain('aria-label="Buscar playlist"');
    expect(all).not.toContain('Borrar búsqueda');
    const found = search('mét');
    expect(found).toContain('>Metal</span>');
    expect(found).not.toContain('>Lista A</span>');
    expect(found).not.toContain('>Canciones que te gustan</span>');
    expect(found).toContain('aria-label="Borrar búsqueda"');
    expect(found).not.toContain('>Listas origen</h2>');
    expect(found).not.toContain('Ninguna playlist coincide');
    expect(search('lista')).toContain('>Lista A</span>');
    expect(search('lista')).not.toContain('>Metal</span>');
  });

  it('says when nothing matches', () => {
    const html = search('zzz');
    expect(html).toContain('Ninguna playlist coincide');
    expect(html).not.toContain('<li');
  });

  it('sticks the stacked buttons under the header, leaving the desktop column alone', () => {
    const html = render();
    expect(html).toMatch(/<nav class="max-lg:contents [^"]*lg:w-64/);
    expect(html).toMatch(/<div class="sticky top-\[var\(--header-h,0px\)\] [^"]*bg-panel[^"]*lg:hidden"><div class="flex gap-2 lg:hidden">/);
    expect(html.match(/max-lg:top-\[calc\(var\(--header-h,0px\)\+4\.25rem\)\]/g)).toHaveLength(2);
  });

  it('puts the trash can over the count, which hides on hover', () => {
    const html = render(() => {});
    expect(html.match(/group-hover:invisible/g)).toHaveLength(2);
    expect(html).toMatch(/data-delete="true" class="absolute /);
    expect(render()).not.toContain('group-hover:invisible');
  });

  it('has its own order control for each section', () => {
    expect(render()).toContain('aria-label="Ordenar playlists inteligentes"');
    expect(render()).toContain('aria-label="Ordenar listas origen"');
  });

  it('sorts by name or by number of songs, unknown counts last', () => {
    const lists = [{ name: 'B', n: 2 }, { name: 'a10' }, { name: 'a2', n: 5 }];
    const names = (order: Parameters<typeof sortLists>[1]) => sortLists<{ name: string; n?: number }>(lists, order, (l) => l.n).map((l) => l.name);
    expect(names('original')).toEqual(['B', 'a10', 'a2']);
    expect(names('az')).toEqual(['a2', 'a10', 'B']);
    expect(names('za')).toEqual(['B', 'a10', 'a2']);
    expect(names('most')).toEqual(['a2', 'B', 'a10']);
    expect(names('least')).toEqual(['B', 'a2', 'a10']);
  });
});

describe('header', () => {
  it('has a home icon that shows when it is the current page', () => {
    const html = renderToStaticMarkup(<HomeButton active onClick={() => {}} />);
    expect(html).toContain('aria-label="Inicio"');
    expect(html).toContain('aria-current="page"');
    expect(renderToStaticMarkup(<HomeButton active={false} onClick={() => {}} />)).not.toContain('aria-current');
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
