import { geocodeSearch, geocodeSearchStrict, googleProviderForReference, reverseGeocode, setGoogleMapsKey } from '../src/utils/geocode';

const mockFetch = jest.fn();
(globalThis as any).fetch = mockFetch;

const ok = (features: unknown[]) => ({ ok: true, status: 200, json: async () => ({ features }) });

describe('geocode', () => {
  beforeEach(() => mockFetch.mockReset());

  test('strict: maps OSM Photon features', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('photon')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            features: [{ properties: { name: 'Pune', city: 'Maharashtra', country: 'India' }, geometry: { coordinates: [73.85, 18.52] } }],
          }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });
    await expect(geocodeSearchStrict('pune')).resolves.toEqual([
      { label: 'Pune, Maharashtra, India', lat: 18.52, lng: 73.85 },
    ]);
  });

  test('strict: Nominatim answers when Photon has no match', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('photon')) return Promise.resolve(ok([]));
      if (url.includes('nominatim')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => [{ display_name: 'AP shah Institute of Technology, Thane, India', lat: '19.22', lon: '72.97' }],
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });
    await expect(geocodeSearchStrict('AP Shah Institute of Technology')).resolves.toEqual([
      { label: 'AP shah Institute of Technology, Thane, India', lat: 19.22, lng: 72.97 },
    ]);
  });

  test('strict: a category along a path uses Overpass and returns real POIs', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('overpass')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ elements: [{ type: 'node', lat: 19.1, lon: 72.9, tags: { name: 'HP Petrol' } }] }),
        });
      }
      return Promise.resolve(ok([]));
    });
    await expect(
      geocodeSearchStrict('fuel station', 5, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] }),
    ).resolves.toEqual([{ label: 'HP Petrol', lat: 19.1, lng: 72.9 }]);
    // F3: the server geocoder is asked first; Overpass is the fallback that answers here.
    expect(mockFetch.mock.calls.some((c) => String(c[0]).includes('overpass'))).toBe(true);
  });

  test('fuel search includes mapped areas but excludes stops outside the route ends or corridor', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('overpass')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ elements: [
        { type: 'way', center: { lat: 19.15, lon: 72.95 }, tags: { name: 'Later pump' } },
        { type: 'node', lat: 19.05, lon: 72.85, tags: { name: 'Earlier pump' } },
        { type: 'node', lat: 18.99, lon: 72.79, tags: { name: 'Before start' } },
        { type: 'node', lat: 19.21, lon: 73.01, tags: { name: 'After end' } },
        { type: 'node', lat: 19.10, lon: 73.2, tags: { name: 'Far away' } },
      ] }) });
      return Promise.resolve(ok([]));
    });
    const result = await geocodeSearchStrict('petrol pump', 60, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] });
    expect(result.map((r) => r.label)).toEqual(['Earlier pump', 'Later pump']);
    expect(decodeURIComponent(mockFetch.mock.calls[0][0])).toContain('nwr["amenity"="fuel"](around:5000');
  });

  test('category provider failures are reported as unavailable rather than no results', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    await expect(geocodeSearchStrict('cafe', 60, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] })).rejects.toThrow('unavailable');
  });

  test('bounded category results are spread from the start to the destination', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ elements: Array.from({ length: 10 }, (_, i) => ({
      lat: 19 + (i + 1) * 0.01, lon: 72.8 + (i + 1) * 0.01, tags: { name: `Pump ${i + 1}` },
    })) }) });
    const result = await geocodeSearchStrict('petrol pump', 3, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] });
    expect(result.map((r) => r.label)).toEqual(['Pump 1', 'Pump 6', 'Pump 10']);
  });

  test('Google route search returns only stops within the selected route', async () => {
    setGoogleMapsKey('test-google-key');
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('places.googleapis.com')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ places: [
        { displayName: { text: 'On route' }, location: { latitude: 19.1, longitude: 72.9 } },
        { displayName: { text: 'Beyond destination' }, location: { latitude: 19.21, longitude: 73.01 } },
      ] }) });
      throw new Error('Unexpected provider');
    });
    try {
      const result = await geocodeSearchStrict('petrol pump', 60, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] });
      expect(result.map((r) => r.label)).toEqual(['On route']);
      const request = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(request.searchAlongRouteParameters.polyline.encodedPolyline).toBeTruthy();
      expect(request.maxResultCount).toBe(20);
    } finally { setGoogleMapsKey(null); }
  });

  test('strict: no features resolves to [] (a real "no results")', async () => {
    mockFetch.mockResolvedValue(ok([]));
    await expect(geocodeSearchStrict('zzzzzz')).resolves.toEqual([]);
  });

  test('strict: short query does not hit the network', async () => {
    await expect(geocodeSearchStrict('ab')).resolves.toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test('strict: throws on network failure and on HTTP error', async () => {
    // Both OSM sources have to fail for the search to count as unavailable.
    mockFetch.mockRejectedValue(new Error('offline'));
    await expect(geocodeSearchStrict('pune')).rejects.toThrow('offline');
    mockFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    await expect(geocodeSearchStrict('pune')).rejects.toThrow(/500/);
  });

  test('one OSM source failing still answers from the other', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('photon')) return Promise.reject(new Error('photon down'));
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => [{ display_name: 'Lonavala, Maharashtra, India', lat: '18.75', lon: '73.4' }],
      });
    });
    await expect(geocodeSearchStrict('lonavala')).resolves.toEqual([
      { label: 'Lonavala, Maharashtra, India', lat: 18.75, lng: 73.4 },
    ]);
  });

  test('geocodeSearch still swallows failures', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    await expect(geocodeSearch('pune')).resolves.toEqual([]);
    mockFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    await expect(geocodeSearch('pune')).resolves.toEqual([]);
  });
});

