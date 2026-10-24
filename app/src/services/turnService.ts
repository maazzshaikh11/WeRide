/**
 * TURN relay credentials for crew voice, minted by the backend at join time
 * (`GET /vox/turn`): the coturn shared secret never ships in the APK.
 *
 * The server hands back a username (its own epoch-seconds expiry) and the HMAC
 * credential. It is cached until shortly before that expiry, and any failure
 * degrades the channel to STUN-only — voice still joins, it just cannot cross a
 * symmetric NAT, so the join is never blocked by this request.
 */
import type { VoxIceConfig } from '@flvoice/vox/voxClient';
import { authedFetch } from './idToken';
import { warn } from '../utils/log';

/** Refetch this far ahead of the minted expiry: the credential must still be valid when the relay is used. */
const EXPIRY_MARGIN_MS = 60_000;
/** A join waits on this request; an unreachable server must not leave the channel stuck on "connecting". */
const TIMEOUT_MS = 5000;

// shortcut: one cache for all callers — not keyed by baseUrl, which is fine while there is a single backend.
let cached: { ice: VoxIceConfig; expiresAt: number } | null = null;

/** Exported for tests: the cache is module state. */
// shortcut: ships in the release bundle (harmless no-op there) — a `__DEV__` guard would hide it from the tests.
export function __resetTurnCacheForTests(): void {
  cached = null;
}

async function requestTurn(baseUrl: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await authedFetch(`${baseUrl}/vox/turn`, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/**
 * ICE config carrying the minted relay, or `undefined` (STUN-only) when the
 * server has no TURN configured or the request/payload is unusable. One warning
 * per failed attempt, never a throw. The cache is only filled by a valid answer,
 * so a failure is retried on the next join.
 */
export async function fetchTurnIce(baseUrl: string): Promise<VoxIceConfig | undefined> {
  if (cached && Date.now() < cached.expiresAt - EXPIRY_MARGIN_MS) return cached.ice;
  let body: Record<string, unknown>;
  try {
    const res = await requestTurn(baseUrl);
    if (!res.ok) {
      warn('[voice] TURN credentials unavailable:', res.status);
      return undefined;
    }
    body = await res.json();
  } catch (e) {
    warn('[voice] TURN credentials request failed:', e);
    return undefined;
  }
  const urls = Array.isArray(body?.urls) ? body.urls.filter(nonEmpty) : [];
  const { username, credential } = body ?? {};
  if (urls.length === 0 || !nonEmpty(username) || !nonEmpty(credential)) {
    // No payload in the log: it can carry a (short-lived) credential.
    warn('[voice] TURN credentials malformed');
    return undefined;
  }
  const ice: VoxIceConfig = {
    // UDP and TCP: some carriers block UDP, and the relay is most needed there.
    // shortcut: blind `?transport=tcp` append — wrong if a url already carries a query, which the contract never does.
    turnServers: [{ urls: urls.flatMap((u) => [u, `${u}?transport=tcp`]), username, credential }],
  };
  const expiresAt = Number(username) * 1000;
  // An expiry we cannot read is treated as already past: the credential still
  // works once, but the next join mints a fresh one.
  cached = { ice, expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : 0 };
  return ice;
}
