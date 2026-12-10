/** loadOlaStyle: key injection + vector-source TileJSON inlining (offline, fetch mocked). */
const STYLE = {
  version: 8,
  glyphs: 'https://tiles/fonts/{fontstack}/{range}.pbf',
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles/planet.json' },
    already: { type: 'vector', tiles: ['https://tiles/{z}/{x}/{y}.pbf?api_key=old'] },
  },
};
const TILEJSON = {
  tiles: ['https://tiles/data/planet/{z}/{x}/{y}.pbf'],
  bounds: [-180, -85, 180, 85],
};

describe('olaStyle', () => {
  beforeEach(() => {
    (global as { fetch?: unknown }).fetch = jest
      .fn()
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => STYLE }))
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => TILEJSON }));
  });

  it('keys every URL and inlines vector TileJSONs (no url sources left)', async () => {
    // requireActual: jest.setup.js mocks this module to keep other suites offline.
    const { loadOlaStyle } = jest.requireActual('../src/services/olaStyle');
    const s = await loadOlaStyle('default-light-standard', 'KEY');

    expect(s.glyphs).toContain('api_key=KEY');
    const open = s.sources.openmaptiles as Record<string, unknown>;
    expect(open.url).toBeUndefined();
    expect((open.tiles as string[])[0]).toBe(
      'https://tiles/data/planet/{z}/{x}/{y}.pbf?api_key=KEY',
    );
    expect(open.bounds).toEqual(TILEJSON.bounds);
    const already = s.sources.already as Record<string, unknown>;
    expect(already.tiles).toEqual(['https://tiles/{z}/{x}/{y}.pbf?api_key=old']);
  });

  it('loads a saved style without network after a restart', async () => {
    const { getLocalMMKV } = require('../src/services/secureStorage');
    const cached = { version: 8, sources: {}, layers: [] };
    getLocalMMKV('ola_map_styles_v1').set('offline-style:KEY', JSON.stringify(cached));
    (global.fetch as jest.Mock).mockClear();
    const { loadOlaStyle } = jest.requireActual('../src/services/olaStyle');
    expect(await loadOlaStyle('offline-style', 'KEY')).toEqual(cached);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
