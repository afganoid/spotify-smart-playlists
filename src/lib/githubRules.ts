import { isList } from '../../server/playlist-definition.js';
import { load, save } from './storage';
import type { SmartPlaylist } from './types';

export const DEFAULT_REPO = 'doliaku/spotify-smart-playlists';
export const DEFAULT_BRANCH = 'main';
export const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const FILE = 'smart-playlists.json';
const ATTEMPTS = 3;

export interface GithubConfig {
  token: string;
  repo: string;
  branch: string;
  /** Spotify account whose rules the file holds. */
  account: string;
}

export interface GithubStatus {
  kind: 'idle' | 'working' | 'ok' | 'error';
  message: string;
}

export const getGithubConfig = () => load<GithubConfig | null>('github', () => null);
const baseKey = (account: string) => `github.base.${account}`;

export function saveGithubConfig(config: GithubConfig) {
  const repo = config.repo.trim() || DEFAULT_REPO;
  if (!config.token.trim()) throw new Error('Pegá el token de GitHub.');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('El repositorio va como usuario/nombre.');
  const old = getGithubConfig();
  const branch = config.branch.trim() || DEFAULT_BRANCH;
  if (old && (old.repo !== repo || old.branch !== branch)) localStorage.removeItem(`ssp.${baseKey(config.account)}`);
  save('github', { ...config, token: config.token.trim(), repo, branch });
  setStatus('idle', '');
}

export function clearGithubConfig() {
  const config = getGithubConfig();
  if (config) localStorage.removeItem(`ssp.${baseKey(config.account)}`);
  localStorage.removeItem('ssp.github');
  setStatus('idle', '');
}

let status: GithubStatus = { kind: 'idle', message: '' };
const listeners = new Set<() => void>();

function setStatus(kind: GithubStatus['kind'], message: string) {
  status = { kind, message };
  listeners.forEach((listener) => listener());
}

export const getGithubStatus = () => status;
export function subscribeGithub(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** What the file keeps of a rule: everything but the results of syncing it. */
export function definition({ lastSync: _lastSync, trackCount: _trackCount, error: _error, ...list }: SmartPlaylist): SmartPlaylist {
  return list;
}

export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner);

const same = (a?: SmartPlaylist, b?: SmartPlaylist) => canonical(a && definition(a)) === canonical(b && definition(b));
const byId = (lists: SmartPlaylist[]) => new Map(lists.map((list) => [list.id, list]));

/**
 * Three-way merge by id. `base` is what this browser and the file last agreed on, so a rule that still matches it
 * takes whatever the file says, including its removal; one that changed here wins.
 */
export function mergeRules(base: SmartPlaylist[], local: SmartPlaylist[], remote: SmartPlaylist[]): SmartPlaylist[] {
  const [before, here, there] = [byId(base), byId(local), byId(remote)];
  const picked = [...new Set([...here.keys(), ...there.keys()])].flatMap((id) => {
    const mine = here.get(id);
    const theirs = there.get(id);
    if (!same(mine, before.get(id))) return mine ? [{ list: mine, mine: true }] : [];
    if (!theirs) return [];
    const kept = mine && mine.targetId === theirs.targetId ? mine : undefined;
    return [{ list: kept ? { ...theirs, lastSync: kept.lastSync, trackCount: kept.trackCount, error: kept.error } : theirs, mine: false }];
  });
  // Two rules writing to one playlist would overwrite each other.
  const taken = new Set(picked.filter((entry) => entry.mine).map((entry) => entry.list.targetId));
  return picked.filter(({ list, mine }) => {
    if (mine || !list.targetId) return true;
    if (taken.has(list.targetId)) return false;
    taken.add(list.targetId);
    return true;
  }).map((entry) => entry.list);
}

class GithubError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const toBase64 = (text: string) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''));
const fromBase64 = (data: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\s/g, '')), (char) => char.charCodeAt(0)));

async function request(config: GithubConfig, query: string, init?: { method: string; body: string }) {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${config.repo}/contents/${FILE}${query}`, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${config.token}` },
    });
  } catch {
    throw new GithubError('No se pudo conectar con GitHub.');
  }
  if (response.ok) return response.json();
  const { status: code } = response;
  if (code === 401) throw new GithubError('GitHub rechazó el token: está vencido o mal copiado.', code);
  if (code === 403 || code === 404) {
    throw new GithubError(
      `GitHub no dio acceso a ${FILE} en ${config.repo} (${config.branch}). El token necesita «Contents: Read and write» en ese repositorio.`,
      code,
    );
  }
  throw new GithubError(`GitHub respondió ${code}.`, code);
}

async function readFile(config: GithubConfig): Promise<{ sha: string; lists: SmartPlaylist[] }> {
  const file = await request(config, `?ref=${encodeURIComponent(config.branch)}`);
  let lists: unknown;
  try {
    lists = JSON.parse(fromBase64(file.content));
  } catch {
    // Rejected below.
  }
  if (!Array.isArray(lists) || !lists.every(isList)) {
    throw new GithubError(`${FILE} en GitHub no tiene un formato válido; no se modificó.`);
  }
  return { sha: file.sha, lists };
}

/** Runs `change` on this browser's rules, with nothing else writing them meanwhile, and returns the result. */
export type ApplyRules = (change: (local: SmartPlaylist[]) => SmartPlaylist[]) => Promise<SmartPlaylist[]>;

async function reconcile(config: GithubConfig, initialBase: () => SmartPlaylist[], apply: ApplyRules) {
  for (let attempt = 1; ; attempt++) {
    const file = await readFile(config);
    // Removed or replaced while waiting.
    if (getGithubConfig()?.token !== config.token) return false;
    const base = load(baseKey(config.account), initialBase);
    const merged = await apply((local) => mergeRules(base, local, file.lists));
    save(baseKey(config.account), file.lists);
    const published = byId(file.lists);
    // Until a new playlist has its Spotify ID, the file keeps what it had: the scheduled sync needs the ID.
    const next = merged.flatMap((list) => (list.targetId ? [definition(list)] : published.get(list.id) ?? []));
    const sorted = (lists: SmartPlaylist[]) => canonical([...lists].sort((a, b) => a.id.localeCompare(b.id)));
    if (sorted(next) === sorted(file.lists)) return false;
    setStatus('working', 'Guardando reglas en GitHub…');
    try {
      await request(config, '', {
        method: 'PUT',
        body: JSON.stringify({
          message: 'Update smart playlist rules',
          content: toBase64(`${JSON.stringify(next, null, 2)}\n`),
          sha: file.sha,
          branch: config.branch,
        }),
      });
    } catch (error) {
      // The file changed since it was read.
      if (error instanceof GithubError && (error.status === 409 || error.status === 422) && attempt < ATTEMPTS) continue;
      throw error;
    }
    save(baseKey(config.account), next);
    return true;
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Brings this browser and the file up to date with each other, one round at a time. Failures only set the status. */
export function syncWithGithub(config: GithubConfig, initialBase: () => SmartPlaylist[], apply: ApplyRules): Promise<void> {
  const run = queue.then(async () => {
    try {
      const saved = await reconcile(config, initialBase, apply);
      setStatus('ok', saved ? 'Reglas guardadas en GitHub.' : 'Reglas al día con GitHub.');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setStatus('error', `${reason} Los cambios quedan en este navegador y se vuelve a intentar.`);
    }
  });
  queue = run;
  return run;
}
