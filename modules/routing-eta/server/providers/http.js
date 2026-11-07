/**
 * Shared HTTP helper for provider adapters.
 *
 * Every external call is bounded by a timeout so a slow provider can never hold
 * a route request open; non-2xx responses throw (callers decide the fallback).
 * Response bodies are parsed as JSON here, so invalid JSON surfaces as a throw
 * rather than being mistaken for an empty result.
 */

export const DEFAULT_TIMEOUT_MS = 8000;

/**
 * @param {string} url
 * @param {{method?:string, body?:string|null, headers?:Record<string,string>, timeoutMs?:number, fetchImpl?:typeof fetch}} [opts]
 * @returns {Promise<any>} parsed JSON
 */
export async function fetchJson(url, opts = {}) {
  const { method = 'GET', body = null, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method,
      body,
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
