import { describe, expect, it, vi } from 'vitest';
import { isList } from '../../server/playlist-definition.js';
import { countryName } from './countries';
import { createDemoLibrary, demoTracks } from './demo';
import { createGenreLookup, type GenreStore } from './genres';
import { describeCriteria } from './labels';
import { matchesRule, ruleNeeds } from './rules';
import type { Rule, Track } from './types';

describe('artist country from MusicBrainz', () => {
  const answer = (artist: object) => vi.fn(async (input: Parameters<typeof fetch>[0]) => Response.json(
    String(input).includes('/url?')
      ? { resource: 'https://open.spotify.com/artist/a', relations: [{ artist: { id: 'm' } }] }
      : { artists: [{ id: 'm', name: 'X', ...artist }] },
  ));
  const x = new Map([['a', 'X']]);

  it.each([
    [{ country: 'AR', area: { 'iso-3166-1-codes': ['UY'] } }, 'AR'],
    [{ area: { 'iso-3166-1-codes': ['UY'] } }, 'UY'],
    [{ area: {} }, ''],
  ])('reads %j as “%s” with the same requests as genres', async (artist, country) => {
    const fetcher = answer(artist);
    expect((await createGenreLookup(fetcher, 0)(x)).get('a')).toEqual({ genres: [], country });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps it between visits, and asks again for artists cached without one', async () => {
    let entries: any = { a: [Date.now(), ['rock']] };
    const store: GenreStore = { load: () => entries, save: (next) => { entries = { ...next }; } };
    const fetcher = answer({ country: 'AR' });
    await createGenreLookup(fetcher, 0, store)(x);
    expect(entries.a.slice(1)).toEqual([[], 'AR']);
    fetcher.mockClear();
    expect((await createGenreLookup(fetcher, 0, store)(x)).get('a')?.country).toBe('AR');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('country rules', () => {
  const track = (...artistCountries: string[]) => ({ artists: ['X'], artistCountries }) as Track;
  const match = (op: Rule['op'], value: string, ...countries: string[]) =>
    matchesRule(track(...countries), { id: 'r', field: 'country', op, value });

  it.each([
    ['AR', 'Argentina'], ['AR', 'argentina'], ['AR', 'AR'], ['AR', 'ar'], ['US', 'Estados Unidos'], ['US', 'United States'],
    ['GB', 'Reino Unido'], ['GB', 'United Kingdom'], ['MX', 'mexico'], ['ES', 'España'],
  ])('matches %s written as “%s”', (code, value) => {
    for (const op of ['is', 'contains'] as const) expect(match(op, value, code)).toBe(true);
    for (const op of ['isNot', 'notContains'] as const) expect(match(op, value, code)).toBe(false);
  });

  it('does not look for a code inside other names', () => {
    expect(match('contains', 'AR', 'DK')).toBe(false);
    expect(match('contains', 'us', 'AU')).toBe(false);
    expect(match('notContains', 'AR', 'DK')).toBe(true);
    expect(match('contains', 'Arg', 'AR')).toBe(true);
  });

  it('matches any credited artist, and negations let unknown countries through', () => {
    expect(match('is', 'Argentina', 'US', 'AR')).toBe(true);
    expect(match('isNot', 'Argentina', 'US', 'AR')).toBe(false);
    expect(match('is', 'Argentina')).toBe(false);
    expect(match('isNot', 'Argentina')).toBe(true);
  });

  it('is a valid saved rule that asks for the lookup and has a summary and demo data', () => {
    const rules: Rule[] = [{ id: 'r', field: 'country', op: 'is', value: 'Argentina' }];
    const list = { id: 's', name: 'n', sourceId: 'liked', match: 'all' as const, sort: 'source' as const, limit: null, rules };
    expect(isList(list)).toBe(true);
    expect(ruleNeeds(rules).country).toBe(true);
    expect(describeCriteria(list)).toBe('País del artista es Argentina');
    expect(countryName('GB')).toBe('Reino Unido');
    expect(countryName('??')).toBe('??');
    expect(demoTracks(createDemoLibrary(), 'liked').every((t) => t.artistCountries?.length === 1)).toBe(true);
  });
});
