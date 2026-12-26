import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDemoData, createDemoLibrary, createDemoProvider } from '../lib/demo';
import { LIKED_ID, type SmartPlaylist } from '../lib/types';
import { RuleBuilder } from './RuleBuilder';

const render = (sourceId: string, patch: Partial<SmartPlaylist> = {}) =>
  renderToStaticMarkup(
    <RuleBuilder
      initial={{ ...createDemoData().smartPlaylists[0], sourceId, ...patch }}
      sources={[{ id: LIKED_ID, name: 'Canciones que te gustan', total: 1 }]}
      provider={createDemoProvider(createDemoLibrary, () => {})}
      paused={false}
      onLoadError={() => {}}
      revision={0}
      withPopularity={false}
      onSave={() => {}}
      onCancel={() => {}}
    />,
  );

describe('RuleBuilder source', () => {
  it('asks for a new source when the saved one disappeared, even with a single option left', () => {
    expect(render('gone')).toMatch(/<option value="gone" disabled="" selected="">Elige una lista/);
    expect(render('gone')).toContain('Elige una lista origen para guardarla.');
  });

  it('shows no placeholder while the source exists', () => {
    expect(render(LIKED_ID)).not.toContain('Elige una lista');
  });
});

describe('RuleBuilder limit', () => {
  it('blocks saving a non-positive limit instead of treating it as unlimited', () => {
    for (const limitUnit of ['tracks', 'minutes', 'hours'] as const) {
      for (const limit of [0, -1]) {
        const html = render(LIKED_ID, { limit, limitUnit });
        expect(html).toContain('El límite debe ser');
        expect(html).toMatch(/<button class="btn-primary" disabled="">/);
      }
    }
  });

  it('allows an empty or positive limit', () => {
    expect(render(LIKED_ID, { limit: null })).not.toContain('El límite debe ser');
    expect(render(LIKED_ID, { limit: 1.5, limitUnit: 'hours' })).not.toContain('El límite debe ser');
  });
});

describe('RuleBuilder top tracks', () => {
  it('offers the three periods instead of free text', () => {
    const html = render(LIKED_ID, { rules: [{ id: 'r', field: 'topTracks', op: 'is', value: 'medium_term' }] });
    expect(html).toContain('<option value="medium_term" selected="">Últimos 6 meses</option>');
    expect(html).toContain('Últimas 4 semanas');
    expect(html).toContain('De siempre');
  });
});

describe('RuleBuilder several sources', () => {
  const sources = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: `Lista ${id}`, total: 1 }));
  const html = (extraSourceIds?: string[], available = sources) =>
    renderToStaticMarkup(
      <RuleBuilder
        initial={{ ...createDemoData().smartPlaylists[0], sourceId: 'a', extraSourceIds }}
        sources={available}
        provider={createDemoProvider(createDemoLibrary, () => {})}
        revision={0}
        withPopularity={false}
        onSave={() => {}}
        onCancel={() => {}}
      />,
    );

  it('starts with one selector and offers adding another', () => {
    expect(html().match(/<option value="a"/g)).toHaveLength(1);
    expect(html()).toContain('+ Agregar lista origen');
    expect(html()).not.toContain('Quitar lista origen');
    expect(html(undefined, sources.slice(0, 1))).not.toContain('+ Agregar lista origen');
  });

  it('stops at three, disables the lists already chosen and lets extras be removed', () => {
    const full = html(['b', 'c']);
    expect(full).not.toContain('+ Agregar lista origen');
    expect(full).toContain('aria-label="Quitar lista origen 2"');
    expect(full).toContain('aria-label="Quitar lista origen 3"');
    expect(full).toContain('<option value="b" disabled="">');
    expect(full).toContain('<option value="b" selected="">');
    expect(full).not.toContain('<option value="d" disabled="">');
  });

  it('asks for a new list when an extra one disappeared', () => {
    const missing = html(['gone']);
    expect(missing).toContain('<option value="gone" disabled="" selected="">Elige una lista');
    expect(missing).toContain('Elige una lista origen para guardarla.');
  });
});
