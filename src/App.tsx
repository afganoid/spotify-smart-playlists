import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddTrackModal } from './components/AddTrackModal';
import { ConnectModal } from './components/ConnectModal';
import { useGithubStatus } from './components/GithubModal';
import { HeaderMenu } from './components/HeaderMenu';
import { MergedIcon } from './components/MergedIcon';
import { Home, homeCards } from './components/Home';
import { HomeButton } from './components/HomeButton';
import { Logo } from './components/Logo';
import { RuleBuilder } from './components/RuleBuilder';
import { Sidebar, type Selection } from './components/Sidebar';
import { SyncLog } from './components/SyncLog';
import { TrackTable } from './components/TrackTable';
import {
  browserProvider, clearTokens, connectSpotify, getAccessToken, getSession, getSpotifyState, hasRejectedSession, hasSession, isStaticMode, logout, preferredClientId, startLogin,
  syncSpotifyLists, updateSpotifyLists,
  type SpotifyDefinition, type SpotifyState,
} from './lib/auth';
import { readCover, removeCover, uploadCovers, writeCover, type Cover } from './lib/cover';
import { addToDemoPlaylist, createDemoData, createDemoLibrary, createDemoProvider, type DemoLibrary } from './lib/demo';
import { describeCriteria } from './lib/labels';
import { expiredSession, rateLimited, rejectedClient, SpotifyError } from './lib/errors';
import { cooldownStore, spotifyFetch } from './lib/pacing';
import { createSpotifyProvider } from './lib/spotify';
import { knownTops } from './lib/genres';
import { load, save } from './lib/storage';
import { syncAll, type SyncHooks } from './lib/sync';
import { LIKED_ID, isMergedPlaylist, sourceIds, type ModeData, type PlaylistInfo, type SmartPlaylist, type Track } from './lib/types';
import { ActivityButton } from './components/ActivityButton';
import { lang, t } from './lib/i18n';

const POLL_MS = 30_000;
/** Without a server the page is what syncs, and every round costs Spotify requests. */
const STATIC_SYNC_MS = 5 * 60_000;
const LOG_LIMIT = 100;
const DEMO_LIBRARY_KEY = 'demo.library';

type Mode = 'demo' | 'spotify';
type SpotifyEdit = (lists: SmartPlaylist[]) => SpotifyDefinition[];

const readDemoLibrary = () => load<DemoLibrary>(DEMO_LIBRARY_KEY, createDemoLibrary);
const emptyData = (): ModeData => ({ smartPlaylists: [], log: [] });
const readData = (key: string) => load<ModeData>(key, key === 'data.demo' ? createDemoData : emptyData);

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));
const codeOf = (error: Error | null) => (error instanceof SpotifyError ? error.code : undefined);

export async function finishSpotifySave(
  sync: () => Promise<boolean> | undefined,
  isCurrentEditor: () => boolean,
  finish: () => void,
) {
  if (await sync() && isCurrentEditor()) finish();
}

export function OpenInSpotify({ targetId }: { targetId: string }) {
  return (
    <a className="btn" href={`https://open.spotify.com/playlist/${targetId}`} target="_blank" rel="noopener noreferrer">
      {t.app.openInSpotify}
    </a>
  );
}

const waitLabel = (seconds: number) =>
  seconds < 120 ? `${seconds} s` : seconds < 7200 ? `${Math.ceil(seconds / 60)} min` : `${Math.ceil(seconds / 3600)} h`;

