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
