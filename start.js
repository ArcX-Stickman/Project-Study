// Entry point: restore saved data (if DATABASE_URL is set), then start the app, then keep saving.
import { restore, startSync, enabled } from './lib/persist.js';

await restore();
await import('./server.js');
if (enabled) { const { db } = await import('./lib/db.js'); startSync(db); }
