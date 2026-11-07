#!/usr/bin/env node
/**
 * B2 probe: ONE Ola SnapToRoad request through the SAME URL builder the /snap
 * proxy uses, dumping the raw status/headers/body to docs/map/snap-probe.json.
 *
 * It exists to answer one question the proxy's defensive parser cannot: which
 * response shape does Ola actually return for our key? Until that is known,
 * `nav.freeSnap` stays OFF.
 *
 * Guarantees:
 *  - exactly one HTTP request (no retries, no batching loop);
 *  - the API key is never printed and never written (the URL is redacted);
 *  - the three points come from a real captured ride in the repo
 *    (docs/ride-capture/filtered.csv), so they are on real roads.
 *
 * Usage (from modules/routing-eta/server):
 *   node scripts/ola-snap-probe.js
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapUrl } from '../providers/ola_snap_provider.js';

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(here, '..');
const repoRoot = resolve(serverDir, '../../..');
const outPath = join(repoRoot, 'docs/map/snap-probe.json');

/** Load server/.env without dependencies (real env wins), same rule as index.js. */
function loadLocalEnv() {
  try {
    const text = readFileSync(join(serverDir, '.env'), 'utf8');
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // no .env: rely on the process env
  }
}

/** Three consecutive moving fixes from the captured ride. */
function pointsFromRideFixture() {
  const csv = readFileSync(join(repoRoot, 'docs/ride-capture/filtered.csv'), 'utf8').split('\n');
  const out = [];
  const seen = new Set();
  for (let i = 1; i < csv.length && out.length < 3; i += 1) {
    const cols = csv[i].split(',');
    const lat = Number(cols[1]);
    const lng = Number(cols[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (seen.has(key)) continue; // skip the parked duplicates
    seen.add(key);
    out.push({ lat, lng });
  }
  if (out.length < 3) throw new Error('ride fixture has fewer than 3 moving fixes');
  return out;
}

const redact = (url) => url.replace(/api_key=[^&]*/, 'api_key=<redacted>');

async function main() {
  loadLocalEnv();
  if (!process.env.OLA_MAPS_API_KEY) {
    console.error('OLA_MAPS_API_KEY is not set (server/.env); nothing requested.');
    process.exitCode = 2;
    return;
  }
  const points = pointsFromRideFixture();
  const url = buildSnapUrl(points, { enhancePath: false });

  const startedAt = new Date().toISOString();
  let status = null;
  let headers = {};
  let body = null;
  let error = null;
  try {
    // One request. The same URL the proxy would send.
    const res = await fetch(url, { headers: { 'X-Request-Id': `weride-probe-${Date.now()}`, Accept: 'application/json' } });
    status = res.status;
    headers = Object.fromEntries(res.headers.entries());
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text.slice(0, 4000);
    }
  } catch (err) {
    error = String(err && err.message ? err.message : err);
  }

  const report = {
    at: startedAt,
    fixed_at: null,
    request: { method: 'GET', url: redact(url), points, enhancePath: false },
    response: { status, headers, body },
    error,
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  // Never echo the key: only the redacted URL and the status.
  console.log(`probe → ${outPath}`);
  console.log(`status=${status} points=${points.length} error=${error ?? 'none'}`);
  console.log('If the body was recognised, update parseSnapResponse and flip nav.freeSnap.');
}

await main();
