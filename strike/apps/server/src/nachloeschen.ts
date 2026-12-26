/**
 * Nach dem Einspielen einer Sicherung: Konten, die seitdem gelöscht wurden, wieder löschen. Liest die IDs zeilenweise von
 * der Standardeingabe (siehe deploy/wiederherstellen.sh).
 */
import { readFileSync } from 'node:fs';
import { PgStore } from './store';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL ist nicht gesetzt.');
  process.exit(1);
}
const ids = readFileSync(0, 'utf8').split(/\s+/).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
const store = new PgStore(url);
let n = 0;
for (const id of ids) n += +(await store.deleteUser(id));
await store.markDeleted(ids);
console.log(`[db] ${n} inzwischen gelöschte Konten wieder entfernt.`);
await store.close();
