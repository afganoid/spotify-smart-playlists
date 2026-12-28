import { countryNames, isCountryCode } from './countries';
import type { Criteria, LimitUnit, NumberField, Rule, RuleNode, SortKey, TextField, TopRange, Track } from './types';
import { t } from './i18n';

export const isTextField = (field: Rule['field']): field is TextField =>
  field === 'artist' || field === 'genre' || field === 'country' || field === 'title' || field === 'album';

export const TOP_RANGES: Record<TopRange, string> = t.topRanges;

const isTopRange = (value: string): value is TopRange => Object.hasOwn(TOP_RANGES, value);

/** The extra track data a rule set reads. */
export function ruleNeeds(rules: RuleNode[], sort?: SortKey) {
  const leaves = (nodes: RuleNode[]): Rule[] => nodes.flatMap((node) => ('rules' in node ? leaves(node.rules) : [node]));
  const all = leaves(rules);
  const ranges = all.flatMap((r) => (r.field === 'topTracks' && isTopRange(r.value) ? [r.value] : []));
  return {
    genre: all.some((r) => r.field === 'genre'),
    country: all.some((r) => r.field === 'country'),
    ranges: [...new Set(ranges)].sort(),
    playCount: sort === 'playCountDesc' || sort === 'playCountAsc' || all.some((r) => r.field === 'playCount'),
  };
}

