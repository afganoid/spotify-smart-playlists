import { useEffect, useRef, useState } from 'react';
import { getStaticClientId, getStaticRefreshToken, getStaticSmartPlaylists, importStaticSmartPlaylists } from '../lib/auth';
import { getGithubConfig } from '../lib/githubRules';
import { GithubModal, useGithubStatus } from './GithubModal';

interface Props {
  session: string;
  busy: boolean;
  onRulesChanged?(): void;
  /** Present while showing the Spotify account. */
  account?: { disconnecting: boolean; onViewDemo(): void; onDisconnect(): void };
}

/** The hamburger menu: the account's actions and what GitHub Actions needs. Hidden while it would be empty. */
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

  if (!github && !props.account && !getStaticClientId() && !getStaticRefreshToken(props.session) && !getGithubConfig()) return null;

  return (
    <div className="relative" ref={root}>
      <button
        className="btn"
        type="button"
        aria-label="Menú"
        aria-expanded={open}
        aria-controls="header-menu"
        onClick={() => (setOpen(!open), setNotice(''))}
      >
        ☰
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
      setNotice(`Reglas importadas: ${added} nuevas, ${updated} actualizadas.`);
      onRulesChanged?.();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  function download() {
    const lists = getStaticSmartPlaylists(session);
    if (!lists) {
      setNotice('Todavía no se puede saber de qué cuenta son las reglas. Probá cuando Spotify responda.');
      return;
    }
    if (lists.some((list) => !list.targetId)) {
      setNotice('Sincronizá tus playlists en Spotify antes de exportarlas.');
      return;
    }
    const definitions = lists.map(({ lastSync: _lastSync, trackCount: _trackCount, error: _error, ...list }) => list);
    const url = URL.createObjectURL(new Blob([JSON.stringify(definitions, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'smart-playlists.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setNotice('Archivo de reglas descargado.');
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
      setNotice('No se pudo copiar. Revisá los permisos del portapapeles.');
    }
  }

  return (
    <div
      id="header-menu"
      className="absolute right-0 z-20 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-line bg-panel p-2 text-sm shadow-2xl"
    >
      {account && (
        <>
          <button className="menu-item" type="button" onClick={account.onViewDemo} disabled={account.disconnecting}>
            Ver demo
          </button>
          <button className="menu-item" type="button" onClick={account.onDisconnect} disabled={account.disconnecting}>
            Desconectar
          </button>
        </>
      )}
      {(clientId || hasToken || configured) && (
        <details>
          <summary className="cursor-pointer select-none rounded-md px-3 py-2 text-neutral-400 hover:bg-raised hover:text-neutral-200">Avanzado</summary>
          <div className="flex flex-col">
          {clientId && (
            <button
              className="menu-item"
              type="button"
              onClick={() => void copy(getStaticClientId(), 'Client ID copiado.', 'No hay un Client ID guardado.')}
            >
              Copiar Client ID
            </button>
          )}
          {hasToken && (
            <>
              <button
                className="menu-item"
                type="button"
                onClick={() => void copy(
                  getStaticRefreshToken(session),
                  'Token copiado. Pegalo solo en el secreto SPOTIFY_REFRESH_TOKEN de GitHub Actions.',
                  'Volvé a conectar Spotify antes de copiar el token.',
                )}
              >
                Copiar token de renovación
              </button>
              <button className="menu-item" type="button" onClick={download} disabled={busy}>Exportar reglas</button>
              <button className="menu-item" type="button" onClick={() => picker.current?.click()} disabled={busy}>Importar reglas</button>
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
            <button className="menu-item" type="button" onClick={onGithub}>Guardar reglas en GitHub</button>
          )}
          {configured && github.message && (
            <div className={`px-3 py-1 ${github.kind === 'error' ? 'text-red-300' : 'text-neutral-400'}`}>{github.message}</div>
          )}
          </div>
        </details>
      )}
      <div role="status" className="px-3 py-2 empty:hidden">{notice}</div>
    </div>
  );
}
