import { useEffect, useRef, useState } from 'react';
import { getStaticClientId, getStaticRefreshToken, getStaticSmartPlaylists, importStaticSmartPlaylists } from '../lib/auth';
import { getGithubConfig } from '../lib/githubRules';
import { GithubModal, useGithubStatus } from './GithubModal';
import { lang, LANGUAGES, setLanguage, t } from '../lib/i18n';

interface Props {
  session: string;
  busy: boolean;
  onRulesChanged?(): void;
  /** Present while showing the Spotify account. */
  account?: { disconnecting: boolean; onViewDemo(): void; onDisconnect(): void };
}

/** The hamburger menu: the account's actions, what GitHub Actions needs and the language. */
export function HeaderMenu(props: Props) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [github, setGithub] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setNotice('');
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onPointer = (e: PointerEvent) => !root.current?.contains(e.target as Node) && close();
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div className="relative" ref={root}>
      <button
        className="btn max-lg:border-transparent max-lg:bg-transparent max-lg:px-0 max-lg:text-white max-lg:hover:bg-raised"
        type="button"
        aria-label={t.menu.label}
        aria-expanded={open}
        aria-controls="header-menu"
        onClick={() => (setOpen(!open), setNotice(''))}
      >
        <span aria-hidden="true" className="max-lg:hidden">☰</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7 lg:hidden" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      {open && (
        <MenuItems
          {...props}
          onGithub={() => (setOpen(false), setGithub(true))}
          account={props.account && {
            ...props.account,
            onViewDemo: () => (setOpen(false), props.account!.onViewDemo()),
            onDisconnect: () => (setOpen(false), props.account!.onDisconnect()),
          }}
          notice={notice}
          setNotice={setNotice}
        />
      )}
      {github && <GithubModal session={props.session} onSaved={props.onRulesChanged} onClose={() => setGithub(false)} />}
    </div>
  );
}

export function MenuItems({ session, busy, onRulesChanged, onGithub, account, notice, setNotice }: Props & { onGithub?(): void; notice: string; setNotice(notice: string): void }) {
  const clientId = getStaticClientId();
  const hasToken = Boolean(getStaticRefreshToken(session));
  const picker = useRef<HTMLInputElement>(null);
  const github = useGithubStatus();
  const configured = Boolean(getGithubConfig());

  async function upload(file: File | undefined) {
    if (!file) return;
    try {
      const { added, updated } = await importStaticSmartPlaylists(session, await file.text());
      setNotice(t.menu.imported(added, updated));
      onRulesChanged?.();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  function download() {
    const lists = getStaticSmartPlaylists(session);
    if (!lists) {
      setNotice(t.menu.unknownAccount);
      return;
    }
    if (lists.some((list) => !list.targetId)) {
      setNotice(t.menu.syncBeforeExport);
      return;
    }
    const definitions = lists.map(({ lastSync: _lastSync, trackCount: _trackCount, error: _error, ...list }) => list);
    const url = URL.createObjectURL(new Blob([JSON.stringify(definitions, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'smart-playlists.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setNotice(t.menu.exported);
  }

  async function copy(value: string | null, copied: string, missing: string) {
    if (!value) {
      setNotice(missing);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setNotice(copied);
    } catch {
      setNotice(t.menu.copyFailed);
    }
  }

  return (
    <div
      id="header-menu"
      className="absolute right-0 z-20 mt-2 flex max-h-[calc(100dvh-6rem)] overflow-y-auto w-72 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-line bg-panel p-2 text-sm shadow-2xl"
    >
      {account && (
        <>
          <button className="menu-item" type="button" onClick={account.onViewDemo} disabled={account.disconnecting}>
            {t.menu.viewDemo}
          </button>
          <button className="menu-item" type="button" onClick={account.onDisconnect} disabled={account.disconnecting}>
            {t.menu.disconnect}
          </button>
        </>
      )}
      {(clientId || hasToken || configured) && (
        <details>
          <summary className="cursor-pointer select-none rounded-md px-3 py-2 text-neutral-400 hover:bg-raised hover:text-neutral-200">{t.menu.advanced}</summary>
          <div className="flex flex-col">
          {clientId && (
            <button
              className="menu-item"
              type="button"
              onClick={() => void copy(getStaticClientId(), t.menu.clientIdCopied, t.menu.noClientId)}
            >
              {t.menu.copyClientId}
            </button>
          )}
          {hasToken && (
            <>
              <button
                className="menu-item"
                type="button"
                onClick={() => void copy(
                  getStaticRefreshToken(session),
                  t.menu.tokenCopied,
                  t.menu.reconnectForToken,
                )}
              >
                {t.menu.copyToken}
              </button>
              <button className="menu-item" type="button" onClick={download} disabled={busy}>{t.menu.exportRules}</button>
              <button className="menu-item" type="button" onClick={() => picker.current?.click()} disabled={busy}>{t.menu.importRules}</button>
              <input
                ref={picker}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  void upload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </>
          )}
          {(hasToken || configured) && (
            <button className="menu-item" type="button" onClick={onGithub}>{t.menu.saveToGithub}</button>
          )}
          {configured && github.message && (
            <div className={`px-3 py-1 ${github.kind === 'error' ? 'text-red-300' : 'text-neutral-400'}`}>{github.message}</div>
          )}
          </div>
        </details>
      )}
      <div role="group" aria-label={t.menu.language} className="flex items-center gap-1 px-3 py-1">
        <span className="mr-auto text-neutral-400">{t.menu.language}</span>
        {[...LANGUAGES].sort().map((code) => (
          <button
            key={code}
            type="button"
            className={`cursor-pointer rounded-md px-2 py-1 uppercase hover:bg-raised max-lg:min-h-11 max-lg:min-w-11 ${code === lang ? 'bg-raised font-semibold text-accent' : 'text-neutral-400'}`}
            aria-pressed={code === lang}
            onClick={() => code !== lang && setLanguage(code)}
          >
            {code}
          </button>
        ))}
      </div>
      <div role="status" className="px-3 py-2 empty:hidden">{notice}</div>
    </div>
  );
}
