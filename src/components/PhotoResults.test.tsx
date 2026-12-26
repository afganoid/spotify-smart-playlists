import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Photo } from '../lib/cover';
import { PhotoResults } from './PhotoResults';

const photos: Photo[] = Array.from({ length: 18 }, (_, i) => ({ url: `u${i}`, title: `t${i}`, page: 'p', by: '', source: 'itunes' }));

describe('photo results', () => {
  it('shows four with the page indicator and the free source filters', () => {
    const html = renderToStaticMarkup(createElement(PhotoResults, { photos, failed: ['openverse'], keys: {}, onSelect() {} }));
    expect(html.match(/<img /g)).toHaveLength(4);
    expect(html).toContain('Página 1 de 5');
    expect(html).toMatch(/disabled="">Anterior/);
    for (const label of ['Todas', 'Openverse', 'iTunes / Tapas', 'Wikimedia', 'No respondió']) expect(html).toContain(label);
    expect(html).not.toContain('Unsplash');
  });

  it('adds the filter of a source with a key', () => {
    const html = renderToStaticMarkup(createElement(PhotoResults, { photos: [], failed: [], keys: { pexels: 'k' }, onSelect() {} }));
    expect(html).toContain('Pexels');
    expect(html).toContain('Sin fotos');
  });
});
