import { SpotifyError } from './errors';
import { evaluate, isRuleComplete, songKey, sortTracks, uniqueTracks } from './rules';
import { sourceIds, type LogEntry, type MusicProvider, type PlaylistInfo, type SmartPlaylist, type Track, type WritePlan } from './types';
import { t } from './i18n';

/** Decides the cheapest write that turns `current` into `desired` (both lists of track URIs). */
export function planSync(current: string[], desired: string[]): WritePlan {
  const wanted = new Set(desired);
  const present = new Set(current);
  const added = desired.filter((uri) => !present.has(uri));
  const removed = [...present].filter((uri) => !wanted.has(uri));
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((uri, i) => uri === b[i]);

  if (same(current, desired)) return { strategy: 'none', added, removed };
  const afterIncremental = [...current.filter((uri) => wanted.has(uri)), ...added];
  const incremental = present.size === current.length && same(afterIncremental, desired);
  return { strategy: incremental ? 'incremental' : 'replace', added, removed };
}

/** The tracks of all the lists together. Any of them failing fails the lot: a partial read would remove tracks. */
export async function readSources(provider: MusicProvider, ids: string[], force?: boolean): Promise<Track[]> {
  const lists: Track[][] = [];
  for (const id of ids) lists.push(await provider.getTracks(id, force));
  return uniqueTracks(lists.flat());
}

/** The tracks whose song `held` doesn't have yet, under any release. */
function lacking(held: Track[], tracks: Track[]) {
  const uris = new Set(held.map((t) => t.uri));
  const songs = new Set(held.map(songKey));
  return tracks.filter((t) => !uris.has(t.uri) && !songs.has(songKey(t)));
}

/**
 * The date each track was added to a source list. The playlist's own dates can't order it: rewriting resets them,
 * so tracks no source has keep their order, at the end.
 */
function datedBy(source: Track[], tracks: Track[]) {
  const byUri = new Map(source.map((t) => [t.uri, t.addedAt]));
  const bySong = new Map(source.map((t) => [songKey(t), t.addedAt]));
  return tracks.map((t) => ({ ...t, addedAt: byUri.get(t.uri) ?? bySong.get(songKey(t)) }));
}

/** Whether `playlistId` is `other`, or is filled from it through any chain of rules. */
export function readsFrom(lists: SmartPlaylist[], playlistId: string, other: string, seen = new Set<string>()): boolean {
  if (playlistId === other) return true;
  if (seen.has(playlistId)) return false;
  seen.add(playlistId);
  return lists.some((list) => list.targetId === playlistId && sourceIds(list).some((id) => readsFrom(lists, id, other, seen)));
}

/** A rule goes after those filling the lists it reads, so that one round carries a new track all the way. */
function inOrder(lists: SmartPlaylist[]) {
  const ordered = new Set<SmartPlaylist>();
  const visited = new Set<SmartPlaylist>();
  const visit = (list: SmartPlaylist) => {
    if (visited.has(list)) return;
    visited.add(list);
    const read = sourceIds(list);
    lists.filter((other) => other.targetId && read.includes(other.targetId)).forEach(visit);
    ordered.add(list);
  };
  lists.forEach(visit);
  return [...ordered];
}

export type SyncPatch = Partial<Pick<SmartPlaylist, 'targetId' | 'lastSync' | 'trackCount' | 'error'>>;

export interface SyncHooks {
  /** Called as soon as there is something to persist, so a later failure can't lose a new targetId. */
  patch(id: string, patch: SyncPatch): void;
  log(entry: Omit<LogEntry, 'id' | 'at'>): void;
}

const describe = (plan: WritePlan, others: number) => {
  const parts = [];
  if (plan.added.length) parts.push(t.log.added(plan.added.length));
  const removed = plan.removed.length + others;
  if (removed) parts.push(t.log.removed(removed));
  return parts.join(', ') || t.log.reordered;
};

