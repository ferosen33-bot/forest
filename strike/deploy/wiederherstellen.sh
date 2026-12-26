#!/usr/bin/env bash
# Eine Sicherungskopie der Datenbank einspielen (als root, im Ordner strike):
#
#   sudo bash deploy/wiederherstellen.sh             # zeigt die vorhandenen Sicherungen
#   sudo bash deploy/wiederherstellen.sh DATEI       # spielt sie ein (fragt vorher nach)
#
# Das Spiel ist währenddessen kurz aus. Der jetzige Stand wird vorher selbst gesichert. Konten, die seit der Sicherung
# gelöscht wurden, werden danach gleich wieder gelöscht. Neuere Matches und Konten als die Sicherung gehen verloren.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV=deploy/.env
[ -f "$ENV" ] || { echo "$ENV fehlt – ist das Spiel hier eingerichtet?" >&2; exit 1; }
COMPOSE=(docker compose -f deploy/docker-compose.yml --env-file "$ENV" --profile proxy)
backup() { "${COMPOSE[@]}" run --rm --no-deps -T backup "$@"; }
FILE="${1:-}"
if [ -z "$FILE" ]; then
  echo "Vorhandene Sicherungen (Ordner deploy/sicherungen, Zeit in UTC):"
  backup liste
  echo; echo "Einspielen: sudo bash deploy/wiederherstellen.sh DATEI"
  exit 0
fi
FILE="$(basename "$FILE")"
[ -f "deploy/sicherungen/$FILE" ] || { echo "deploy/sicherungen/$FILE gibt es nicht" >&2; exit 1; }
if [ "${2:-}" != "--ja" ]; then
  read -rp "Datenbank durch $FILE ersetzen? Alles Neuere geht verloren. Zum Bestätigen „ja“ eingeben: " ok
  [ "$ok" = ja ] || { echo "Abgebrochen."; exit 1; }
fi

"${COMPOSE[@]}" up -d --wait db
"${COMPOSE[@]}" stop server backup
GONE="$("${COMPOSE[@]}" exec -T db psql -U strike -d strike -qAtc 'SELECT id FROM deleted_accounts' 2>/dev/null || true)"
echo "Jetzigen Stand sichern"
if ! backup jetzt; then
  read -rp "Der jetzige Stand ließ sich nicht sichern (Datenbank beschädigt?). Trotzdem fortfahren? „ja“ eingeben: " ok
  [ "$ok" = ja ] || { "${COMPOSE[@]}" up -d; echo "Abgebrochen, nichts geändert."; exit 1; }
fi
if ! backup einspielen "$FILE"; then "${COMPOSE[@]}" up -d; exit 1; fi
"${COMPOSE[@]}" run --rm -T migrate
"${COMPOSE[@]}" run --rm -T migrate npx tsx apps/server/src/nachloeschen.ts <<< "$GONE"
"${COMPOSE[@]}" up -d --wait server backup
echo "Fertig. Das Spiel läuft wieder mit dem Stand aus $FILE."
