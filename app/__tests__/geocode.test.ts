import { geocodeSearch, geocodeSearchStrict, reverseGeocode, setGoogleMapsKey } from '../src/utils/geocode';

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
    expect(mockFetch.mock.calls[0][0]).toContain('overpass');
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

describe('geocode with a Google Maps key', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    setGoogleMapsKey('test-key');
  });
  afterAll(() => {
    setGoogleMapsKey(null);
    (console.warn as jest.Mock).mockRestore?.();
  });

  test('Google is the first source and carries the Android app identity', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          {
            // The live API shape: formattedAddress repeats the place name.
            displayName: { text: 'Phoenix Marketcity' },
            formattedAddress: 'Phoenix Marketcity, Clover Park, Viman Nagar, Pune',
            location: { latitude: 18.5614, longitude: 73.9169 },
          },
        ],
      }),
    });
    await expect(geocodeSearchStrict('phoenix marketcity')).resolves.toEqual([
      { label: 'Phoenix Marketcity, Clover Park, Viman Nagar, Pune', lat: 18.5614, lng: 73.9169 },
    ]);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toContain('places.googleapis.com');
    expect(init.headers['X-Goog-Api-Key']).toBe('test-key');
    // Android-restricted key: the request must identify package + signing cert.
    expect(init.headers['X-Android-Package']).toBe('com.weride');
    expect(init.headers['X-Android-Cert']).toMatch(/^[0-9A-F]{40}$/);
  });

  test('keeps the name when the address does not already contain it', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          {
            displayName: { text: 'Cafe Goodluck' },
            formattedAddress: 'Deccan Gymkhana, Pune',
            location: { latitude: 18.51, longitude: 73.84 },
          },
        ],
      }),
    });
    await expect(geocodeSearchStrict('cafe goodluck')).resolves.toEqual([
      { label: 'Cafe Goodluck, Deccan Gymkhana, Pune', lat: 18.51, lng: 73.84 },
    ]);
  });

  test('falls back to OSM (Photon) when Google has no match', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('places.googleapis.com')) return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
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

  test('along a route: only places on the way, ordered from the start, one call per anchor', async () => {
    // A detailed polyline (18,73) → (19,74), as the routing server returns it.
    const path = Array.from({ length: 11 }, (_, i) => ({ lat: 18 + i * 0.1, lng: 73 + i * 0.1 }));
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          { displayName: { text: 'Far Away Motel' }, location: { latitude: 18.6, longitude: 74.5 } },
          { displayName: { text: 'End Dhaba' }, location: { latitude: 19, longitude: 74 } },
          { displayName: { text: 'Start Cafe' }, location: { latitude: 18, longitude: 73 } },
        ],
      }),
    });
    await expect(geocodeSearchStrict('restaurant', 5, { path })).resolves.toEqual([
      { label: 'Start Cafe', lat: 18, lng: 73 },
      { label: 'End Dhaba', lat: 19, lng: 74 },
    ]);
    // Searched along the whole route, not just one end.
    expect(mockFetch.mock.calls.length).toBe(5);
  });

  test('along a route: a category falls back to Overpass when Google has nothing on it', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('places.googleapis.com')) return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      if (url.includes('overpass')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            elements: [
              { type: 'node', lat: 19.9, lon: 72.2, tags: { name: 'Off Route Pump' } },
              { type: 'node', lat: 19.1, lon: 72.9, tags: { name: 'On Route Pump' } },
            ],
          }),
        });
      }
      return Promise.resolve(ok([]));
    });
    await expect(
      geocodeSearchStrict('fuel station', 5, { path: [{ lat: 19, lng: 72.8 }, { lat: 19.2, lng: 73 }] }),
    ).resolves.toEqual([{ label: 'On Route Pump', lat: 19.1, lng: 72.9 }]);
  });

  test('a rejected Google key degrades to OSM instead of breaking search', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('places.googleapis.com')) {
        return Promise.resolve({
          ok: false,
          status: 403,
          json: async () => ({ error: { message: 'Requests from this Android client application com.weride are blocked.' } }),
        });
      }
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

  test('reverse geocode uses the Google short place name', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          {
            address_components: [
              { long_name: 'Bandra West', types: ['neighborhood'] },
              { long_name: 'Mumbai', types: ['locality'] },
            ],
          },
        ],
      }),
    });
    await expect(reverseGeocode(19.06, 72.83)).resolves.toBe('Bandra West');
    expect(mockFetch.mock.calls[0][0]).toContain('maps.googleapis.com/maps/api/geocode');
  });

  test('reverse geocode falls back to Nominatim when Google finds nothing', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('googleapis')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ results: [] }) });
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ name: 'Viman Nagar' }) });
    });
    await expect(reverseGeocode(18.56, 73.91)).resolves.toBe('Viman Nagar');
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
