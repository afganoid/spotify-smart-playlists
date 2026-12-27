import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import manifestText from '../public/manifest.webmanifest?raw';
import { Logo } from './components/Logo';

// Only the paths are needed, so nothing is loaded.
const files = Object.keys(import.meta.glob('../public/**/*'));
const inPublic = (path: string) => files.includes(`../public/${path}`);

describe('brand', () => {
  it('shows the two-line wordmark for dark backgrounds, named Smart Playlists', () => {
    const html = renderToStaticMarkup(<Logo />);
    expect(html).toContain('alt="Smart Playlists"');
    const src = /src="\/([^"]+)"/.exec(html)![1];
    expect(src).toBe('assets/brand/logos/logo-stacked-dark-white.svg');
    expect(inPublic(src)).toBe(true);
  });

  it('links icons and a manifest that exist, under whatever base the site is served from', () => {
    const links = [...page.matchAll(/<link [^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toHaveLength(5);
    for (const href of links) {
      expect(href.startsWith('%BASE_URL%')).toBe(true);
      expect(inPublic(href.replace('%BASE_URL%', ''))).toBe(true);
    }
  });

  it('offers the Android icons, plain and maskable', () => {
    const manifest = JSON.parse(manifestText);
    expect([manifest.name, manifest.start_url, manifest.scope]).toEqual(['Smart Playlists', './', './']);
    expect(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`)).toEqual([
      '192x192 any', '512x512 any', '192x192 maskable', '512x512 maskable',
    ]);
    for (const icon of manifest.icons) expect(inPublic(icon.src)).toBe(true);
  });
});