export const normalize = (text: string) =>
  text
    .replace(/[‘’´`]/g, "'")
    .replace(/[“”]/g, '"')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Years are four digits and popularity a plain number; durations are "m:ss" or minutes, returned in seconds. */
export function parseNumber(field: NumberField, raw: string | undefined): number | null {
  const text = (raw ?? '').trim().replace(',', '.');
  if (field === 'year') return /^\d{4}(\.0+)?$/.test(text) ? Number(text) : null;
  if (field === 'playCount') return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
  if (field === 'duration') {
    const clock = /^(\d+):([0-5]\d)$/.exec(text);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  }
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return field === 'duration' ? Math.round(Number(text) * 60) : Number(text);
}

/** Track limits are whole numbers; time limits may be fractions, like 1.5 hours. */
export function parseLimit(raw: string, unit: LimitUnit = 'tracks'): number | null {
  const amount = unit === 'tracks' ? Math.floor(Number(raw)) : Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export const isRelativeDateOp = (op: Rule['op']) => op === 'inLast' || op === 'notInLast';

/** YYYY-MM-DD in local time, comparable as a string. */
const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const isDay = (raw: string | undefined) => /^\d{4}-\d{2}-\d{2}$/.test(raw ?? '');

export function isRuleComplete(rule: RuleNode): boolean {
  if ('rules' in rule) return rule.rules.length > 0 && rule.rules.every(isRuleComplete);
  if (rule.field === 'added') {
    if (isRelativeDateOp(rule.op)) return /^[1-9]\d*$/.test(rule.value.trim());
    return isDay(rule.value) && (rule.op !== 'between' || isDay(rule.value2));
  }
  if (rule.field === 'topTracks') return isTopRange(rule.value);
  if (isTextField(rule.field)) return normalize(rule.value) !== '';
  if (parseNumber(rule.field, rule.value) === null) return false;
  return rule.op !== 'between' || parseNumber(rule.field, rule.value2) !== null;
}

/** Drops unfinished rules and the groups left empty, to preview a rule set while it is being typed. */
export const completeRules = (rules: RuleNode[]): RuleNode[] =>
  rules
    .map((rule) => ('rules' in rule ? { ...rule, rules: completeRules(rule.rules) } : rule))
    .filter(isRuleComplete);

/** `value2` is the unit: days (default), weeks or months. */
function cutoff(now: Date, { value, value2 }: Rule): number {
  const date = new Date(now);
  const amount = Number(value);
  if (value2 === 'months') {
    date.setDate(1);
    date.setMonth(date.getMonth() - amount);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(now.getDate(), lastDay));
  } else date.setDate(date.getDate() - amount * (value2 === 'weeks' ? 7 : 1));
  return date.getTime();
}

function compare<T extends number | string>(actual: T, op: Rule['op'], value: T, other: T): boolean {
  switch (op) {
    case 'equals':
      return actual === value;
    case 'isNot':
      return actual !== value;
    case 'before':
      return actual < value;
    case 'after':
      return actual > value;
    case 'between':
      return value <= other ? actual >= value && actual <= other : actual >= other && actual <= value;
    default:
      return false;
  }
}

export function matchesRule(track: Track, rule: RuleNode, now = new Date()): boolean {
  if (!isRuleComplete(rule)) return false;
  if ('rules' in rule) {
    const test = (child: RuleNode) => matchesRule(track, child, now);
    return rule.match === 'all' ? rule.rules.every(test) : rule.rules.some(test);
  }
  if (rule.field === 'added') {
    if (!track.addedAt) return false;
    const added = new Date(track.addedAt);
    if (isRelativeDateOp(rule.op)) return (added.getTime() >= cutoff(now, rule)) === (rule.op === 'inLast');
    return compare(day(added), rule.op, rule.value, rule.value2 ?? '');
  }
  if (rule.field === 'topTracks') {
    return Boolean(track.topRanges?.includes(rule.value as TopRange)) === (rule.op === 'is');
  }
  if (isTextField(rule.field)) {
    const needle = normalize(rule.value);
    // A code names one country, so it is only compared whole.
    const code = rule.field === 'country' && isCountryCode(needle);
    const op = code && (rule.op === 'contains' || rule.op === 'startsWith' || rule.op === 'endsWith') ? 'is'
      : code && rule.op === 'notContains' ? 'isNot'
        : rule.op;
    const values = (
      rule.field === 'country'
        ? (track.artistCountries ?? []).flatMap(code ? (c) => [c] : countryNames)
        : rule.field === 'artist'
        ? track.artists
        : rule.field === 'genre'
          ? track.genres ?? []
          : [rule.field === 'title' ? track.title : track.album]
    ).map(normalize);
    switch (op) {
      case 'contains':
        return values.some((v) => v.includes(needle));
      case 'notContains':
        return !values.some((v) => v.includes(needle));
      case 'is':
        return values.includes(needle);
      case 'isNot':
        return !values.includes(needle);
      case 'startsWith':
        return values.some((v) => v.startsWith(needle));
      case 'endsWith':
        return values.some((v) => v.endsWith(needle));
      default:
        return false;
    }
  }

  const actual =
    rule.field === 'year'
      ? track.year
      : rule.field === 'popularity'
        ? track.popularity
        : rule.field === 'playCount'
          ? (track.playCount ?? 0)
          : Math.floor(track.durationMs / 1000);
  if (actual === null) return false;
  const value = parseNumber(rule.field, rule.value)!;
  return compare(actual, rule.op, value, parseNumber(rule.field, rule.value2) ?? value);
}

const addedTime = (track: Track) => (track.addedAt ? Date.parse(track.addedAt) : null);

/** FNV-1a: a shuffle that stays put between syncs, so random playlists don't change every 30 seconds. */
const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

const comparators: Record<Exclude<SortKey, 'source' | 'random'>, (a: Track, b: Track) => number> = {
  yearAsc: (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity),
  yearDesc: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity),
  addedDesc: (a, b) => (addedTime(b) ?? 0) - (addedTime(a) ?? 0),
  addedAsc: (a, b) => (addedTime(a) ?? Number.MAX_SAFE_INTEGER) - (addedTime(b) ?? Number.MAX_SAFE_INTEGER),
  title: (a, b) => a.title.localeCompare(b.title, 'es'),
  artist: (a, b) => (a.artists[0] ?? '').localeCompare(b.artists[0] ?? '', 'es'),
  album: (a, b) => a.album.localeCompare(b.album, 'es'),
  popularity: (a, b) => (b.popularity ?? -1) - (a.popularity ?? -1),
  playCountDesc: (a, b) => (b.playCount ?? 0) - (a.playCount ?? 0),
  playCountAsc: (a, b) => (a.playCount ?? 0) - (b.playCount ?? 0),
  duration: (a, b) => a.durationMs - b.durationMs,
  durationDesc: (a, b) => b.durationMs - a.durationMs,
};

/** Keeps tracks in order until the next one would go over the limit. */
function applyLimit(tracks: Track[], limit: number, unit: Criteria['limitUnit']): Track[] {
  if (!unit || unit === 'tracks') return tracks.slice(0, limit);
  let left = limit * (unit === 'hours' ? 3_600_000 : 60_000);
  const end = tracks.findIndex((track) => (left -= track.durationMs) < 0);
  return end === -1 ? tracks : tracks.slice(0, end);
}

/** A track listed twice counts once, in its first position, with its latest date added. */
export function uniqueTracks(tracks: Track[]): Track[] {
  const unique = new Map<string, Track>();
  for (const track of tracks) {
    const kept = unique.get(track.uri);
    if (!kept || (addedTime(track) ?? 0) > (addedTime(kept) ?? 0)) unique.set(track.uri, track);
  }
  return [...unique.values()];
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

const REMASTER = /^(re)?master(ed|izado|izada|izacion)?$/;
/** Words that say which release a recording comes from, not how it was played. */
const RELEASE = /^(deluxe|single|album|radio|bonus|mono|stereo|anniversary|expanded)$/;
const FILLER = /^(version|edit|edition|edicion|track|digital|digitally|super|special|the|and|\d{4}|\d+(st|nd|rd|th))$/;

/** What a title suffix such as “(Live, 2011 Remaster)” says about the performance: here, “live”. */
function performance(suffix: string) {
  const words = plain(suffix).split(' ');
  const release = (word: string) => REMASTER.test(word) || RELEASE.test(word);
  if (words.some(release) && words.every((word) => release(word) || FILLER.test(word))) return '';
  if (!words.some((word) => REMASTER.test(word))) return words.join(' ');
  return words.filter((word) => !REMASTER.test(word) && !/^(\d{4}|digital|digitally)$/.test(word)).join(' ');
}

/** The same for two releases of a recording by an artist, and different for a live, acoustic, demo or remix one. */
export function songKey({ uri, title, artists }: Track): string {
  const suffixes: string[] = [];
  const bracketless = title.replace(/[([]([^()[\]]*)[)\]]/g, (_, inside: string) => (suffixes.push(inside), ' '));
  const [name, ...dashed] = bracketless.split(/\s+[-–—]\s+/);
  const artist = plain(artists[0] ?? '') || artists[0]?.trim();
  const song = plain(name) || title.trim();
  if (!song || !artist) return uri;
  return JSON.stringify([artist, song, ...[...dashed, ...suffixes].map(performance).filter(Boolean).sort()]);
}

/** One copy of each song: the first one, with the latest date any of them was added. */
function uniqueSongs(tracks: Track[]): Track[] {
  const unique = new Map<string, Track>();
  for (const track of tracks) {
    const key = songKey(track);
    const kept = unique.get(key);
    if (!kept) unique.set(key, track);
    else if ((addedTime(track) ?? 0) > (addedTime(kept) ?? 0)) unique.set(key, { ...kept, addedAt: track.addedAt });
  }
  return [...unique.values()];
}

/** Sorts in place. Ties, and the source order, stay as they came. */
export function sortTracks(tracks: Track[], sort: SortKey, id = '') {
  if (sort === 'random') tracks.sort((a, b) => hash(id + a.uri) - hash(id + b.uri));
  else if (sort !== 'source') tracks.sort(comparators[sort]);
  return tracks;
}

export function evaluate(
  tracks: Track[],
  { id = '', match, rules, sort, limit, limitUnit }: Criteria & { id?: string },
  now = new Date(),
): Track[] {
  if (rules.length === 0) return [];
  // Songs are merged after matching: a compilation's copy may fail a year or album rule that the original passes.
  const matched = uniqueSongs(
    uniqueTracks(tracks).filter((track) => {
      const test = (rule: RuleNode) => matchesRule(track, rule, now);
      return match === 'all' ? rules.every(test) : rules.some(test);
    }),
  );
  sortTracks(matched, sort, id);
  return limit && limit > 0 ? applyLimit(matched, limit, limitUnit) : matched;
}
