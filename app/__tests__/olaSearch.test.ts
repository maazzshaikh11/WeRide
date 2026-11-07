/** F3 — map search goes through the server's Ola geocoder; Google is not called. */
import { geocodeSearchStrict, googleProviderForReference, olaServerSearch, reverseGeocode } from '../src/utils/geocode';

type Call = { url: string };

function mockFetchOnce(payload: unknown, ok = true) {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    (mockFetchOnce as unknown as { calls: Call[] }).calls = [
      ...(((mockFetchOnce as unknown as { calls?: Call[] }).calls) ?? []),
      { url: String(url) },
    ];
    return Promise.resolve({ ok, status: ok ? 200 : 503, json: async () => payload });
  });
}

describe('F3 server geocoder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockFetchOnce as unknown as { calls: Call[] }).calls = [];
    mockFetchOnce({ provider: 'ola', results: [{ label: 'Lonavala, Maharashtra', lat: 18.75, lng: 73.4 }] });
  });

  it('forward search posts to /geo/search and returns the server results', async () => {
    const out = await olaServerSearch('Lonavala', 5, { lat: 18.52, lng: 73.85 });
    expect(out).toEqual([{ label: 'Lonavala, Maharashtra', lat: 18.75, lng: 73.4 }]);
    const url = (mockFetchOnce as unknown as { calls: Call[] }).calls[0].url;
    expect(url).toContain('/geo/search?');
    expect(url).toContain('q=Lonavala');
    expect(url).toContain('lat=18.52');
  });

  it('geocodeSearchStrict uses the server and never calls Google', async () => {
    const hits = await geocodeSearchStrict('Lonavala', 5, { proximity: { lat: 18.52, lng: 73.85 } });
    expect(hits[0].label).toBe('Lonavala, Maharashtra');
    const urls = (mockFetchOnce as unknown as { calls: Call[] }).calls.map((c) => c.url);
    expect(urls.some((u) => /googleapis\.com/.test(u))).toBe(false);
    // Google code is still in the build, just dormant.
    expect(typeof googleProviderForReference.forward).toBe('function');
  });

  it('reverse labels come from /geo/reverse', async () => {
    mockFetchOnce({ provider: 'ola', label: 'Kothrud' });
    expect(await reverseGeocode(18.5, 73.8)).toBe('Kothrud');
    expect((mockFetchOnce as unknown as { calls: Call[] }).calls[0].url).toContain('/geo/reverse?');
  });

  it('a rejected server answer returns null instead of inventing a place', async () => {
    mockFetchOnce({ error: 'geocoder unavailable' }, false);
    expect(await olaServerSearch('Lonavala')).toBeNull();
    expect(await reverseGeocode(18.5, 73.8)).toBeNull();
  });
});

describe('F3 device parity: RN\'s URLSearchParams is partial', () => {
  it('still builds the request when URLSearchParams.set throws (Hermes/RN polyfill)', async () => {
    // React Native ships a URLSearchParams whose set() throws "not implemented".
    // The first implementation used it and silently fell back to OSM on device.
    const g = globalThis as unknown as { URLSearchParams: unknown };
    const original = g.URLSearchParams;
    class PartialParams {
      constructor(_init?: unknown) { /* RN ignores it */ }
      set(): never { throw new Error('URLSearchParams.set is not implemented'); }
      toString(): string { return ''; }
    }
    g.URLSearchParams = PartialParams;
    let requestedUrl = '';
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      requestedUrl = String(url);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ results: [{ label: 'Farid Seekh Kabab Center, Mumbai', lat: 19.14, lng: 72.83 }] }),
      });
    });
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- CJS in jest
      const { olaServerSearch: search } = require('../src/utils/geocode') as typeof import('../src/utils/geocode');
      const hits = await search('Farid Seekh Kabab', 5, { lat: 19.15, lng: 72.83 });
      expect(hits?.[0].label).toContain('Farid Seekh Kabab Center');
      expect(requestedUrl).toContain('/geo/search?q=Farid%20Seekh%20Kabab');
      expect(requestedUrl).toContain('lat=19.15');
      expect(requestedUrl).toContain('lng=72.83');
    } finally {
      g.URLSearchParams = original;
    }
  });
});
