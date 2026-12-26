#!/usr/bin/env bash
# PROJECT STRIKE auf einem gemieteten Linux-Server einrichten (Ubuntu/Debian, als root):
#
#   git clone <dieses Repository> && cd <Ordner>/strike && sudo bash deploy/einrichten.sh
#
# Ohne eigene Domain: Das Skript nimmt eine kostenlose Adresse der Form 203-0-113-10.sslip.io, die von selbst auf den
# Server zeigt – damit gibt es trotzdem ein gültiges HTTPS-Zertifikat (Browser brauchen HTTPS für den Sprachchat).
# Mit eigener Domain:   sudo bash deploy/einrichten.sh spiel.example.org
# Nur die Einstellungen erzeugen, nichts starten:   bash deploy/einrichten.sh --nur-datei [domain]
#
# Auf den neuesten Stand bringen: git pull, danach das Skript erneut ausführen. Passwörter in deploy/.env bleiben erhalten.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV=deploy/.env
START=1
if [ "${1:-}" = "--nur-datei" ]; then START=0; shift; fi
DOMAIN="${1:-}"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\nAbbruch: %s\n' "$*" >&2; exit 1; }
random() { od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'; }
# Wert aus der vorhandenen Datei (leer, wenn es ihn nicht gibt)
old() { [ -f "$ENV" ] && sed -n "s/^$1=//p" "$ENV" | head -1 || true; }

# Freitext (Name, Anschrift) steht in einfachen Anführungszeichen, damit $ # " wörtlich bleiben
quote() { local v="${1//[$'\n\r\t']/ }"; printf "'%s'" "${v//\'/\\\'}"; }
old_text() { local v; v="$(old "$1")"; v="${v#\'}"; v="${v%\'}"; printf '%s' "${v//\\\'/\'}"; }

IP="${PUBLIC_IP:-$(old PUBLIC_IP)}"
if [ -z "$IP" ]; then
  IP="$(curl -4fsS --max-time 10 https://api.ipify.org || true)"
fi
[[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || die "öffentliche IPv4-Adresse nicht gefunden. Bitte angeben: PUBLIC_IP=1.2.3.4 bash deploy/einrichten.sh"
[ -n "$DOMAIN" ] || DOMAIN="$(old DOMAIN)"
[ -n "$DOMAIN" ] || DOMAIN="${IP//./-}.sslip.io"
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "ungültige Domain: $DOMAIN"

DB="$(old POSTGRES_PASSWORD)"; [ -n "$DB" ] && [ "$DB" != CHANGE_ME ] || DB="$(random 24)"
TURN="$(old TURN_SECRET)"; [ -n "$TURN" ] && [ "$TURN" != CHANGE_ME ] || TURN="$(random 32)"
ADMIN="$(old ADMIN_TOKEN)"; [ -n "$ADMIN" ] || ADMIN="$(random 24)"
SIZE="$(old RANKED_TEAM_SIZE)"; [ -n "$SIZE" ] || SIZE=5
WORK="$(old WORKERS)"; [ -n "$WORK" ] || WORK=auto
DAYS="$(old BACKUP_DAYS)"; [ -n "$DAYS" ] || DAYS=14
HOUR="$(old BACKUP_HOUR)"; [ -n "$HOUR" ] || HOUR=3

# Impressum und Datenschutz: Umgebung > vorhandene Datei > nachfragen (nur am Terminal)
declare -A OP
for k in NAME ADDRESS EMAIL PHONE HOSTING; do v="OPERATOR_$k"; OP[$k]="${!v:-$(old_text "OPERATOR_$k")}"; done
if [ -t 0 ] && [ -z "${OP[NAME]}${OP[ADDRESS]}${OP[EMAIL]}" ]; then
  say "Angaben für Impressum und Datenschutz"
  echo "Sie sind im Spiel öffentlich zu sehen. In Deutschland braucht ein öffentliches Angebot in der Regel ein Impressum."
  echo "Leer lassen geht auch: später in $ENV eintragen und das Skript noch einmal ausführen."
  ask() { local v; read -rp "$2: " v || true; OP[$1]="$v"; }
  ask NAME "Vor- und Nachname oder Firma"
  ask ADDRESS "Anschrift, Teile mit Semikolon trennen (Straße 1; 12345 Ort)"
  ask EMAIL "E-Mail-Adresse"
  ask PHONE "Telefon (freiwillig)"
  ask HOSTING "Firma, bei der der Server gemietet ist"
fi
umask 077
cat > "$ENV" <<EOT
# Erzeugt von deploy/einrichten.sh – enthält Geheimnisse, niemals weitergeben oder einchecken
DOMAIN=$DOMAIN
PUBLIC_IP=$IP
POSTGRES_PASSWORD=$DB
TURN_SECRET=$TURN
ADMIN_TOKEN=$ADMIN
RANKED_TEAM_SIZE=$SIZE
WORKERS=$WORK
SERVER_BIND=127.0.0.1
# Sicherungskopien: so viele Tage aufheben, jede Nacht ab dieser Stunde (UTC)
BACKUP_DAYS=$DAYS
BACKUP_HOUR=$HOUR
# Impressum und Datenschutz (im Spiel öffentlich)
OPERATOR_NAME=$(quote "${OP[NAME]}")
OPERATOR_ADDRESS=$(quote "${OP[ADDRESS]}")
OPERATOR_EMAIL=$(quote "${OP[EMAIL]}")
OPERATOR_PHONE=$(quote "${OP[PHONE]}")
OPERATOR_HOSTING=$(quote "${OP[HOSTING]}")
EOT
say "Einstellungen stehen in $ENV (Domain: $DOMAIN, Adresse: $IP)"
[ -n "${OP[NAME]}" ] && [ -n "${OP[ADDRESS]}" ] && [ -n "${OP[EMAIL]}" ] || echo "Hinweis: Das Impressum ist unvollständig (OPERATOR_NAME, OPERATOR_ADDRESS, OPERATOR_EMAIL in $ENV)."
[ "$START" = 1 ] || exit 0

[ "$(id -u)" = 0 ] || die "bitte mit sudo bzw. als root ausführen"
if ! command -v docker >/dev/null; then
  say "Docker wird installiert (offizielles Skript von get.docker.com)"
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || die "Docker Compose fehlt (Paket docker-compose-plugin installieren)"

# Firewall des Servers öffnen, falls ufw läuft. Firewalls des Anbieters (Weboberfläche) muss man dort selbst öffnen.
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  say "Ports in der Firewall öffnen"
  for p in 80/tcp 443/tcp 443/udp 3478/tcp 3478/udp 49160:50159/udp; do ufw allow "$p" >/dev/null; done
fi

COMPOSE=(docker compose -f deploy/docker-compose.yml --env-file "$ENV" --profile proxy)
mkdir -p deploy/sicherungen && chmod 755 deploy/sicherungen
# Läuft das Spiel schon, vor dem Aktualisieren den jetzigen Stand sichern
if [ -n "$("${COMPOSE[@]}" ps -q --status running db 2>/dev/null)" ]; then
  say "Datenbank vor dem Aktualisieren sichern"
  "${COMPOSE[@]}" run --rm --no-deps -T backup jetzt || die "die Sicherung ist fehlgeschlagen, es wurde nichts geändert"
fi
say "Spiel bauen und starten (beim ersten Mal einige Minuten)"
"${COMPOSE[@]}" up -d --build

say "Warten, bis das Spiel antwortet"
for i in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T server node -e "fetch('http://127.0.0.1:2567/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then OK=1; break; fi
  sleep 2
done
[ "${OK:-}" = 1 ] || die "der Spielserver antwortet nicht. Protokoll: ${COMPOSE[*]} logs server"
if curl -fs --max-time 60 --retry 10 --retry-delay 3 --retry-all-errors "https://$DOMAIN/api/health" >/dev/null; then
  say "Fertig. Das Spiel läuft unter https://$DOMAIN – diesen Link an die Mitspieler schicken."
else
  say "Der Spielserver läuft, aber https://$DOMAIN antwortet noch nicht."
  echo "Meist sind die Ports 80 und 443 in der Firewall des Anbieters zu, oder die Domain zeigt noch nicht auf $IP."
  echo "Protokoll des Zertifikats: ${COMPOSE[*]} logs caddy"
fi
echo "Verwaltung: https://$DOMAIN/#admin – das Kennwort steht als ADMIN_TOKEN in $ENV"
echo "Sicherungskopien der Datenbank: jede Nacht in $PWD/deploy/sicherungen. Ab und zu auf den eigenen Rechner holen (dort eingeben):"
echo "  scp -r root@$IP:$PWD/deploy/sicherungen ."
