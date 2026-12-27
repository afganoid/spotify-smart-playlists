import { en } from './locales/en';
import { es } from './locales/es';
import { load, save } from './storage';

export type Messages = typeof en;

/** A new language is one file in `locales` and one entry here. */
const dictionaries = { es, en } satisfies Record<string, Messages>;

export type Language = keyof typeof dictionaries;

export const LANGUAGES = Object.keys(dictionaries) as Language[];

/** The browser's first language if there is a dictionary for it, otherwise English. */
export function detectLanguage(preferred: string | undefined): Language {
  const code = preferred?.split('-')[0].toLowerCase() ?? '';
  return Object.hasOwn(dictionaries, code) ? (code as Language) : 'en';
}

const chosen = typeof window === 'undefined' ? null : load<string | null>('lang', () => null);

/** The one picked in the menu, else the browser's. Fixed for the life of the page. */
export const lang = detectLanguage(chosen ?? globalThis.navigator?.languages?.[0] ?? globalThis.navigator?.language);

export const t: Messages = dictionaries[lang];

/** Reloads so that every text, including those built at load, changes at once. */
export function setLanguage(next: Language) {
  save('lang', next);
  window.location.reload();
}

/** Activity saved by earlier versions, which only wrote Spanish. */
export function logMessage(message: string) {
  const created = /^Playlist creada con (\d+) temas$/.exec(message);
  if (created) return t.log.created(Number(created[1]));
  if (message === 'orden actualizado') return t.log.reordered;
  const changed = /^(?:\+(\d+) agregados)?(?:, )?(?:−(\d+) quitados)?$/.exec(message);
  if (!message || !changed) return message;
  return [changed[1] && t.log.added(Number(changed[1])), changed[2] && t.log.removed(Number(changed[2]))].filter(Boolean).join(', ');
}
