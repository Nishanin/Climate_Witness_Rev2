import { describe, it, expect } from 'vitest';
import manifestRaw from '../../public/manifest.webmanifest?raw';

describe('PWA Manifest & Asset Specifications', () => {
  const manifest = JSON.parse(manifestRaw);

  it('contains valid, well-formed configuration in manifest.webmanifest', () => {
    expect(manifest.name).toBe('CLIMORA — Verified Climate Intelligence (Pune)');
    expect(manifest.short_name).toBe('CLIMORA');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#0b132b');
    expect(manifest.background_color).toBe('#0b132b');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
  });

  it('declares maskable icon for Android adaptive launcher compatibility', () => {
    const maskableIcon = manifest.icons.find((i: { purpose?: string }) => i.purpose === 'maskable');
    expect(maskableIcon).toBeDefined();
    expect(maskableIcon?.sizes).toBe('512x512');
  });
});