async function syncOne(
  provider: MusicProvider,
  list: SmartPlaylist,
  playlists: Map<string, PlaylistInfo>,
  hooks: SyncHooks,
  force: boolean,
) {
  // A limited playlist list is incomplete: not being in it doesn't mean a playlist is gone.
  const partial = Boolean(provider.playlistLimit?.());
  const fresh = force || partial;
  if (!partial && !sourceIds(list).every((id) => playlists.has(id))) {
    throw new Error(t.errors.sourceGone);
  }
  if (list.targetId && sourceIds(list).includes(list.targetId)) {
    throw new Error(t.errors.selfSource);
  }
  if (list.rules.length === 0 || !list.rules.every(isRuleComplete)) {
    throw new Error(t.errors.incompleteRules);
  }
  const target = list.targetId ? playlists.get(list.targetId) : undefined;
  if (!partial && list.targetId && !target) {
    throw new Error(t.errors.targetGone);
  }

  const source = await readSources(provider, sourceIds(list), fresh);
  // A failed lookup must stop here: matching without the data would empty the playlist.
  let desired = evaluate(provider.enrich ? await provider.enrich(source, list.rules, list.sort) : source, list);
  let { targetId } = list;
  let current: string[] = [];
  let held: Track[] = [];
  let others = 0;
  const created = !targetId;

  if (!targetId) {
    const target = await provider.createPlaylist(list.name);
    targetId = target.id;
    playlists.set(target.id, target);
    hooks.patch(list.id, { targetId });
  } else {
    if (target && target.name !== list.name) {
      await provider.renamePlaylist(targetId, list.name);
      playlists.set(targetId, { ...target, name: list.name });
    }
    held = await provider.getTracks(targetId, fresh);
    // Appending what a stale copy lacks would list a track twice.
    if (list.keepExistingTracks && !fresh && lacking(held, desired).length) held = await provider.getTracks(targetId, true);
    current = held.map((t) => t.uri);
    others = provider.otherItems?.(targetId) ?? 0;
  }

  const append = list.keepExistingTracks && !created;
  const onlyAppends = () => current.every((uri, i) => desired[i]?.uri === uri);
  if (append) {
    const matches = desired;
    const combine = async () => {
      const all = [...held, ...lacking(held, matches)];
      // Reordering rewrites the playlist, which would drop whatever in it isn't a track.
      if (list.sort === 'source' || others) return all;
      const known = provider.enrich ? await provider.enrich(all, [], list.sort) : all;
      const added = list.sort === 'addedAsc' || list.sort === 'addedDesc';
      return sortTracks(added ? datedBy(source, known) : [...known], list.sort, list.id);
    };
    desired = await combine();
    // Nor may a stale copy be written over what has been added since.
    if (!fresh && !onlyAppends()) {
      held = await provider.getTracks(targetId, true);
      current = held.map((t) => t.uri);
      others = provider.otherItems?.(targetId) ?? 0;
      desired = await combine();
    }
  }
  const plan = planSync(current, desired.map((t) => t.uri));
  // Items that aren't tracks can only be removed by replacing the whole playlist.
  if (others && !append) plan.strategy = 'replace';
  // A list that already repeats a track reads as needing a rewrite even when appending is enough.
  if (append) plan.strategy = !onlyAppends() ? 'replace' : plan.added.length ? 'incremental' : 'none';
  if (plan.strategy !== 'none') await provider.writePlaylist(targetId, plan, desired);

  const written = playlists.get(targetId);
  if (written) playlists.set(targetId, { ...written, total: desired.length });
  hooks.patch(list.id, { lastSync: new Date().toISOString(), trackCount: desired.length, error: undefined });
  if (created) {
    hooks.log({ listId: list.id, playlistName: list.name, kind: 'created', message: t.log.created(desired.length) });
  } else if (plan.strategy !== 'none') {
    hooks.log({ listId: list.id, playlistName: list.name, kind: 'updated', message: describe(plan, others) });
  }
}

export async function syncAll(
  provider: MusicProvider,
  lists: SmartPlaylist[],
  hooks: SyncHooks,
  force = false,
): Promise<PlaylistInfo[]> {
  const playlists = new Map((await provider.listPlaylists(force)).map((playlist) => [playlist.id, playlist]));
  for (const list of inOrder(lists)) {
    try {
      await syncOne(provider, list, playlists, hooks, force);
    } catch (error) {
      if (error instanceof SpotifyError && (error.code === 'rate_limited' || error.code === 'auth_expired' || error.code === 'invalid_client')) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (message !== list.error) hooks.log({ listId: list.id, playlistName: list.name, kind: 'error', message });
      hooks.patch(list.id, { error: message });
    }
  }
  return [...playlists.values()];
}
