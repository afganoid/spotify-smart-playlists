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
    expect(render('gone')).toMatch(/role="combobox"[^>]*aria-invalid="true"[^>]*placeholder="Elige una lista"[^>]*value=""/);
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
    expect(html().match(/role="combobox"/g)).toHaveLength(1);
    expect(html()).toContain('value="Lista a (1)"');
    expect(html()).toContain('+ Agregar lista origen');
    expect(html()).not.toContain('Quitar lista origen');
    expect(html(undefined, sources.slice(0, 1))).not.toContain('+ Agregar lista origen');
  });

  it('stops at ten, disables the lists already chosen and lets extras be removed', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, name: `Lista ${i}`, total: 1 }));
    const pick = (count: number) =>
      html(many.slice(1, count).map((s) => s.id), [{ id: 'a', name: 'Lista a', total: 1 }, ...many.slice(1)]);
    expect(pick(9)).toContain('+ Agregar lista origen');
    const full = pick(10);
    expect(full.match(/role="combobox"/g)).toHaveLength(10);
    expect(full).not.toContain('+ Agregar lista origen');
    expect(full).toContain('aria-label="Quitar lista origen 10"');
    // Each selector offers its own list and not the ones taken by the other nine.
    const off = (id: string) => full.match(new RegExp(`data-value="${id}" aria-selected="false" aria-disabled="true"`, 'g'));
    expect(off('s1')).toHaveLength(9);
    expect(full.match(/data-value="s1" aria-selected="true" class/g)).toHaveLength(1);
    expect(off('s10')).toBeNull();
  });

  it('asks for a new list when an extra one disappeared', () => {
    const missing = html(['gone']);
    expect(missing).toMatch(/aria-invalid="true"[^>]*placeholder="Elige una lista"[^>]*value=""/);
    expect(missing).toContain('Elige una lista origen para guardarla.');
  });
});

describe('RuleBuilder without rules', () => {
  it('can be saved, and says that every track is included', () => {
    const html = render(LIKED_ID, { rules: [] });
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(html).toContain('Combinar listas sin reglas (incluir todos los temas)');
    expect(html).toContain('Se combinan todos los temas');
    expect(html).not.toContain('aria-label="Combinar reglas"');
    expect(html).toMatch(/<button class="btn-primary">/);
    expect(html).not.toContain('+ Agregar regla');
  });

  it('starts unticked, with the rules on show', () => {
    const html = render(LIKED_ID);
    expect(html).toContain('Combinar listas sin reglas');
    expect(html).not.toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(html).toContain('+ Agregar regla');
  });

  it('lets the last rule be removed, but not a group be left with none', () => {
    const rule = { id: 'r', field: 'artist', op: 'contains', value: '' } as const;
    const remove = /<button type="button" class="btn max-sm:shrink-0"[^>]*>/g;
    expect(render(LIKED_ID, { rules: [rule] }).match(remove)![0]).not.toContain('disabled');
    expect(render(LIKED_ID, { rules: [{ id: 'g', match: 'any', rules: [rule] }] }).match(remove)![0]).toContain('disabled');
  });
});

describe('RuleBuilder on an existing playlist', () => {
  const sources = [LIKED_ID, 'mine', 'fed'].map((id) => ({ id, name: `Lista ${id}`, total: 1 }));
  const fed = { ...createDemoData().smartPlaylists[0], id: 'other', sourceId: 'mine', targetId: 'fed' };
  const html = (props: Partial<Parameters<typeof RuleBuilder>[0]>) =>
    renderToStaticMarkup(
      <RuleBuilder
        sources={sources}
        targets={sources.slice(1)}
        smart={[fed]}
        provider={createDemoProvider(createDemoLibrary, () => {})}
        revision={0}
        withPopularity={false}
        onSave={() => {}}
        onCancel={() => {}}
        {...props}
      />,
    );

  it('keeps its tracks and its cover by default, and does not offer lists it feeds', () => {
    const page = html({ attach: sources[1] });
    expect(page).toContain('value="Lista mine"');
    expect(page).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(page).toContain('Mantener los temas que ya tiene (solo agregar nuevos)');
    expect(page).toMatch(/aria-pressed="true"[^>]*>Portada actual/);
    const source = /<ul[^>]*role="listbox" aria-label="Lista origen"[^>]*>(.*?)<\/ul>/.exec(page)![1];
    expect(source).toContain('data-value="liked"');
    expect(source).not.toContain('data-value="mine"');
    expect(source).not.toContain('data-value="fed"');
  });

  it('creates a new playlist unless a target is picked, and lets smart lists be sources', () => {
    const page = html({});
    expect(page).toContain('Crear una playlist nueva');
    expect(page).not.toContain('Mantener los temas');
    expect(page).not.toContain('Portada actual');
    expect(/<ul[^>]*role="listbox" aria-label="Lista origen"[^>]*>(.*?)<\/ul>/.exec(page)![1]).toContain('data-value="fed"');
  });

  it('offers to keep tracks on a new playlist only when combining, unticked', () => {
    const merged = { ...fed, id: 'n', sourceId: LIKED_ID, targetId: undefined, rules: [] };
    const page = html({ initial: merged });
    expect(page).toMatch(/<input type="checkbox" class="mt-1"\/>Mantener los temas/);
    expect(page).toContain('La playlist copia a las listas origen');
    expect(page).toContain('aria-label="¿Qué hace mantener los temas?"');
    expect(page).toMatch(/role="tooltip"[^>]*>Lo que ya está en esta playlist se queda/);
    expect(page).not.toContain('El nombre de arriba');
    expect(page).not.toContain('Portada actual');
    expect(html({ initial: { ...merged, keepExistingTracks: true } })).toContain('lo que se saque de ellas queda');
    expect(html({ initial: { ...merged, rules: fed.rules } })).not.toMatch(/Mantener los temas|role="tooltip"/);
  });

  it('warns when the playlist is going to be mirrored', () => {
    const page = html({ initial: { ...fed, id: 's', sourceId: LIKED_ID, targetId: 'mine', keepExistingTracks: false } });
    expect(page).toContain('Se quitarán de la playlist');
    expect(page).not.toContain('Destino');
  });
});

describe('RuleBuilder with a country rule', () => {
  it('offers the field, suggests how to write it and says where it comes from', () => {
    const initial = { ...createDemoData().smartPlaylists[0], rules: [{ id: 'r', field: 'country' as const, op: 'is' as const, value: '' }] };
    const page = renderToStaticMarkup(
      <RuleBuilder initial={initial} sources={[]} provider={createDemoProvider(createDemoLibrary, () => {})} revision={0}
        withPopularity={false} onSave={() => {}} onCancel={() => {}} />,
    );
    expect(page).toContain('<option value="country" selected="">País del artista</option>');
    expect(page).toContain('placeholder="Argentina, Estados Unidos, AR…"');
    expect(page).toContain('El país sale de MusicBrainz');
  });
});
