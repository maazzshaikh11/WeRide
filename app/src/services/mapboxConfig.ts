/**
 * Mapbox public token check. An empty or malformed value from `.env` otherwise rides silently into Release and only
 * surfaces as a license/tile error once the map mounts. Public tokens start with `pk.` and carry a base64url payload,
 * then a second dot and its signature (`pk.<payload>.<signature>`) — accepting only one dot rejects every real token.
 */
export function validateMapboxToken(token: string | undefined | null): boolean {
  return typeof token === 'string' && /^pk\.[A-Za-z0-9_.-]{20,}$/.test(token);
}
