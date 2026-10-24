/** fetchTurnIce — the crew voice relay credentials are minted by the backend at
 *  join time (`GET /vox/turn`), so the shared TURN secret is not in the APK.
 *  They are cached until shortly before they expire, and any failure degrades
 *  the channel to STUN-only instead of failing the join. */
jest.mock('../src/services/idToken', () => ({ authedFetch: jest.fn() }));

import { authedFetch } from '../src/services/idToken';
import { __resetTurnCacheForTests, fetchTurnIce } from '../src/services/turnService';

const mockAuthedFetch = authedFetch as jest.Mock;
const BASE = 'http://server:3000';

const okBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  urls: ['turn:1.2.3.4:3478'],
  username: String(Math.floor(Date.now() / 1000) + 3600),
  credential: 'hmac-cred',
  ttl: 3600,
  ...overrides,
});
const res = (body: unknown, status = 200): { ok: boolean; status: number; json: () => Promise<unknown> } => ({
  ok: status < 400,
  status,
  json: async () => body,
});

let warned: jest.SpyInstance;

beforeEach(() => {
  mockAuthedFetch.mockReset();
  __resetTurnCacheForTests();
  warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => warned.mockRestore());

describe('fetchTurnIce (minted crew voice relay)', () => {
  it('builds the relay config the Vox client consumes and reuses it until it expires', async () => {
    const body = okBody();
    mockAuthedFetch.mockResolvedValue(res(body));

    const ice = await fetchTurnIce(BASE);

    expect(mockAuthedFetch.mock.calls[0][0]).toBe(`${BASE}/vox/turn`);
    expect(ice?.turnServers).toEqual([{
      urls: ['turn:1.2.3.4:3478', 'turn:1.2.3.4:3478?transport=tcp'],
      username: body.username,
      credential: 'hmac-cred',
    }]);

    // A second join moments later reuses the minted credential (one request).
    await expect(fetchTurnIce(BASE)).resolves.toEqual(ice);
    expect(mockAuthedFetch).toHaveBeenCalledTimes(1);
    expect(warned).not.toHaveBeenCalled();
  });

  it.each([
    ['a 503 (TURN not configured on the server)', () => mockAuthedFetch.mockResolvedValue(res({ error: 'turn not configured' }, 503))],
    ['a payload without a credential', () => mockAuthedFetch.mockResolvedValue(res(okBody({ credential: undefined })))],
    ['a payload without urls', () => mockAuthedFetch.mockResolvedValue(res(okBody({ urls: [] })))],
    ['a network error', () => mockAuthedFetch.mockRejectedValue(new Error('offline'))],
  ])('keeps the channel STUN-only on %s, warning once', async (_label, arrange) => {
    arrange();

    // undefined is what makes the Vox client build with no turnServers → STUN only.
    await expect(fetchTurnIce(BASE)).resolves.toBeUndefined();
    expect(warned).toHaveBeenCalledTimes(1);

    // A failure is not cached: the next join asks the server again.
    mockAuthedFetch.mockResolvedValue(res(okBody()));
    await expect(fetchTurnIce(BASE)).resolves.toBeDefined();
  });

  it('refetches once the minted credential is within a minute of expiring', async () => {
    const soon = String(Math.floor(Date.now() / 1000) + 30);
    mockAuthedFetch.mockResolvedValueOnce(res(okBody({ username: soon })));
    await fetchTurnIce(BASE);

    mockAuthedFetch.mockResolvedValueOnce(res(okBody({ credential: 'hmac-cred-2' })));
    const ice = await fetchTurnIce(BASE);

    expect(mockAuthedFetch).toHaveBeenCalledTimes(2);
    expect(ice?.turnServers?.[0]?.credential).toBe('hmac-cred-2');
  });

  it('treats an unparsable expiry as already expired (still usable, refetched next join)', async () => {
    mockAuthedFetch.mockResolvedValueOnce(res(okBody({ username: 'not-a-number' })));
    await expect(fetchTurnIce(BASE)).resolves.toBeDefined();

    mockAuthedFetch.mockResolvedValueOnce(res(okBody()));
    await fetchTurnIce(BASE);

    expect(mockAuthedFetch).toHaveBeenCalledTimes(2);
  });
});
