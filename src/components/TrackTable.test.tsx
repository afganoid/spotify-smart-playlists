import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MusicProvider, Track } from '../lib/types';
import { nextSort, sortRows, TrackTable } from './TrackTable';

const track: Track = {
  id: 'a', uri: 'spotify:track:a', title: 'A', artists: ['X'], album: 'Y', year: 1990, durationMs: 1000, popularity: null,
};
const render = (patch: Partial<Track>, provider?: MusicProvider) =>
  renderToStaticMarkup(<TrackTable tracks={[{ ...track, ...patch }]} provider={provider} withPopularity={false} />);

describe('TrackTable genre column', () => {
  it('shows two genres, with all of them in the tooltip, and no top tracks column', () => {
    const html = render({ genres: ['metal', 'thrash metal', 'rock'] });
    expect(html).toContain('title="Ordenar por género">Género');
    expect(html).not.toContain('más escuchados');
    expect(html).toContain('<span class="sm:line-clamp-2" title="metal, thrash metal, rock">metal, thrash metal</span>');
  });

  it('shows a dash for what is not known and dots while it is being looked up', () => {
    const cells = (html: string) => [...html.matchAll(/<\/span>(—|…)<\/td>/g)].map((m) => m[1]);
    expect(cells(render({ genres: [] }))).toEqual(['—', '—']);
    expect(cells(render({}))).toEqual(['—', '—']);
    const pending = () => new Promise<Track[]>(() => {});
    expect(cells(render({}, { withGenres: pending } as unknown as MusicProvider))).toEqual(['…', '…']);
  });
});

describe('TrackTable country column', () => {
  it('sits next to the genre, with Spanish names and all of them in the tooltip', () => {
    const html = render({ artistCountries: ['AR', 'GB', 'US'] });
    expect(html).toMatch(/>Género<\/span>.*?<\/th><th[^>]*><span class="sm:hidden">País</);
    expect(html).toContain('País: </span><span class="sm:line-clamp-2" title="Argentina, Reino Unido, Estados Unidos">Argentina, Reino Unido</span></td>');
  });

  it('shows a dash when the country is unknown, even while a lookup is available', () => {
    const pending = () => new Promise<Track[]>(() => {});
    const html = render({ genres: ['rock'], artistCountries: [] }, { withGenres: pending } as unknown as MusicProvider);
    expect(html).toContain('País: </span>—</td>');
  });
});

describe('TrackTable play counts', () => {
  it('shows the column, responsive label, and zero when no plays are recorded', () => {
    expect(render({ playCount: 4 })).toContain('title="Ordenar por reproducciones"><abbr title="Reproducciones">Rep.</abbr>');
    expect(render({ playCount: 4 })).toContain('Reproducciones: </span>4</td>');
    expect(render({})).toContain('Reproducciones: </span>0</td>');
  });

  it('uses the current account counts ahead of previously enriched tracks', () => {
    const html = renderToStaticMarkup(
      <TrackTable tracks={[{ ...track, playCount: 4 }]} playCounts={{ [track.uri]: 5 }} withPopularity={false} />,
    );
    expect(html).toContain('Reproducciones: </span>5</td>');
  });
});

describe('TrackTable compact rows', () => {
  it('clamps long texts to two lines, with the whole text in the tooltip', () => {
    const long = 'A very long name '.repeat(12).trim();
    const html = render({ title: long, album: `${long} album`, artists: [long, 'Y'] });
    for (const text of [long, `${long} album`, `${long}, Y`]) {
      expect(html).toContain(`<div class="sm:line-clamp-2" title="${text}">${text}</div>`);
    }
  });

  it('keeps the play count column as narrow as its content', () => {
    const html = render({});
    expect(html).toMatch(/<th [^>]*class="py-2 font-semibold w-px px-2"><span class="sm:hidden">Reproducciones</);
    expect(html).toMatch(/<td [^>]*sm:w-px sm:px-2[^>]*><span [^>]*>Reproducciones: <\/span>0<\/td>/);
  });
});

describe('TrackTable sorting', () => {
  it('cycles ascending, descending and original, and «#» goes straight back', () => {
    const asc = nextSort(null, 'year');
    expect(asc).toEqual({ column: 'year', direction: 'asc' });
    const desc = nextSort(asc, 'year');
    expect(desc).toEqual({ column: 'year', direction: 'desc' });
    expect(nextSort(desc, 'year')).toBeNull();
    expect(nextSort(desc, 'title')).toEqual({ column: 'title', direction: 'asc' });
    expect(nextSort(desc, 'number')).toBeNull();
  });

  it('compares text as Spanish does, ignoring case and accents', () => {
    const words = ['zeta', 'Ñu', 'nube', 'ábaco', 'Abeja', 'oso'];
    expect(sortRows(words, 'asc', (w) => w)).toEqual(['ábaco', 'Abeja', 'nube', 'Ñu', 'oso', 'zeta']);
  });

  it('compares numbers as numbers and keeps unknown values last in both directions', () => {
    const rows = [9, undefined, 100, null, 0].map((n) => ({ n }));
    const sorted = (direction: 'asc' | 'desc') => sortRows(rows, direction, (r) => r.n).map((r) => r.n);
    expect(sorted('asc')).toEqual([0, 9, 100, undefined, null]);
    expect(sorted('desc')).toEqual([100, 9, 0, undefined, null]);
    expect(sortRows(['b', '', 'a'], 'desc', (w) => w)).toEqual(['b', 'a', '']);
  });

  it('offers every column shown, in the headers and on phones, starting unsorted', () => {
    const html = render({});
    for (const column of ['título', 'artista', 'álbum', 'año', 'duración', 'género', 'país', 'reproducciones']) {
      expect(html).toContain(`title="Ordenar por ${column}"`);
    }
    expect(html).not.toContain('Ordenar por popularidad');
    expect(html).toContain('aria-label="Ordenar temas por"');
    expect(html).not.toContain('aria-sort');
  });
});
