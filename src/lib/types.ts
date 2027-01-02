export interface Track {
  id: string;
  uri: string;
  title: string;
  artists: string[];
  album: string;
  year: number | null;
  durationMs: number;
  /** 0-100. Only the demo catalog has it: Spotify's Personal tier does not return it. */
  popularity: number | null;
  playCount?: number;
  albumImageUrl?: string;
  /** ISO date the track was added to the list it was read from. */
  addedAt?: string | null;
  /** Same order as `artists`. */
  artistIds?: string[];
  genres?: string[];
  /** ISO codes of the countries of its artists. */
  artistCountries?: string[];
  /** The "top tracks" periods the track belongs to. */
  topRanges?: TopRange[];
}

export type TextField = 'artist' | 'genre' | 'country' | 'title' | 'album';
export type TopRange = 'short_term' | 'medium_term' | 'long_term';
export type NumberField = 'year' | 'duration' | 'popularity' | 'playCount';
export type TextOp = 'contains' | 'notContains' | 'is' | 'isNot' | 'startsWith' | 'endsWith';
export type NumberOp = 'equals' | 'isNot' | 'before' | 'after' | 'between';
export type DateOp = NumberOp | 'inLast' | 'notInLast';

export interface Rule {
  id: string;
  field: TextField | NumberField | 'added' | 'topTracks';
  op: TextOp | DateOp;
  value: string;
  value2?: string;
}

export interface RuleGroup {
  id: string;
  match: 'all' | 'any';
  rules: RuleNode[];
}

export type RuleNode = Rule | RuleGroup;

export type SortKey =
  | 'source'
  | 'yearAsc'
  | 'yearDesc'
  | 'addedDesc'
  | 'addedAsc'
  | 'title'
  | 'artist'
  | 'album'
  | 'popularity'
  | 'playCountDesc'
  | 'playCountAsc'
  | 'duration'
  | 'durationDesc'
  | 'random';

export type LimitUnit = 'tracks' | 'minutes' | 'hours';

export interface Criteria {
  match: 'all' | 'any';
  rules: RuleNode[];
  sort: SortKey;
  limit: number | null;
  /** Tracks when absent. */
  limitUnit?: LimitUnit;
}

export const LIKED_ID = 'liked';

export const MAX_SOURCES = 10;

export interface SmartPlaylist extends Criteria {
  id: string;
  name: string;
  sourceId: string;
  /** Lists read besides `sourceId`, which stays apart so that rules saved with a single source keep working. */
  extraSourceIds?: string[];
  targetId?: string;
  /**
   * Set when the rule was put on a playlist that already existed. True only appends to it; false mirrors the rules
   * like in a playlist the app created.
   */
  keepExistingTracks?: boolean;
  lastSync?: string;
  trackCount?: number;
  error?: string;
}

/** Without rules, a smart playlist is just its source lists put together. */
export const isMergedPlaylist = ({ rules }: Pick<SmartPlaylist, 'rules'>) => rules.length === 0;

/** Every list a smart playlist reads, in the order chosen. */
export const sourceIds = ({ sourceId, extraSourceIds = [] }: Pick<SmartPlaylist, 'sourceId' | 'extraSourceIds'>) =>
  [...new Set([sourceId, ...extraSourceIds])];

export interface PlaylistInfo {
  id: string;
  name: string;
  total: number;
  snapshotId?: string;
  ownerId?: string;
  imageUrl?: string;
}

export interface LogEntry {
  id: string;
  at: string;
  playlistName: string;
  /** The smart playlist it is about. */
  listId?: string;
  kind: 'created' | 'updated' | 'error';
  message: string;
}

export interface ModeData {
  smartPlaylists: SmartPlaylist[];
  log: LogEntry[];
}

export interface WritePlan {
  strategy: 'none' | 'incremental' | 'replace';
  added: string[];
  removed: string[];
}

export interface MusicProvider {
  /** Includes the user's liked songs under LIKED_ID. */
  listPlaylists(force?: boolean): Promise<PlaylistInfo[]>;
  getTracks(playlistId: string, force?: boolean): Promise<Track[]>;
  /** Entries the last getTracks left out (local files, episodes, unavailable items). */
  otherItems?(playlistId: string): number;
  /** Adds the data some rules need and that doesn't come with the tracks. */
  enrich?(tracks: Track[], rules: RuleNode[], sort?: SortKey): Promise<Track[]>;
  /** Set while Spotify won't list the playlists, so `listPlaylists` may be missing some. */
  playlistLimit?(): Error | undefined;
  withGenres?(tracks: Track[], onProgress?: (tracks: Track[]) => void): Promise<Track[]>;
  withPlayCounts?(tracks: Track[]): Promise<Track[]>;
  createPlaylist(name: string): Promise<PlaylistInfo>;
  renamePlaylist(id: string, name: string): Promise<void>;
  writePlaylist(id: string, plan: WritePlan, desired: Track[]): Promise<void>;
  /** Takes it out of the user's library, which is how Spotify deletes a playlist. */
  deletePlaylist?(id: string): Promise<void>;
  artistImage?(artistId: string): Promise<string | undefined>;
  /** `jpeg` is the image in Base64, without the data URL prefix. */
  uploadCover?(id: string, jpeg: string): Promise<void>;
}
