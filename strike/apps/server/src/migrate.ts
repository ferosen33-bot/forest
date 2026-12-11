import pg from 'pg';
import { migrate } from './store';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL ist nicht gesetzt.');
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: url });
migrate(pool)
  .then(() => {
    console.log('[db] Migrationen aktuell.');
    return pool.end();
  })
  .catch(async (e) => {
    console.error('[db] Migration fehlgeschlagen:', e);
    await pool.end();
    process.exit(1);
  });
