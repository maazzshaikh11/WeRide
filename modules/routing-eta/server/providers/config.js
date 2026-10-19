/**
 * Routing/geocoding provider configuration (env only — no secrets in code).
 *
 * Provider selection is deliberately separate from ETA-model selection
 * (ETA_PRIORITY): switching the road-routing provider must never change how the
 * LightGBM model is chosen. See docs/ROUTING_PROVIDERS.md.
 */

export const DEFAULT_OLA_BASE_URL = 'https://api.olamaps.io';
export const DEFAULT_PROVIDER = 'mapbox';

/** Ola Maps API key (server-side only). Null when unset. */
export function getOlaApiKey() {
  return process.env.OLA_MAPS_API_KEY || null;
}

/** Ola Maps base URL. Overridable for tests / self-hosted gateways. */
export function getOlaBaseUrl() {
  return (process.env.OLA_MAPS_BASE_URL || DEFAULT_OLA_BASE_URL).replace(/\/+$/, '');
}

/**
 * Primary road-routing provider. `ROUTING_PROVIDER=ola` selects Ola; anything
 * else (including unset) is Mapbox, so existing deployments are unchanged.
 * @returns {'mapbox'|'ola'}
 */
export function getRouteProviderName() {
  return String(process.env.ROUTING_PROVIDER || DEFAULT_PROVIDER).toLowerCase() === 'ola'
    ? 'ola'
    : 'mapbox';
}

/** Opt-in Mapbox-vs-Ola comparison. Disabled unless ROUTING_AB_TEST=true. */
export function isAbTestEnabled() {
  return String(process.env.ROUTING_AB_TEST || '').toLowerCase() === 'true';
}
