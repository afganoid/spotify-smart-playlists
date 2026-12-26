import { isList } from '../../server/playlist-definition.js';
import { canonical, definition, mergeRules, type ApplyRules } from './githubRules';
import { load, save } from './storage';
import type { SmartPlaylist } from './types';

const DEFAULT_URL = 'https://lfpwvhejgaooaplbkzom.supabase.co';
/** Publishable: it is meant to be in the browser, where the table's policies limit what it can do. */
const DEFAULT_KEY = 'sb_publishable_tsTXx2bLcqpcg6NVB-u70A_YewJfQbI';
const ATTEMPTS = 3;

const baseKey = (account: string) => `supabase.base.${account}`;

interface Row {
  playlists: unknown;
  updated_at: string;
}

/** Null whenever Supabase can't be used: not set up, unreachable or refusing. */
async function request(account: string, query: string, init?: { method: string; body: object }): Promise<Row[] | null> {
  const url = import.meta.env.VITE_SUPABASE_URL ?? DEFAULT_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY;
  if (!url) return null;
  try {
    const response = await fetch(`${url}/rest/v1/smart_playlists${query}`, {
      method: init?.method,
      body: init && JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        'x-spotify-user-id': account,
      },
    });
    const rows = response.ok ? await response.json() : null;
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

/** Whether the account had rules saved in the cloud before this round. */
async function reconcile(account: string, apply: ApplyRules): Promise<boolean> {
  const own = `spotify_user_id=eq.${encodeURIComponent(account)}`;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const rows = await request(account, `?${own}&select=playlists,updated_at`);
    if (!rows) return false;
    const row = rows[0];
    const remote = row ? row.playlists : [];
    if (!Array.isArray(remote) || !remote.every(isList)) return true;
    // Without a row there is nothing this browser could have agreed with, so nothing counts as deleted.
    const base = row ? load<SmartPlaylist[]>(baseKey(account), () => []) : [];
    const merged = await apply((local) => mergeRules(base, local, remote));
    save(baseKey(account), remote);
    const next = merged.map(definition);
    const sorted = (lists: SmartPlaylist[]) => canonical([...lists].sort((a, b) => a.id.localeCompare(b.id)));
    if (row ? sorted(next) === sorted(remote) : !next.length) return Boolean(row);
    const body = { playlists: next, updated_at: new Date().toISOString() };
    // Only replaces the version just read: another device may have written meanwhile.
    const written = row
      ? await request(account, `?${own}&updated_at=eq.${encodeURIComponent(row.updated_at)}`, { method: 'PATCH', body })
      : await request(account, '', { method: 'POST', body: { spotify_user_id: account, ...body } });
    if (written?.length) {
      save(baseKey(account), next);
      return Boolean(row);
    }
  }
  return true;
}

let queue: Promise<unknown> = Promise.resolve();

/** Brings this browser and the account's row up to date with each other, one round at a time. Never rejects. */
export function syncWithSupabase(account: string, apply: ApplyRules): Promise<boolean> {
  const run = queue.then(() => reconcile(account, apply)).catch(() => false);
  queue = run;
  return run;
}