describe('Google is dormant for map results (F3)', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    setGoogleMapsKey('test-key');
  });
  afterAll(() => {
    setGoogleMapsKey(null);
    (console.warn as jest.Mock).mockRestore?.();
  });

  test('search never calls Google, even with a key configured', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [{ label: 'Phoenix Marketcity, Pune', lat: 18.5614, lng: 73.9169 }],
      }),
    });
    await expect(geocodeSearchStrict('phoenix marketcity')).resolves.toEqual([
      { label: 'Phoenix Marketcity, Pune', lat: 18.5614, lng: 73.9169 },
    ]);
    const urls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('googleapis.com'))).toBe(false);
    expect(urls.some((u) => u.includes('/geo/search'))).toBe(true);
  });

  test('the Google adapter still parses places when called directly (kept for reference)', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          {
            displayName: { text: 'Phoenix Marketcity' },
            formattedAddress: 'Phoenix Marketcity, Clover Park, Viman Nagar, Pune',
            location: { latitude: 18.5614, longitude: 73.9169 },
          },
        ],
      }),
    });
    const hits = await googleProviderForReference.forward('phoenix marketcity', 5);
    expect(hits[0]).toEqual({
      label: 'Phoenix Marketcity, Clover Park, Viman Nagar, Pune',
      lat: 18.5614,
      lng: 73.9169,
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toContain('places.googleapis.com');
    expect(init.headers['X-Goog-Api-Key']).toBe('test-key');
    expect(init.headers['X-Android-Package']).toBe('com.weride');
  });

  test('reverse labels also skip Google and use the server', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ label: 'Bandra West' }) });
    await expect(reverseGeocode(19.06, 72.83)).resolves.toBe('Bandra West');
    const urls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('googleapis.com'))).toBe(false);
    expect(urls[0]).toContain('/geo/reverse');
  });
});

describe('only two data providers', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setGoogleMapsKey('test-key');
  });
  afterAll(() => setGoogleMapsKey(null));

  test('place search and reverse geocoding never call a Mapbox data API', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    await geocodeSearchStrict('pune').catch(() => undefined);
    await reverseGeocode(19.06, 72.83).catch(() => undefined);
    const urls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some((u) => u.includes('api.mapbox.com'))).toBe(false);
  });
});
