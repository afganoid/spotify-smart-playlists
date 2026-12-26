import { useState, useSyncExternalStore } from 'react';
import { getStaticAccountId, reconcileRules } from '../lib/auth';
import {
  clearGithubConfig, DEFAULT_BRANCH, DEFAULT_REPO, getGithubConfig, getGithubStatus, NEW_TOKEN_URL, saveGithubConfig,
  subscribeGithub,
} from '../lib/githubRules';
import { Modal } from './Modal';

export const useGithubStatus = () => useSyncExternalStore(subscribeGithub, getGithubStatus, getGithubStatus);

export function GithubModal({ session, onSaved, onClose }: { session: string; onSaved?(): void; onClose(): void }) {
  const [config, setConfig] = useState(getGithubConfig);
  // A token saved under another Spotify account is never carried over to this one.
  const saved = config && config.account === getStaticAccountId(session) ? config : null;
  const [token, setToken] = useState('');
  const [repo, setRepo] = useState(config?.repo ?? DEFAULT_REPO);
  const [branch, setBranch] = useState(config?.branch ?? DEFAULT_BRANCH);
  const [error, setError] = useState('');
  const status = useGithubStatus();

  const submit = () => {
    const account = getStaticAccountId(session);
    if (!account) {
      setError('Todavía no se puede saber de qué cuenta son las reglas. Probá cuando Spotify responda.');
      return;
    }
    try {
      saveGithubConfig({ token: token || saved?.token || '', repo, branch, account });
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setConfig(getGithubConfig());
    setToken('');
    setError('');
    // Works even while Spotify is refusing requests; the sync that follows covers the rest.
    void reconcileRules(session);
    onSaved?.();
  };

  return (
    <Modal title="Guardar reglas en GitHub" onClose={onClose}>
      <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-neutral-300">
        <li>
          Creá un{' '}
          <a className="text-accent underline" href={NEW_TOKEN_URL} target="_blank" rel="noreferrer">
            token de acceso personal (fine-grained)
          </a>
          .
        </li>
        <li>En “Repository access” elegí solo {DEFAULT_REPO}.</li>
        <li>En “Permissions” dale “Contents: Read and write”, y nada más.</li>
        <li>Pegalo acá. Queda guardado solo en este navegador.</li>
      </ol>
      <form
        className="flex flex-col gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          className="field"
          type="password"
          autoComplete="off"
          aria-label="Token de GitHub"
          placeholder={saved ? 'Token guardado (pegá otro para cambiarlo)' : 'Token de GitHub'}
          value={token}
          onChange={(e) => (setToken(e.target.value), setError(''))}
        />
        <label className="flex items-center gap-2">
          <span className="w-24 shrink-0">Repositorio</span>
          <input className="field min-w-0 flex-1" value={repo} onChange={(e) => setRepo(e.target.value)} />
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24 shrink-0">Rama</span>
          <input className="field min-w-0 flex-1" value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          {config && (
            <button className="btn" type="button" onClick={() => (clearGithubConfig(), setConfig(null), setToken(''))}>
              Quitar token
            </button>
          )}
          <button className="btn-primary" disabled={!token.trim() && !saved}>Guardar</button>
        </div>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      {config && status.message && (
        <p role="status" className={`mt-3 text-sm ${status.kind === 'error' ? 'text-red-300' : 'text-neutral-300'}`}>
          {status.message}
        </p>
      )}
    </Modal>
  );
}
