import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from './lib/locales/en';
import { es } from './lib/locales/es';

function browser(languages: string[], stored: Record<string, string> = {}) {
  const items = new Map(Object.entries(stored));
  vi.resetModules();
  vi.stubGlobal('navigator', { languages, language: languages[0] });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
  vi.stubGlobal('window', { location: { hostname: 'example.test', origin: 'https://example.test', pathname: '/' } });
}

const renderApp = async () => {
  const { default: App } = await import('./App');
  return renderToStaticMarkup(<App loginError={null} />);
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('language', () => {
  it.each([
    ['es', 'es'], ['es-AR', 'es'], ['ES-es', 'es'], ['en-US', 'en'], ['pt-BR', 'en'], ['est', 'en'], ['', 'en'], [undefined, 'en'],
  ])('reads %s as %s', async (preferred, expected) => {
    const { detectLanguage } = await import('./lib/i18n');
    expect(detectLanguage(preferred)).toBe(expected);
  });

  it.each([
    ['es-AR', 'en', 'en'],
    ['en-US', 'es', 'es'],
    ['es-AR', 'fr', 'en'],
  ])('lets the saved choice win over a %s browser (%s)', async (preferred, saved, expected) => {
    browser([preferred], { 'ssp.lang': JSON.stringify(saved) });
    expect((await import('./lib/i18n')).lang).toBe(expected);
  });

  it('saves the language picked and reloads with it', async () => {
    browser(['es-AR']);
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    (await import('./lib/i18n')).setLanguage('en');
    expect(localStorage.getItem('ssp.lang')).toBe('"en"');
    expect(reload).toHaveBeenCalledOnce();
    vi.resetModules();
    const next = await import('./lib/i18n');
    expect([next.lang, next.t.appName]).toEqual(['en', 'Smart Playlists']);
  });

  it('offers both languages in the menu, marking the one shown', async () => {
    browser(['es-AR'], { 'ssp.lang': '"en"' });
    const { MenuItems } = await import('./components/HeaderMenu');
    const html = renderToStaticMarkup(<MenuItems session="s" busy={false} notice="" setNotice={() => {}} />);
    expect(html).toMatch(/aria-label="Language".*aria-pressed="true">en<.*aria-pressed="false">es</);
  });

  it('follows the first browser language only', async () => {
    browser(['en-US', 'es-AR']);
    expect((await import('./lib/i18n')).lang).toBe('en');
  });

  it('shows the app in English', async () => {
    browser(['en-US']);
    const html = await renderApp();
    for (const text of ['Smart Playlists', 'DEMO MODE', 'Sync now', 'Connect Spotify', 'Source lists', 'Activity', 'Hide activity panel']) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/[áéíóúñ¿¡]|Listas|Sincroniz/);
  });

  it('shows the app in Spanish to a Spanish browser', async () => {
    browser(['es-AR']);
    const html = await renderApp();
    for (const text of ['Playlists inteligentes', 'MODO DEMO', 'Sincronizar ahora', 'Listas origen', 'Actividad']) {
      expect(html).toContain(text);
    }
  });

  it('names countries in the language shown and still matches them in both', async () => {
    browser(['en-GB']);
    const { countryName, countryNames } = await import('./lib/countries');
    expect(countryName('GB')).toBe('United Kingdom');
    expect(countryNames('GB')).toEqual(['Reino Unido', 'United Kingdom', 'GB']);
  });

  it('translates the activity saved in Spanish', async () => {
    browser(['en-US']);
    const { logMessage } = await import('./lib/i18n');
    expect(logMessage('Playlist creada con 1 temas')).toBe('Playlist created with 1 track');
    expect(logMessage('+2 agregados, −1 quitados')).toBe('+2 added, −1 removed');
    expect(logMessage('−3 quitados')).toBe('−3 removed');
    expect(logMessage('orden actualizado')).toBe('order updated');
    expect(logMessage('Something else')).toBe('Something else');
  });

  it('has the same texts in both dictionaries', () => {
    const keys = (value: object, path = ''): string[] => Object.entries(value).flatMap(([key, child]) =>
      typeof child === 'object' && !Array.isArray(child) ? keys(child, `${path}${key}.`) : `${path}${key}`);
    expect(keys(es)).toEqual(expect.arrayContaining(keys(en)));
    expect(keys(es)).toHaveLength(keys(en).length);
  });
});

