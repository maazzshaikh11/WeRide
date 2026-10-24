/**
 * GET /vox/turn — mint short-lived TURN credentials (coturn `use-auth-secret`).
 *
 * The shared secret never leaves the server. The client gets a username (the
 * credential's expiry, in epoch seconds) plus the HMAC the TURN server will
 * verify with the same secret.
 */
import crypto from 'crypto';

const TTL_SECONDS = 3600;

/**
 * @param {string} secret TURN shared secret (server-side only)
 * @param {number} [ttlSeconds]
 * @param {number} [now] epoch ms, injectable for deterministic tests
 * @returns {{username: string, credential: string}}
 */
export function mintTurnCredentials(secret, ttlSeconds = TTL_SECONDS, now = Date.now()) {
  const username = String(Math.floor(now / 1000) + ttlSeconds);
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential };
}

/**
 * Handle GET /vox/turn.
 *
 * @param {Express.Request} req
 * @param {Express.Response} res
 */
export function voxTurnHandler(req, res) {
  const secret = process.env.TURN_AUTH_SECRET?.trim();
  const urls = String(process.env.TURN_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Unconfigured (or a blank/whitespace secret) is a feature-off, not a dev fallback: never mint a guessable secret.
  if (!secret || urls.length === 0) {
    return res.status(503).json({ error: 'turn not configured' });
  }
  const { username, credential } = mintTurnCredentials(secret);
  return res.json({ urls, username, credential, ttl: TTL_SECONDS });
}
