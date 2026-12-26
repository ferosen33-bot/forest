#!/bin/sh
# Sicherungskopien der Datenbank. Läuft im Dienst „backup“ (postgres:16-alpine) des Compose-Stacks:
#
#   dienst             jede Nacht ab BACKUP_HOUR Uhr (UTC) eine Sicherung; fehlt eine, wird sie nachgeholt
#   jetzt              sofort sichern
#   liste              vorhandene Sicherungen
#   einspielen DATEI   Datenbank durch eine Sicherung ersetzen (benutzt deploy/wiederherstellen.sh)
#
# Jede Sicherung wird nach dem Schreiben einmal vollständig gelesen; erst dann zählt sie, und erst dann fallen alte weg.
# Aufzeichnungen von Matches sind nicht enthalten: Sie sind groß und werden ohnehin nach kurzer Zeit gelöscht.
set -eu
DIR="${BACKUP_DIR:-/sicherungen}"
DAYS="${BACKUP_DAYS:-14}"
HOUR="${BACKUP_HOUR:-3}"
STATUS="$DIR/stand.json"
umask 077

newest() { ls -1 "$DIR"/strike-*.dump 2>/dev/null | sort | tail -1; }
size() { wc -c < "$1" | tr -d ' '; }

# Stand für die Prüf-Oberfläche. Der Spielserver darf nur diese Datei lesen, die Sicherungen selbst nicht.
status() {
  f="$(newest)"
  zeit=0 bytes=0 name=""
  if [ -n "$f" ]; then zeit="$(date -r "$f" +%s)"; bytes="$(size "$f")"; name="$(basename "$f")"; fi
  n="$(ls -1 "$DIR"/strike-*.dump 2>/dev/null | wc -l | tr -d ' ')"
  frei="$(df -Pk "$DIR" | awk 'NR==2 {print $4 * 1024}')"
  printf '{"zeit":%s,"datei":"%s","bytes":%s,"anzahl":%s,"tage":%s,"frei":%s,"fehler":"%s"}\n' "$zeit" "$name" "$bytes" "$n" "$DAYS" "$frei" "$1" > "$STATUS.neu"
  chmod 644 "$STATUS.neu"
  mv "$STATUS.neu" "$STATUS"
}

fail() {
  echo "[sicherung] FEHLER: $1" >&2
  rm -f "$DIR"/*.teil
  status "$1"
  return 1
}

save() {
  f="$DIR/strike-$(date -u +%Y-%m-%d_%H%M%S).dump"
  pg_dump --format=custom --exclude-table-data='match_replays' --file="$f.teil" || { fail "pg_dump ist fehlgeschlagen"; return 1; }
  pg_restore --file=/dev/null "$f.teil" || { fail "Sicherung ist nicht lesbar"; return 1; }
  # Eine leere Datenbank darf nie als gute Sicherung zählen
  pg_restore --list "$f.teil" | grep -q 'TABLE DATA public users' || { fail "Sicherung enthält keine Konten-Tabelle"; return 1; }
  mv "$f.teil" "$f"
  find "$DIR" -name 'strike-*.dump' -mmin +$((DAYS * 1440)) -exec rm -f {} +
  status ""
  echo "[sicherung] $(basename "$f") geschrieben und geprüft ($(size "$f") Bytes)"
}

# Fällig: noch nie gesichert, letzte älter als ein Tag, oder heute nach BACKUP_HOUR noch keine
due() {
  f="$(newest)"
  [ -n "$f" ] || return 0
  last="$(date -r "$f" +%s)"
  now="$(date +%s)"
  today=$((now - now % 86400 + HOUR * 3600))
  [ $((now - last)) -ge 86400 ] || { [ "$now" -ge "$today" ] && [ "$last" -lt "$today" ]; }
}

# In eine neue Datenbank einspielen und erst tauschen, wenn alles geklappt hat. Bis dahin bleibt die alte unberührt.
restore() {
  f="$DIR/$(basename "$1")"
  [ -f "$f" ] || { echo "Datei nicht gefunden: $f" >&2; exit 1; }
  db="$PGDATABASE"
  sql() { psql -v ON_ERROR_STOP=1 -qAt -d postgres -c "$1"; }
  sql "DROP DATABASE IF EXISTS ${db}_neu"
  sql "CREATE DATABASE ${db}_neu"
  pg_restore --no-owner --exit-on-error --single-transaction --dbname="${db}_neu" "$f" || { sql "DROP DATABASE ${db}_neu"; echo "Einspielen fehlgeschlagen, die bisherige Datenbank ist unverändert" >&2; exit 1; }
  sql "DROP DATABASE IF EXISTS $db WITH (FORCE)"
  sql "ALTER DATABASE ${db}_neu RENAME TO $db"
  echo "[sicherung] $(basename "$f") eingespielt"
}

mkdir -p "$DIR"
chmod 755 "$DIR"
case "${1:-}" in
  dienst)
    trap 'exit 0' TERM INT
    while :; do
      if due; then save || true; else status ""; fi
      sleep 600 &
      wait $!
    done
    ;;
  jetzt) save ;;
  liste) for f in "$DIR"/strike-*.dump; do [ -f "$f" ] && printf '%s  %s Bytes\n' "$(basename "$f")" "$(size "$f")"; done; true ;;
  einspielen) restore "${2:?Datei angeben}" ;;
  *) echo "Aufruf: sicherung.sh dienst | jetzt | liste | einspielen DATEI" >&2; exit 2 ;;
esac
