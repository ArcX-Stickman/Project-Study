// Entry point: restore saved data (if DATABASE_URL is set), then start the app, then keep saving.
import { restore, startSync, enabled, status } from './lib/persist.js';

if (enabled) {
  // Don't start with an empty database if the saved copy can't be loaded: that would overwrite good data.
  for (let attempt = 1; ; attempt++) {
    try { await restore(); break; } catch (e) {
      status.lastError = `Can't reach the database: ${e.message}`.slice(0, 200);
      console.error(`⚠️ Could not load saved data from Postgres (attempt ${attempt}): ${e.message}`);
      if (attempt >= 5) { console.error('⚠️ Giving up. Check DATABASE_URL in Render → Environment (copy it again from Neon → Connect).'); process.exit(1); }
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}
await import('./server.js');
if (enabled) { const { db } = await import('./lib/db.js'); startSync(db); }
