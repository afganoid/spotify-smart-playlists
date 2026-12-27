import { lang, LANGUAGES } from './i18n';

const namesIn = (locale: string) => {
  const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
  return (code: string): string | undefined => {
    try {
      return names.of(code);
    } catch {
      return undefined;
    }
  };
};

const lookups = LANGUAGES.map(namesIn);
const shown = namesIn(lang);
const english = namesIn('en');

export const countryName = (code: string) => shown(code) ?? code;

/** Whether the text is an ISO code, which must not be searched for inside names: “AR” is not Dinamarca. */
export const isCountryCode = (text: string) => /^[a-z]{2}$/i.test(text) && Boolean(english(text.toUpperCase()));

/** Every way a rule can name the country. */
export const countryNames = (code: string) => [...lookups.map((names) => names(code)), code].filter((name): name is string => Boolean(name));
