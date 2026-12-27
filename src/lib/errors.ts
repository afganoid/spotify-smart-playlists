import { t } from './i18n';

type SpotifyErrorCode =
  | 'invalid_client'
  | 'auth_cancelled'
  | 'auth_state_mismatch'
  | 'auth_expired'
  | 'rate_limited'
  | 'network'
  | 'api_error';

export class SpotifyError extends Error {
  constructor(
    readonly code: SpotifyErrorCode,
    message: string,
    readonly retryAfterSec?: number,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SpotifyError';
  }
}

export const expiredSession = (status?: number) =>
  new SpotifyError('auth_expired', t.errors.expired, undefined, status);

export const rejectedClient = (status?: number) =>
  new SpotifyError('invalid_client', t.errors.unknownClient, undefined, status);

export const spotifyNetworkError = () =>
  new SpotifyError('network', t.errors.network);

export const rateLimited = (seconds: number, waiting = false) =>
  new SpotifyError(
    'rate_limited',
    waiting ? t.errors.mustWait(seconds) : t.errors.retrying(seconds),
    seconds,
    429,
  );

export function retryAfterSeconds(header: string | null) {
  const value = header?.trim();
  if (!value) return 30;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : 30;
  }
  const date = /[a-z]{3}/i.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 30;
}

/** What a rate limit applies to: the same request on any playlist, at any page. */
export const endpoint = (path: string) =>
  path.replace(/^https:\/\/[^/]+/, '').replace(/^\/v1/, '').split('?')[0].replace(/^\/playlists\/[^/]+/, '/playlists/*');