export default function App({ loginError }: { loginError: Error | null }) {
  const [mode, setMode] = useState<Mode>(() =>
    hasSession() && load('mode', () => 'demo') === 'spotify' ? 'spotify' : 'demo',
  );
  const [session, setSession] = useState(getSession);
  const [spotifyState, setSpotifyState] = useState<SpotifyState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(loginError);
  const [sessionError, setSessionError] = useState<SpotifyError | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [partialLibrary, setPartialLibrary] = useState(false);
  const recovery = useRef({ expired: false, until: 0 });
  const [connecting, setConnecting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editor, setEditor] = useState<{ draft: SmartPlaylist | 'new' } | null>(null);
  const currentEditor = useRef(editor);
  const editing = editor?.draft ?? null;
  const [savingSpotify, setSavingSpotify] = useState(false);
  const savingEditor = useRef<typeof editor>(null);
  const setEditing = useCallback((draft: SmartPlaylist | 'new' | null) => {
    currentEditor.current = draft === null ? null : { draft };
    setEditor(currentEditor.current);
  }, []);
  const [activity, setActivity] = useState(() => load('activityOpen', () => true));
  // Narrow screens show the panel over the page, only when asked.
  const [drawer, setDrawer] = useState(false);
  const showActivity = (open: boolean) => {
    save('activityOpen', open);
    setActivity(open);
  };
  const [selection, setSelection] = useState<Selection>({ kind: 'home' });
  const [playlists, setPlaylists] = useState<PlaylistInfo[]>([]);
  const [shown, setShown] = useState<{ id: string; tracks: Track[] } | null>(null);
  const [revision, setRevision] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastRun, setLastRun] = useState<Date | null>(null);
  const noticeCode = codeOf(notice);
  const canRetryLogin = noticeCode === 'invalid_client' || noticeCode === 'auth_cancelled' || noticeCode === 'auth_state_mismatch';
  const [disconnecting, setDisconnecting] = useState(false);
  const spotifyGeneration = useRef(0);
  const spotifyWork = useRef<Promise<boolean> | null>(null);

  const spotify = useMemo(
    () => isStaticMode() ? browserProvider(session) : createSpotifyProvider(
      (forceRefresh, rejectedToken) => getAccessToken(forceRefresh, session, rejectedToken),
      spotifyFetch,
      () => { if (getSession() === session) clearTokens(); },
    ),
    [session],
  );
  const demo = useMemo(
    () => createDemoProvider(readDemoLibrary, (library) => save(DEMO_LIBRARY_KEY, library)),
    [],
  );
  const provider = mode === 'demo' ? demo : spotify;
  const user = spotifyState?.user;
  /** Smart playlists are stored per Spotify account; null until we know which one is signed in. */
  const dataKey = mode === 'demo' ? 'data.demo' : user ? `data.spotify.${user.id}` : null;
  const demoData = useMemo(() => (dataKey === 'data.demo' ? readData(dataKey) : emptyData()), [dataKey, revision]);
  const data = mode === 'demo' ? demoData : spotifyState ?? emptyData();
  const busy = syncing || (mode === 'spotify' && (spotifyState?.syncing ?? false));
  const refresh = () => setRevision((r) => r + 1);

  const updateData = useCallback((key: string, change: (data: ModeData) => ModeData) => {
    save(key, change(readData(key)));
    setRevision((r) => r + 1);
  }, []);

  const handleError = useCallback((error: unknown) => {
    if (error instanceof SpotifyError) {
      if (error.code === 'auth_expired' || error.code === 'invalid_client') {
        recovery.current = { expired: true, until: 0 };
        setRateLimitUntil(0);
        setSessionError(error);
        setError('');
        return;
      }
      if (recovery.current.expired) return;
      if (error.code === 'rate_limited') {
        const seconds = error.retryAfterSec ?? 30;
        const until = Math.max(recovery.current.until, Date.now() + seconds * 1000);
        recovery.current.until = until;
        setRateLimitUntil(until);
        setCountdown(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
        setError('');
        return;
      }
    }
    setError(asError(error).message);
  }, []);

  const syncSpotify = useCallback((
    force = false, edit?: SpotifyEdit, savingId?: string, resume = false,
    /** Runs ahead of the edit, which is dropped if it fails. */
    before?: () => Promise<void> | undefined,
  ) => {
    if (recovery.current.expired || (recovery.current.until && (!edit || savingId))) return;
    if (spotifyWork.current && !force && !edit && !resume) return;
    const generation = spotifyGeneration.current;
    const active = () => spotifyGeneration.current === generation;
    const work = (spotifyWork.current ?? Promise.resolve()).then(async () => {
      if (!active() || recovery.current.expired || (recovery.current.until && (!edit || savingId))) return false;
      setSyncing(true);
      try {
        const current = await connectSpotify(session);
        if (!active()) return false;
        if (current !== session) {
          if (spotifyWork.current === work) spotifyWork.current = null;
          setSession(current);
          return false;
        }
        let state = await getSpotifyState(session);
        if (!active()) return false;
        if (savingId && state.retryAfterSec) throw rateLimited(state.retryAfterSec);
        if (state.connected) {
          if (state.canImport) {
            const legacyKey = `data.spotify.${state.user.id}`;
            const legacy = readData(legacyKey).smartPlaylists;
            if (legacy.length) {
              state = await updateSpotifyLists(session, legacy, true);
              if (state.imported) save(legacyKey, emptyData());
            }
          }
          if (!active()) return false;
          await before?.();
          if (!active()) return false;
          if (edit) state = await updateSpotifyLists(session, edit(state.smartPlaylists));
          if (!active()) return false;
          if ((force || edit || resume) && !state.retryAfterSec && !recovery.current.until) state = await syncSpotifyLists(session, force);
        }
        if (!active()) return false;
        setSpotifyState(state);
        setLastRun(state.lastRun ? new Date(state.lastRun) : null);
        if (!state.connected) {
          if (getSession() === session) clearTokens();
          throw state.lastErrorCode === 'invalid_client' ? rejectedClient() : expiredSession();
        }
        if (recovery.current.until > Date.now()) return false;
        if (state.retryAfterSec) throw rateLimited(state.retryAfterSec);
        const library = await spotify.listPlaylists();
        if (active()) {
          setPlaylists(library);
          setPartialLibrary(Boolean(spotify.playlistLimit?.()));
        }
        const failure = state.lastError ?? state.smartPlaylists.find((list) => list.id === savingId)?.error;
        if (active()) setError(failure ?? '');
        return active() && !recovery.current.expired && !recovery.current.until && !failure;
      } catch (error) {
        if (active()) handleError(error);
        return false;
      } finally {
        if (active()) setSyncing(false);
      }
    }).finally(() => {
      if (spotifyWork.current === work) spotifyWork.current = null;
    });
    spotifyWork.current = work;
    return work;
  }, [session, spotify, handleError]);

  // An open editor belongs to the account it was opened under.
  useEffect(() => {
    if (mode === 'spotify') setEditing(null);
  }, [mode, session, setEditing]);

  const running = useRef(false);
  const queued = useRef<boolean | null>(null);

  const sync = useCallback(
    async (force = false, resume = false) => {
      if (mode === 'spotify') {
        syncSpotify(force, undefined, undefined, resume);
        return;
      }
      if (!dataKey) return;
      if (running.current) {
        queued.current = force || (queued.current ?? false);
        return;
      }
      running.current = true;
      setSyncing(true);
      const generation = spotifyGeneration.current;
      const active = () => spotifyGeneration.current === generation;
      const hooks: SyncHooks = {
        patch: (id, patch) =>
          updateData(dataKey, (d) => ({
            ...d,
            smartPlaylists: d.smartPlaylists.map((s) => (s.id === id ? { ...s, ...patch } : s)),
          })),
        log: (entry) =>
          updateData(dataKey, (d) => ({
            ...d,
            log: [{ ...entry, id: crypto.randomUUID(), at: new Date().toISOString() }, ...d.log].slice(0, LOG_LIMIT),
          })),
      };
      const run = async () => {
        if (!active()) return;
        await syncAll(provider, readData(dataKey).smartPlaylists, hooks, force);
        // Includes playlists created during this run.
        const library = await provider.listPlaylists();
        if (active()) setPlaylists(library);
      };
      try {
        // The lock stops two open tabs from creating the same playlist twice.
        if (navigator.locks) await navigator.locks.request('ssp-sync', run);
        else await run();
        if (active()) {
          setError('');
          setLastRun(new Date());
        }
      } catch (e) {
        if (active()) setError(asError(e).message);
      } finally {
        running.current = false;
        if (active()) setSyncing(false);
        setRevision((r) => r + 1);
        const next = queued.current;
        queued.current = null;
        if (next !== null) void latestSync.current(next);
      }
    },
    [dataKey, mode, provider, syncSpotify, updateData],
  );

  const latestSync = useRef(sync);
  latestSync.current = sync;

  useEffect(() => {
    setPlaylists([]);
    setPartialLibrary(false);
    setShown(null);
    void latestSync.current();
    // Queued behind the load, so that the library shows even if syncing fails.
    if (mode === 'spotify' && isStaticMode()) void latestSync.current(false, true);
  }, [mode, session]);

  useEffect(() => {
    if (sessionError || rateLimitUntil) return;
    const auto = mode === 'spotify' && isStaticMode();
    const timer = setInterval(() => void latestSync.current(false, auto), auto ? STATIC_SYNC_MS : POLL_MS);
    return () => clearInterval(timer);
  }, [mode, session, sessionError, rateLimitUntil]);

  useEffect(() => {
    if (!rateLimitUntil) return;
    const remaining = () => Math.max(0, rateLimitUntil - Date.now());
    const clock = setInterval(() => setCountdown(Math.ceil(remaining() / 1000)), 250);
    let timer: number;
    const retry = () => {
      if (recovery.current.until !== rateLimitUntil) return;
      const left = remaining();
      if (left > 0) {
        timer = window.setTimeout(retry, Math.min(left, 2_147_483_647));
        return;
      }
      recovery.current.until = 0;
      setRateLimitUntil(0);
      void latestSync.current(false, true);
    };
    timer = window.setTimeout(retry, Math.min(remaining(), 2_147_483_647));
    return () => {
      clearInterval(clock);
      clearTimeout(timer);
    };
  }, [rateLimitUntil]);

  useEffect(() => {
    let cancelled = false;
    const onStorage = (event: StorageEvent) => {
      const current = getSession();
      if (mode === 'spotify' && current !== session) {
        recovery.current = { expired: false, until: 0 };
        setSessionError(null);
        setRateLimitUntil(0);
        setError('');
        spotifyGeneration.current++;
        spotifyWork.current = null;
        setSession(current);
        setSpotifyState(null);
        setSyncing(false);
        setLastRun(null);
        setSelection({ kind: 'home' });
      }
      setRevision((r) => r + 1);
      if (mode === 'demo' && (event.key === `ssp.${DEMO_LIBRARY_KEY}` || event.key === null)) {
        demo.listPlaylists().then(
          (updated) => !cancelled && setPlaylists(updated),
          (e) => !cancelled && setError(asError(e).message),
        );
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      cancelled = true;
      window.removeEventListener('storage', onStorage);
    };
  }, [mode, session, demo]);

  const smart = data.smartPlaylists;
  const selected = selection.kind === 'smart' ? smart.find((s) => s.id === selection.id) : undefined;
  const source = selection.kind === 'source' ? playlists.find((p) => p.id === selection.id) : undefined;
  const managed = new Set(smart.map((s) => s.targetId));
  const sources = playlists.filter((p) => !managed.has(p.id) && !p.id.startsWith('demo-smart-'));
  const targets = sources.filter((p) => p.id !== LIKED_ID && (mode === 'demo' || p.ownerId === user?.id));
  const [attach, setAttach] = useState<PlaylistInfo>();
  const createSmart = (on?: PlaylistInfo) => {
    setAttach(on);
    setEditing('new');
  };
  const emptyLibrary = mode === 'spotify' && playlists.length === 1 && playlists[0].id === LIKED_ID && playlists[0].total === 0;
  const syncPaused = Boolean(sessionError || rateLimitUntil);
  const github = useGithubStatus();
  const shownId = selected ? selected.targetId : source?.id;
  const selectedCover = selected && readCover(selected.id);
  const limit = rateLimitUntil ? cooldownStore.current() : undefined;

  useEffect(() => {
    if (!shownId || syncing || syncPaused || (!partialLibrary && !playlists.some((p) => p.id === shownId))) return;
    let cancelled = false;
    provider.getTracks(shownId).then(
      (tracks) => !cancelled && setShown({ id: shownId, tracks }),
      (e) => !cancelled && handleError(e),
    );
    return () => void (cancelled = true);
  }, [shownId, provider, revision, syncing, syncPaused, playlists, partialLibrary, handleError]);

  const [coverSaves, setCoverSaves] = useState(0);
  const [coverError, setCoverError] = useState('');
  const coverAttempts = useRef(new Set<string>());

  useEffect(() => setCoverError(''), [mode, session]);

  // A new playlist gets its ID from the first sync, so covers wait here until there is one.
  useEffect(() => {
    if (mode !== 'spotify' || syncPaused) return;
    let cancelled = false;
    uploadCovers(smart, spotify, session, coverAttempts.current).then(
      (problem) => !cancelled && problem !== undefined && setCoverError(problem),
      (e) => !cancelled && setCoverError(asError(e).message),
    );
    return () => void (cancelled = true);
  }, [mode, session, spotify, smart, syncPaused, coverSaves, lastRun]);

  const keepCover = (id: string, cover?: Cover) => {
    if (!cover) return;
    try {
      writeCover(id, cover);
      setCoverSaves((n) => n + 1);
    } catch {
      setCoverError(t.app.noRoomForCover);
    }
  };

  const switchMode = (next: Mode) => {
    recovery.current = { expired: false, until: 0 };
    setSessionError(null);
    setRateLimitUntil(0);
    setNotice(null);
    spotifyGeneration.current++;
    spotifyWork.current = null;
    save('mode', next);
    setMode(next);
    setSession(getSession());
    setSpotifyState(null);
    setSyncing(false);
    setError('');
    setEditing(null);
    setSelection({ kind: 'home' });
    setLastRun(null);
  };

  const reconnect = async () => {
    const clientId = preferredClientId();
    if (!clientId) {
      setConnecting(true);
      return;
    }
    try {
      await startLogin(clientId);
    } catch (e) {
      setNotice(asError(e));
      setConnecting(true);
    }
  };

  const disconnectSpotify = async () => {
    setDisconnecting(true);
    try {
      await logout();
      switchMode('demo');
    } catch (error) {
      if (sessionError) setNotice(asError(error));
      else setError(asError(error).message);
    } finally {
      setDisconnecting(false);
    }
  };

  const viewDemo = () => hasRejectedSession() ? void disconnectSpotify() : switchMode('demo');

  const saveSmart = (list: SmartPlaylist, cover?: Cover) => {
    if (!dataKey) return;
    if (mode === 'spotify') {
      if (!editor || savingEditor.current || recovery.current.expired || recovery.current.until) return;
      keepCover(list.id, cover);
      savingEditor.current = editor;
      setSavingSpotify(true);
      void finishSpotifySave(
        () => syncSpotify(
          false,
          (lists) => lists.some((s) => s.id === list.id) ? lists.map((s) => (s.id === list.id ? list : s)) : [...lists, list],
          list.id,
        ),
        () => currentEditor.current === editor,
        () => {
          setSelection({ kind: 'smart', id: list.id });
          setEditing(null);
        },
      ).finally(() => {
        savingEditor.current = null;
        setSavingSpotify(false);
      });
      return;
    }
    keepCover(list.id, cover);
    updateData(dataKey, (d) => ({
      ...d,
      smartPlaylists: d.smartPlaylists.some((s) => s.id === list.id)
        ? d.smartPlaylists.map((s) =>
            // Sync fields may have changed while the editor was open.
            s.id === list.id
              ? { ...s, name: list.name, sourceId: list.sourceId, extraSourceIds: list.extraSourceIds, keepExistingTracks: list.keepExistingTracks, match: list.match, rules: list.rules, sort: list.sort, limit: list.limit, limitUnit: list.limitUnit, error: undefined }
              : s,
          )
        : [...d.smartPlaylists, list],
    }));
    setSelection({ kind: 'smart', id: list.id });
    setEditing(null);
    void latestSync.current();
  };

  const removeSmart = (list: SmartPlaylist) => {
    const keep = mode === 'spotify' ? t.app.keptInSpotify : '';
    if (!dataKey || !window.confirm(`${t.app.confirmRemoveRules(list.name)}${keep}`)) return;
    removeCover(list.id);
    if (mode === 'spotify') {
      syncSpotify(false, (lists) => lists.filter((s) => s.id !== list.id));
      return;
    }
    updateData(dataKey, (d) => ({ ...d, smartPlaylists: d.smartPlaylists.filter((s) => s.id !== list.id) }));
    const library = readDemoLibrary();
    // Only what the app created goes with the rule.
    if (library.playlists.some((p) => p.id === list.targetId && p.managed)) {
      save(DEMO_LIBRARY_KEY, { ...library, playlists: library.playlists.filter((p) => p.id !== list.targetId) });
      void latestSync.current();
    }
  };

  const deletePlaylist = ({ kind, id }: { kind: 'source' | 'smart'; id: string }) => {
    const list = kind === 'smart' ? smart.find((s) => s.id === id) : undefined;
    const playlistId = kind === 'smart' ? list?.targetId : id;
    const info = playlists.find((p) => p.id === playlistId);
    const name = list?.name ?? info?.name;
    if (!dataKey || name === undefined) return;
    const readers = smart.filter((s) => s !== list && playlistId && sourceIds(s).includes(playlistId));
    const followed = mode === 'spotify' && info?.ownerId !== undefined && info.ownerId !== user?.id;
    const effect = !playlistId ? t.app.deleteRulesOnly
      : mode === 'demo' ? t.app.deleteDemo
      : followed ? t.app.deleteFollowed
      : t.app.deleteOwned;
    const warning = [
      `${t.app.confirmDelete(name)} ${effect}`,
      list && playlistId ? t.app.rulesAlsoDeleted : '',
      readers.length ? t.app.usedAsSource(readers.map((s) => s.name).join(', ')) : '',
    ].filter(Boolean).join('\n');
    if (!window.confirm(warning)) return;
    const gone = (s: SmartPlaylist) => s.id === list?.id || Boolean(playlistId) && s.targetId === playlistId;
    const forget = () => {
      smart.filter(gone).forEach((s) => removeCover(s.id));
      setPlaylists((all) => all.filter((p) => p.id !== playlistId));
      // Only if it is what's on screen: the user may have moved on while Spotify answered.
      setSelection((current) =>
        current.kind !== 'home' && (current.id === id || current.id === playlistId) ? { kind: 'home' } : current);
    };
    const draft = currentEditor.current?.draft;
    if (draft && draft !== 'new' && gone(draft)) setEditing(null);
    if (mode === 'spotify') {
      syncSpotify(false, (lists) => lists.filter((s) => !gone(s)), undefined, false, async () => {
        if (playlistId) await spotify.deletePlaylist!(playlistId);
        forget();
      });
      return;
    }
    void (async () => {
      try {
        if (playlistId) await demo.deletePlaylist!(playlistId);
        forget();
        updateData(dataKey, (d) => ({ ...d, smartPlaylists: d.smartPlaylists.filter((s) => !gone(s)) }));
        void latestSync.current();
      } catch (e) {
        setError(asError(e).message);
      }
    })();
  };

  const recreate = (list: SmartPlaylist) => {
    if (!dataKey) return;
    if (mode === 'spotify') {
      syncSpotify(false, (lists) => lists.map((s) => (s.id === list.id ? { ...s, targetId: null } : s)));
      return;
    }
    updateData(dataKey, (d) => ({
      ...d,
      smartPlaylists: d.smartPlaylists.map((s) => (s.id === list.id ? { ...s, targetId: undefined, error: undefined } : s)),
    }));
    void latestSync.current();
  };

  const addTrack = (playlistId: string, track: Track) => {
    save(DEMO_LIBRARY_KEY, addToDemoPlaylist(readDemoLibrary(), playlistId, track));
    setAdding(false);
    refresh();
    void latestSync.current();
  };

  const removeTrack = (sourceId: string, track: Track) => {
    try {
      demo.removeTrackFromSource(sourceId, track.id);
      refresh();
      void latestSync.current();
    } catch (e) {
      setError(asError(e).message);
    }
  };

  const resetDemo = () => {
    if (!window.confirm(t.app.confirmResetDemo)) return;
    save(DEMO_LIBRARY_KEY, createDemoLibrary());
    save('data.demo', createDemoData());
    createDemoData().smartPlaylists.forEach((s) => removeCover(s.id));
    setEditing(null);
    setSelection({ kind: 'home' });
    refresh();
    void latestSync.current();
  };

  const home = !selected && !source;
  const tops = useMemo(
    () => mode === 'spotify' && home ? knownTops() : { genres: [], countries: [] },
    [mode, home, lastRun, shown],
  );
  const open = (next: Selection) => (setSelection(next), setEditing(null));

  const sourceName = (id: string) => playlists.find((p) => p.id === id)?.name ?? '…';

  // Stacked, the lists' buttons stick right under the header's first row.
  const trackHeader = useCallback((row: HTMLDivElement) => {
    const observer = new ResizeObserver(() => document.documentElement.style.setProperty('--header-h', `${row.offsetHeight}px`));
    observer.observe(row, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

  // Side by side, only the columns scroll; `relative` keeps their positioned content from stretching the page.
  return (
    <div className="flex min-h-screen flex-col lg:relative lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      {/* Stacked, the first row stays put while the status below it scrolls away. */}
      <header className="max-lg:contents flex flex-wrap items-center gap-3 border-b border-line bg-gradient-to-b from-raised to-panel px-4 py-3">
        <div ref={trackHeader} className="max-lg:sticky max-lg:top-0 max-lg:z-[25] flex items-center gap-2 bg-raised px-4 py-3 max-[21rem]:gap-x-1 max-[21rem]:px-3 lg:contents">
          <h1 className="text-lg font-bold tracking-tight max-lg:mr-auto">
            <button type="button" className="flex cursor-pointer items-center gap-2 text-left" title={t.app.goHome} onClick={() => open({ kind: 'home' })}>
              <Logo />
            </button>
          </h1>
          <button className="btn relative order-2 max-lg:w-11 max-lg:border-accent max-lg:px-0 max-lg:text-accent" title={t.app.syncNow} onClick={() => void sync(true)} disabled={busy || syncPaused}>
            <span aria-hidden="true" className="max-lg:hidden">⟳</span>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 lg:hidden" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M19 2v4h-4M5 22v-4h4" />
            </svg>{' '}
            <span className="max-lg:sr-only">{t.app.syncNow}</span>
          </button>
          {/* Stacked, these join the header's row so that sync can sit beside the menu. */}
          <div className="flex items-center gap-2 lg:order-4 max-lg:contents">
            <div className="flex gap-2 max-lg:order-1">
              <HomeButton active={!editing && home} onClick={() => open({ kind: 'home' })} />
              <ActivityButton className="max-lg:hidden" open={activity} onClick={() => showActivity(!activity)} />
              <ActivityButton className="lg:hidden" open={drawer} onClick={() => setDrawer(!drawer)} />
            </div>
            <div className="max-lg:order-3">
              <HeaderMenu
                key={session}
                session={session}
                busy={busy}
                onRulesChanged={() => mode === 'spotify' && void latestSync.current(false, true)}
                account={mode === 'spotify' ? { disconnecting, onViewDemo: viewDemo, onDisconnect: () => void disconnectSpotify() } : undefined}
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-gradient-to-b from-raised to-panel px-4 pb-3 max-[21rem]:px-3 lg:contents">
          <div
            className="min-w-60 rounded-lg border border-line bg-[#0f1612] px-3 py-1 text-left sm:mr-auto lg:order-1 font-mono text-xs text-emerald-200/80 shadow-inner max-lg:basis-full max-sm:[overflow-wrap:anywhere]"
            role="status"
          >
            <div>{mode === 'demo' ? t.app.demoMode : sessionError ? t.app.sessionExpired : user ? `SPOTIFY · ${user.name}` : t.app.connecting}</div>
            <div>{syncPaused ? t.app.syncPaused : busy ? t.app.syncing : mode === 'spotify'
              ? `${lastRun ? `${t.app.syncedAt(lastRun.toLocaleTimeString(lang))} · ` : ''}${isStaticMode() ? t.app.localSync : t.app.serverSync}`
              : lastRun ? `${t.app.syncedAt(lastRun.toLocaleTimeString(lang))} · ${t.app.every30s}` : t.app.notSynced}</div>
          </div>
          {mode === 'demo' && (
            <>
              <button className="btn-primary lg:order-3 max-sm:px-3" onClick={() => (hasSession() ? switchMode('spotify') : void reconnect())}>
                {t.app.connectSpotify}
              </button>
              {!hasSession() && preferredClientId() && (
                <button className="text-xs text-neutral-400 underline lg:order-3" onClick={() => setConnecting(true)}>
                  {t.app.otherClientId}
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {mode === 'demo' && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent/10 px-4 py-2 text-sm">
          <span className="min-w-60 flex-1 max-sm:basis-full">
            {t.app.demoBanner}
          </span>
          <button className="btn-primary max-sm:min-w-0 max-sm:flex-1 max-sm:px-2 max-sm:text-center" onClick={() => setAdding(true)}>
            {t.app.addToSource}
          </button>
          <button className="btn max-sm:px-3" onClick={resetDemo}>
            {t.app.resetDemo}
          </button>
        </div>
      )}
      {notice && (
        <div className="flex flex-wrap items-center gap-3 border-b border-red-900 bg-red-950 px-4 py-2 text-sm text-red-200">
          <span role="alert" className="flex-1">{notice.message}</span>
          {canRetryLogin && (
            <>
              <button className="btn-primary" onClick={() => setConnecting(true)}>
                {noticeCode === 'invalid_client' ? t.app.changeClientId : t.app.retryConnection}
              </button>
              <button className="btn" onClick={() => (mode === 'demo' ? setNotice(null) : viewDemo())} disabled={disconnecting}>
                {t.app.stayInDemo}
              </button>
            </>
          )}
          <button className="btn" onClick={() => setNotice(null)}>
            {t.close}
          </button>
        </div>
      )}
      {sessionError && (
        <div className="flex flex-wrap items-center gap-3 border-b border-red-900 bg-red-950 px-4 py-2 text-sm text-red-200">
          <span role="alert" className="flex-1">{sessionError.message}</span>
          {sessionError.code === 'invalid_client' ? (
            <button className="btn-primary" onClick={() => setConnecting(true)}>{t.app.changeClientId}</button>
          ) : (
            <button className="btn-primary" onClick={() => void reconnect()}>{t.app.reconnect}</button>
          )}
          <button className="btn" onClick={() => void disconnectSpotify()} disabled={disconnecting}>{t.app.useDemo}</button>
        </div>
      )}
      {Boolean(rateLimitUntil) && (
        <div className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-200">
          <span role="alert">{t.app.rateLimited}</span> {t.app.retryIn(waitLabel(countdown))}
          {limit && (
            <span className="block text-xs text-amber-400">
              {t.app.blockedRequest(limit.path)}
              {!limit.told && t.app.waitUnknown}
            </span>
          )}
        </div>
      )}
      {mode === 'spotify' && github.kind === 'error' && (
        <div role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-200">
          {github.message}
        </div>
      )}
      {mode === 'spotify' && partialLibrary && !syncPaused && (
        <div role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-200">
          {t.app.partialLibrary}
        </div>
      )}
      {error && !syncPaused && (
        <div role="alert" className="border-b border-red-900 bg-red-950 px-4 py-2 text-sm text-red-200">
          {error}
        </div>
      )}
      {mode === 'spotify' && coverError && !syncPaused && (
        <div role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-200">
          {coverError}
        </div>
      )}
      {mode === 'spotify' && spotifyState?.playCountsError && !error && !syncPaused && (
        <div role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-sm text-amber-200">
          {spotifyState.playCountsError}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        <Sidebar
          sources={sources}
          smart={smart}
          selection={editing === 'new' ? null : home ? { kind: 'home' } : selection}
          onSelect={open}
          onDelete={sessionError || rateLimitUntil ? undefined : deletePlaylist}
          onNew={() => createSmart()}
          canCreate={dataKey !== null && sources.length > 0 && !emptyLibrary && !sessionError}
        />

        <main className="relative min-h-0 min-w-0 flex-1 overflow-auto p-4 lg:p-6">
          {editing ? (
            <fieldset disabled={savingSpotify}>
              <RuleBuilder
                key={editing === 'new' ? 'new' : editing.id}
                initial={editing === 'new' ? undefined : editing}
                sources={playlists}
                targets={targets}
                attach={attach}
                smart={smart}
                provider={provider}
                playCounts={mode === 'spotify' ? spotifyState?.playCounts : undefined}
                playCountsError={mode === 'spotify' ? spotifyState?.playCountsError : undefined}
                paused={syncPaused}
                onLoadError={handleError}
                revision={mode === 'demo' ? revision : 0}
                withPopularity={mode === 'demo'}
                onSave={saveSmart}
                onCancel={() => setEditing(null)}
              />
            </fieldset>
          ) : selected || source ? (
            <>
              <div className="mb-4 flex flex-wrap items-end gap-3">
                {selectedCover && <img src={selectedCover.image} alt={t.app.cover} className="size-20 rounded-md object-cover" />}
                <div className="min-w-0 flex-1 max-sm:basis-full max-sm:[overflow-wrap:anywhere]">
                  <p className="text-xs uppercase tracking-widest text-neutral-500">
                    {selected ? `⚙ ${t.app.smartPlaylist}${isMergedPlaylist(selected) ? ` · ${t.merged.badge}` : ''}` : t.app.sourceList}
                  </p>
                  <h2 className="text-2xl font-bold">
                    {selected && isMergedPlaylist(selected) && <MergedIcon className="mr-2 inline size-6 align-[-0.125em]" />}
                    {selected?.name ?? source!.name}
                  </h2>
                  {selected && (
                    <p className="mt-1 text-sm text-neutral-400">
                      {t.app.from} <b>{sourceIds(selected).map(sourceName).join(', ')}</b> · {describeCriteria(selected)}
                    </p>
                  )}
                  {selected?.keepExistingTracks && (
                    <p className="mt-1 inline-block rounded-full border border-accent px-2 py-0.5 text-xs text-accent">
                      {t.app.keepsTracks}
                    </p>
                  )}
                </div>
                {source && targets.some((p) => p.id === source.id) && (
                  <button className="btn" onClick={() => createSmart(source)} disabled={Boolean(sessionError)}>
                    {t.app.addRules}
                  </button>
                )}
                {selected && (
                  <>
                    {mode === 'spotify' && selected.targetId && <OpenInSpotify targetId={selected.targetId} />}
                    <button className="btn" onClick={() => setEditing(selected)} disabled={Boolean(sessionError)}>
                      {t.app.editRules}
                    </button>
                    <button className="btn" onClick={() => removeSmart(selected)} disabled={Boolean(sessionError)}>
                      {t.app.delete}
                    </button>
                  </>
                )}
                {source && mode === 'demo' && (
                  <button className="btn" onClick={() => setAdding(true)}>
                    {t.app.addTrack}
                  </button>
                )}
              </div>
              {selected?.error && (
                <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-red-900 bg-red-950/60 px-3 py-2 text-sm text-red-200">
                  <span className="flex-1">{selected.error}</span>
                  {selected.targetId && !playlists.some((p) => p.id === selected.targetId) && (
                    <button className="btn" onClick={() => recreate(selected)} disabled={Boolean(sessionError)}>
                      {t.app.recreate}
                    </button>
                  )}
                </div>
              )}
              {shown && shown.id === shownId ? (
                <TrackTable
                  key={shown.id}
                  tracks={shown.tracks}
                  provider={provider}
                  playCounts={mode === 'spotify' ? spotifyState?.playCounts : undefined}
                  withPopularity={mode === 'demo'}
                  withAdded={!selected}
                  onRemoveTrack={source && mode === 'demo' ? (track) => removeTrack(source.id, track) : undefined}
                />
              ) : (
                <p className="text-sm text-neutral-500">{selected?.error ? '' : t.app.loadingTracks}</p>
              )}
            </>
          ) : emptyLibrary ? (
            <div className="mx-auto mt-16 max-w-md text-center text-neutral-400">
              <h2 className="mb-2 text-xl font-bold text-white">{t.app.emptyLibrary}</h2>
              <p className="mb-4">
                {t.app.emptyLibraryHint}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button className="btn-primary" onClick={() => void sync(true)} disabled={syncing || syncPaused}>{t.app.checkAgain}</button>
                <button className="btn" onClick={viewDemo} disabled={disconnecting}>{t.app.tryDemo}</button>
              </div>
            </div>
          ) : dataKey ? (
            <Home
              cards={homeCards(smart, sources, playlists, (id) => readCover(id)?.image)}
              tops={tops}
              canCreate={sources.length > 0 && !sessionError}
              onOpen={({ kind, id }) => open({ kind, id })}
              onNew={() => createSmart()}
            />
          ) : (
            <p className="mt-16 text-center text-neutral-400">{syncPaused || error ? '' : t.app.connectingAccount}</p>
          )}
        </main>

        {(activity || drawer) && (
          <SyncLog
            entries={data.log}
            smart={smart}
            docked={activity}
            drawer={drawer}
            onOpen={(id) => (setDrawer(false), open({ kind: 'smart', id }))}
            onClose={() => (drawer ? setDrawer(false) : showActivity(false))}
          />
        )}
      </div>

      {connecting && <ConnectModal onClose={() => setConnecting(false)} />}
      {adding && (
        <AddTrackModal
          library={readDemoLibrary()}
          smart={smart}
          initialPlaylistId={source?.id ?? (!editing ? selected?.sourceId : undefined)}
          preferredSmartId={!editing ? selected?.id : undefined}
          onAdd={addTrack}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}