describe('stacked header', () => {
  it('joins the logo\'s row with sync, as an icon, next to the menu', async () => {
    browser(['en-US']);
    const html = await renderApp();
    expect(html).toMatch(/<button class="btn relative order-2 max-lg:w-11 max-lg:border-accent max-lg:px-0 max-lg:text-accent" title="Sync now"><span aria-hidden="true" class="max-lg:hidden">⟳<\/span><svg aria-hidden="true"[^>]*class="size-6 lg:hidden"[^>]*><path[^>]*><\/path><\/svg> <span class="max-lg:sr-only">Sync now</);
    expect(html).toContain('<div class="flex items-center gap-2 lg:order-4 max-lg:contents">');
    expect(html).toContain('<div class="max-lg:order-3">');
    expect(html).toMatch(/class="btn max-lg:hidden [^"]*" aria-label="Home"/);
    expect(html).toMatch(/max-lg:basis-full[^"]*" role="status"/);
  });

  it('keeps only the first row stuck, leaving the status to scroll away', async () => {
    browser(['en-US']);
    const html = await renderApp();
    expect(html).toMatch(/<header class="max-lg:contents [^"]*"><div class="max-lg:sticky max-lg:top-0 [^"]*lg:contents">/);
    expect(html.indexOf('role="status"')).toBeGreaterThan(html.indexOf('class="max-lg:order-3"'));
  });
});

describe('activity panel', () => {
  it('has a button of its own for narrow screens, which start with it closed', async () => {
    browser(['en-US']);
    const html = await renderApp();
    expect(html).toMatch(/class="btn max-lg:px-0 [^"]*lg:hidden" aria-label="Show activity panel"/);
    expect(html).toMatch(/<aside id="activity" class="[^"]*max-lg:hidden"/);
    expect(html).not.toContain('aria-modal');
  });

  it('slides over a narrow screen as a dialog with a backdrop and a close button', async () => {
    browser(['en-US']);
    const { SyncLog } = await import('./components/SyncLog');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(<SyncLog entries={[]} drawer docked={false} onClose={() => {}} />);
    expect(html).toContain('data-backdrop');
    expect(html).toMatch(/<aside id="activity" role="dialog" aria-modal="true" aria-label="Activity" class="[^"]*lg:hidden [^"]*max-lg:fixed/);
    expect(html).toContain('aria-label="Hide activity panel"');
  });

  it('is open until the user hides it', async () => {
    browser(['en-US']);
    const html = await renderApp();
    expect(html).toContain('<aside id="activity"');
    expect(html).toMatch(/aria-label="Hide activity panel"[^>]*aria-pressed="true"/);
  });

  it('stays hidden after a reload, and can be shown again', async () => {
    browser(['en-US'], { 'ssp.activityOpen': 'false' });
    const html = await renderApp();
    expect(html).not.toContain('<aside id="activity"');
    expect(html).not.toContain('href="#activity"');
    expect(html).toMatch(/aria-label="Show activity panel"[^>]*aria-pressed="false"/);
  });
});

describe('page layout', () => {
  it('fills the window on desktop, leaving the scrolling to the columns', async () => {
    browser(['en-US']);
    const html = await renderApp();
    expect(html).toMatch(/<div class="flex min-h-screen flex-col lg:relative lg:h-dvh lg:min-h-0 lg:overflow-hidden"/);
    expect(html).toContain('class="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden"');
    expect(html).toMatch(/<main class="relative min-h-0 [^"]*overflow-auto/);
  });
});
