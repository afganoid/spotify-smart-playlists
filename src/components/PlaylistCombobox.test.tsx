import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { activeId, CLOSED, comboKey, matching, PlaylistCombobox, type ComboState } from './PlaylistCombobox';

const options = ['Rock Nacional', 'Canción Animal', 'Pop', 'Cancionero'].map((name, i) => ({ id: `p${i}`, name, total: i }));
const open: ComboState = { ...CLOSED, open: true };
const press = (key: string, state: ComboState, disabled: string[] = [], value = 'p0') => comboKey(key, state, options, value, disabled);

describe('PlaylistCombobox', () => {
  it('filters by name ignoring case and accents, and shows everything before typing', () => {
    const names = (query: string | null) => matching(options, query).map((o) => o.name);
    expect(names('CANCION')).toEqual(['Canción Animal', 'Cancionero']);
    expect(names('ción an')).toEqual(['Canción Animal']);
    expect(names(null)).toHaveLength(4);
    expect(names('zzz')).toEqual([]);
  });

  it('opens with the arrows or Enter, highlighting the chosen list', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter']) expect(press(key, CLOSED)).toEqual({ state: open });
    expect(activeId(open, options, 'p2', [])).toBe('p2');
  });

  it('moves over the pickable options without wrapping, and picks with Enter', () => {
    const down = press('ArrowDown', open, ['p1'])!.state;
    expect(down.active).toBe('p2');
    expect(press('ArrowUp', down, ['p1'])!.state.active).toBe('p0');
    expect(press('ArrowUp', open, ['p1'])!.state.active).toBe('p0');
    expect(press('Enter', down, ['p1'])).toEqual({ state: CLOSED, pick: 'p2' });
  });

  it('picks the first pickable match of what was typed', () => {
    const typed = { ...open, query: 'cancion' };
    expect(press('Enter', typed)!.pick).toBe('p1');
    expect(press('Enter', typed, ['p1'])!.pick).toBe('p3');
  });

  it('stays open without picking when nothing matches, and closes with Escape', () => {
    const typed = { ...open, query: 'zzz' };
    expect(press('Enter', typed)).toEqual({ state: typed });
    expect(press('Escape', typed)).toEqual({ state: CLOSED });
    expect(press('Escape', CLOSED)).toBeUndefined();
    expect(press('a', open)).toBeUndefined();
  });

  it('shows the chosen list and keeps the options hidden until opened', () => {
    const html = renderToStaticMarkup(<PlaylistCombobox label="Lista origen" value="p1" options={options} disabled={['p2']} onChange={() => {}} />);
    expect(html).toContain('value="Canción Animal (1)"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/hidden=""[^>]*><ul[^>]*role="listbox"/);
    expect(html).toMatch(/data-value="p2" aria-selected="false" aria-disabled="true"/);
  });
});
