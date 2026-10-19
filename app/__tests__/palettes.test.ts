/**
 * Palette completeness + theme-id stability (Phase 1/5 of the finish plan).
 *
 * Every shipped palette must carry the same token keys (so no theme silently
 * falls back), every road variant must be complete too, and the persisted
 * theme id ('demo') must survive the "Demo" → "Signage" label rename.
 */
import { THEME_IDS, THEME_LABELS, THEMES } from '../src/theme/palettes';

describe('palettes', () => {
  it('every theme × scheme carries the same token keys, including the road variant', () => {
    const base = Object.keys(THEMES.demo.light).filter((k) => k !== 'road').sort();
    expect(base.length).toBeGreaterThan(10);
    for (const id of THEME_IDS) {
      for (const scheme of ['light', 'dark'] as const) {
        const p = THEMES[id][scheme];
        expect(Object.keys(p).filter((k) => k !== 'road').sort()).toEqual(base);
        expect(Object.keys(p.road).sort()).toEqual(base);
      }
    }
  });

  it('every theme id has a user-visible label', () => {
    for (const id of THEME_IDS) {
      expect(THEME_LABELS[id].name.length).toBeGreaterThan(0);
      expect(THEME_LABELS[id].blurb.length).toBeGreaterThan(0);
    }
  });

  it('the Signage palette keeps the persisted id "demo" (label-only rename)', () => {
    expect(THEMES.demo).toBeDefined();
    expect(THEME_LABELS.demo.name).toBe('Signage');
  });
});
