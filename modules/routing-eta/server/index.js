import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRealtimeServer, SIGNAL_LABELS } from './app.js';
import { loadSecurityConfig } from './security/config.js';
import { bootstrapAuth } from './security/auth.js';
import { logRoutingConfig } from './providers/index.js';

/**
 * Load `.env` from this directory without pulling in a dependency. Real process
 * env always wins, so `PORT=… node index.js` still overrides the file. Without
 * this, `MAPBOX_ACCESS_TOKEN` is undefined on a plain `node index.js` and every
 * route silently degrades to a straight line (the "323 km" bug).
 */
function loadLocalEnv() {
  // Boot-level security tests spawn this entrypoint with a deliberately minimal
  // environment to assert it refuses to start; a developer's real `.env` (which
  // now carries Firebase credentials for local device testing) must not leak in.
  if (process.env.NODE_ENV === 'test' || process.env.WERIDE_NO_DOTENV === '1') return;
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const text = readFileSync(join(dir, '.env'), 'utf8');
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
    // No .env file: rely on the surrounding environment (containers, CI, shell).
  }
}

if (process.env.NODE_ENV !== 'test') loadLocalEnv();

// Throws on an unsafe combination (ALLOW_INSECURE_DEV_AUTH=1 under NODE_ENV=production).
const config = loadSecurityConfig(process.env);
const { app, server, io, ctx } = createRealtimeServer(config);

/**
 * Wire authentication and listen. Refuses to start (throws) when no ID-token
 * verifier is configured: the server is never open by default.
 */
export async function startServer(port = process.env.PORT || 3000) {
  await bootstrapAuth(config, process.env);
  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`WeRide server on :${port}`);
  return server;
}

// Exported for tests (node --test). The listener only starts outside tests.
if (process.env.NODE_ENV !== 'test') {
  logRoutingConfig();
  startServer().catch((e) => {
    console.error(`FATAL: ${e.message}`);
    process.exit(1);
  });
}

export { app, server, io, ctx, SIGNAL_LABELS };
