# PROJECT STRIKE auf Steam

Diese Anleitung führt vom Testen auf dem eigenen Rechner bis zum Knopf „Release App“. Was mit **Du** beginnt, kann nur der
Inhaber des Steam-Kontos tun (Vertrag, Gebühr, Ausweis, Steuer, Bank, Freigabe).

## Was fertig ist

| Teil | Wo | Geprüft |
| --- | --- | --- |
| Windows-Programm mit Vollbild, eigenem Symbol, ohne Browser | `desktop/` | siehe [PROGRESS.md](PROGRESS.md) |
| Anmeldung über Steam statt Name und Passwort | `desktop/app/steam.cjs`, `apps/server/src/steam.ts` | mit einem Ersatz für Steam |
| 18 Erfolge mit Symbolen, deutsch und englisch | `desktop/steam/erfolge/` | Regeln per Test, Anzeige in Steam noch nicht |
| Einladen und Beitreten über die Freundesliste | `desktop/app/steam.cjs` | mit einem Ersatz für Steam |
| Text in der Freundesliste („Auf der Insel“, „Ranked 5v5 · NEON“) | `desktop/steam/freundesliste.vdf` | mit einem Ersatz für Steam |
| Spielstand in der Steam-Cloud | `save.json`, Schritt 5 | Schreiben und Einlesen per Test |
| Hochladen mit SteamPipe | `desktop/steam/hochladen.bat` | Datei wird erzeugt, noch nie hochgeladen |
| Bilder für die Shopseite | `desktop/steam/bilder/` | Größen nach den Vorgaben von Steam |
| Shoptext, Angaben zu KI und Kisten | unten | – |

Alles, was Steam selbst betrifft, lässt sich erst mit einer eigenen App-Nummer wirklich prüfen. Schritt 6 ist dafür da.

## 1. Vorher testen (ohne Steam)

**Ohne etwas zu installieren:** Auf GitHub unter *Actions → PROJECT STRIKE (Windows)* den obersten Lauf öffnen und unten
**PROJECT-STRIKE-Windows** herunterladen (Anmeldung bei GitHub nötig). ZIP entpacken, `PROJECT STRIKE.exe` starten. Windows
warnt, weil das Programm nicht signiert ist: *Weitere Informationen → Trotzdem ausführen*. Über Steam entfällt die Warnung.

**Selbst bauen** (Node.js 22 oder neuer):

```bash
npm ci && npm run build -w @strike/web      # Oberfläche
cd desktop && npm ci && node build.mjs      # Programm → desktop/dist/PROJECT STRIKE-win32-x64
```

Ohne Server laufen Insel, Training, Spiele gegen Bots, Zombie Escape, Kisten und Skins auf dem Gerät. Für Ranked, Konten
und Mitspieler braucht es den Server:

## 2. Server ins Internet stellen

Wie in [DEPLOYMENT.md](DEPLOYMENT.md) beschrieben, mit eigener Domain (HTTPS ist Pflicht, das Programm lehnt `http://` ab).
Danach die Adresse in `desktop/strike.json` eintragen und neu bauen:

```json
{ "steamAppId": 0, "server": "https://spiel.deine-domain.de" }
```

Impressum und Datenschutz (`OPERATOR_…` in `deploy/.env`) müssen ausgefüllt sein: Die Shopseite verlangt eine Adresse für die
Datenschutzerklärung (`https://<domain>/`, unten „Datenschutz“).

## 3. Bei Steam anmelden

1. **Du** legst unter <https://partner.steamgames.com> ein Partnerkonto an: Vertrag, Name, Bank- und Steuerangaben, Ausweis.
2. **Du** zahlst die Gebühr für die App (100 US-Dollar je Spiel, kommt ab 1.000 US-Dollar Umsatz zurück). Danach darf das Spiel
   frühestens nach **21 Tagen** erscheinen; die Prüfung von Ausweis, Bank und Steuer dauert 15 bis 30 Tage.
3. Name prüfen: „PROJECT STRIKE“ ist ein Arbeitstitel. Vor der Shopseite nachsehen, ob der Name frei ist (Steam-Suche und
   Markenregister <https://register.dpma.de>, <https://euipo.europa.eu>). Ändern lässt er sich in `packages/shared/src/config.ts`.
4. Das Repository auf GitHub ist zurzeit öffentlich. Vor der Veröffentlichung auf „Private“ stellen, sonst kann jeder den
   Quelltext samt Server lesen.

## 4. Shopseite

*Store Page Admin*. Die Bilder liegen fertig in `desktop/steam/bilder/`:

| Feld bei Steam | Datei | Größe |
| --- | --- | --- |
| Header Capsule | `header.jpg` | 920 × 430 |
| Small Capsule | `klein.jpg` | 462 × 174 |
| Main Capsule | `haupt.jpg` | 1232 × 706 |
| Vertical Capsule | `hoch.jpg` | 748 × 896 |
| Page Background | `hintergrund.jpg` | 1438 × 810 |
| Library Capsule | `bibliothek.jpg` | 600 × 900 |
| Library Header | `header.jpg` | 920 × 430 |
| Library Hero | `held.jpg` | 3840 × 1240 |
| Library Logo | `logo.png` | 1280 breit, durchsichtig |
| Shortcut Icon | `symbol-512.png` | 512 × 512 |
| App Icon | `symbol-184.jpg` | 184 × 184 |
| Screenshots | `bild-01.jpg` bis `bild-08.jpg` (aus dem laufenden Spiel) | 1920 × 1080 |

Steam verlangt außerdem einen **Trailer** (1920 × 1080, 30 oder 60 Bilder je Sekunde, H.264, mindestens 5000 kbit/s). Er soll echtes
Spielgeschehen zeigen und muss deshalb auf einem Rechner mit Grafikkarte aufgenommen werden, zum Beispiel mit Windows
(Win + Alt + R) oder OBS. Vorschlag für 45 Sekunden: Ankunft auf der Insel (5 s), Tor zur Signal-Arena (3 s), eine
gewonnene Bombenrunde auf Dustfront und auf Neon (20 s), Flucht in Zombie Escape (8 s), Kiste öffnen und Waffe in der
Hand (6 s), Logo (3 s).

**Kurzbeschreibung (höchstens 300 Zeichen)**

> Taktischer 5-gegen-5-Shooter in der nahen Zukunft. Leg oder entschärfe die Bombe auf fünf Karten, steig in Ranked auf oder
> flieh gemeinsam vor der Horde. Dazwischen triffst du andere auf einer begehbaren Insel. Kisten gibt es nur durchs Spielen.

**Beschreibung**

> **Eine Insel statt eines Menüs.** Nach dem Start stehst du in SIGNAL BAY. Die Tore am Kai führen auf die Karten, die Arena
> zum Ranked-Match, das Depot zu deinen Kisten. Andere Spieler laufen dort genauso herum wie du.
>
> **Fünf gegen fünf.** Angreifer legen die Bombe, Verteidiger halten zwei Plätze. Rückstoß, Bewegung und Geld entscheiden mit.
> Rauch füllt Räume und weicht vor Schüssen, Glas zerbricht, Tore und Kräne lassen sich bedienen.
>
> **Zombie Escape.** Eine Gruppe rennt, eine Horde folgt. Drei Strecken mit Zug, Brücke und Schneesturm.
>
> **Ranked mit Aufzeichnung.** Fünfzehn Ränge, Saisons, jedes Match zum Nachsehen. Der Server prüft Bewegung, Schüsse und Treffer.
>
> **Auch allein.** Training, Granatenübung und alle Modi gegen Bots. Bots tragen immer „BOT“ im Namen.
>
> **Keine Käufe im Spiel.** Kisten, Lackierungen, Handschuhe und Kleidung verdienst du dir. Die Chancen stehen auf jeder Kiste.

**Schlagwörter:** Taktisch, FPS, Mehrspieler, Kompetitiv, Teambasiert, PvP, Koop, Zombies, Shooter, Bots.

**Funktionen ankreuzen:** Einzelspieler, Online-PvP, Online-Koop, Steam-Erfolge, Steam-Cloud. Controller: **nicht** ankreuzen
(gibt es noch nicht). Sprachen: Deutsch (Oberfläche und Ton). Englisch erst, wenn die Oberfläche übersetzt ist.

**Systemanforderungen (Vorschlag; nur die RTX 2070 ist gemessen)**

| | Minimum | Empfohlen |
| --- | --- | --- |
| Windows | 10 (64 Bit) | 11 |
| Prozessor | 4 Kerne, 3 GHz | 6 Kerne |
| Arbeitsspeicher | 8 GB | 16 GB |
| Grafik | GTX 1050 Ti / RX 560, 4 GB | RTX 2070 / RX 6600 |
| Internet | für Online-Modi | |
| Speicherplatz | 1 GB | 1 GB |

**Fragebogen zum Inhalt (Altersfreigabe):** realistische Waffen, Schüsse auf Menschen, Blut, Zombies; keine sexuellen Inhalte,
keine Drogen, kein Glücksspiel um Geld. Text- und Sprachchat mit anderen Spielern: ja. Käufe im Spiel: nein. Zufällige
Gegenstände: ja, aber **nur durch Spielen**, nicht käuflich und nicht handelbar.

**Angaben zu KI-Inhalten:** Steam fragt danach, ehrlich beantworten. Programmcode, Karten, Lackierungen, Schilder, Symbole und
Texte sind mit Hilfe einer KI (Claude) entstanden. Modelle, Texturen und Aufnahmen stammen von den Autoren in
[CREDITS.md](../CREDITS.md). Während des Spielens erzeugt keine KI Inhalte.

**Du** lässt die Seite prüfen und stellst sie auf „Coming Soon“. Dort muss sie mindestens **zwei Wochen** stehen.

## 5. App einrichten

1. *App Admin → Installation → General*: Programm `PROJECT STRIKE.exe`, Betriebssystem Windows, 64 Bit.
2. *SteamPipe → Depots*: ein Depot für Windows, meist App-Nummer + 1. Danach *Publish*.
3. *Stats & Achievements → Bulk Import*: alle Dateien aus `desktop/steam/erfolge/` hineinziehen, „Automatically generate
   unachieved icons“ ankreuzen, speichern. Sprachen vorher auf Deutsch und Englisch stellen.
4. *Community → Rich Presence Localization*: `desktop/steam/freundesliste.vdf` hochladen.
5. *Steam Cloud*: 5 MB, 10 Dateien; Auto-Cloud: Root `WinAppDataRoaming`, Unterordner `PROJECT STRIKE`, Muster `save.json`.
   Darin stehen Einstellungen, Kisten ohne Konto und Wurfstellen, aber keine Anmeldung.
6. *Users & Permissions → Manage Groups*: „Publisher Web API Key“ erzeugen. App-Nummer und Schlüssel kommen **nur auf den Server**
   in `deploy/.env` (`STEAM_APP_ID`, `STEAM_WEB_KEY`), danach `sudo bash deploy/einrichten.sh` erneut ausführen. In den Chat, in das
   Repository oder ins Spiel gehört der Schlüssel nie.
7. Alles veröffentlichen (*Publish*), sonst sieht das Spiel die Einstellungen nicht.

## 6. Hochladen und mit Steam testen

1. App-Nummer in `desktop/strike.json` eintragen, `node build.mjs` ausführen. Dabei entsteht `desktop/dist/steam/app_build_<Nummer>.vdf`.
2. Steamworks SDK herunterladen und entpacken, `desktop/steam/hochladen.bat` doppelklicken. Passwort und Steam Guard fragt Steam selbst ab.
3. *SteamPipe → Builds*: den neuen Stand für `default` freigeben. Solange das Spiel nicht erschienen ist, sehen ihn nur Konten
   deiner Partnergruppe und Leute mit Testschlüssel.
4. Über Steam installieren und prüfen:
   - Das Spiel startet, auf dem Titelbild steht dein Name.
   - Umschalt + Tab öffnet das Overlay. Ruckelt es damit, unter *Einstellungen → Grafik* abschalten.
   - Ein Match gegen Bots beenden: Der Erfolg „Angekommen“ erscheint.
   - Hafenbar → Gruppe erstellen → „Steam-Freunde einladen“: Ein Freund nimmt an und landet in der Gruppe, einmal mit laufendem
     Spiel, einmal ohne.
   - Auf einem zweiten Rechner sind Einstellungen und Wurfstellen da.

Für einen ersten Versuch ohne eigene Nummer geht `node build.mjs --appid=480` (Beispiel-App von Steam). Damit klappen
Freundesliste und Einladungen, aber keine Erfolge und keine Anmeldung am eigenen Server.

## 7. Veröffentlichen

1. In beiden Listen (*Store Presence*, *Game Build*) alles abhaken und mindestens **sieben Werktage** vorher „Mark as ready for review“.
2. **Du** klickst nach der Prüfung auf *Release App*.

## Aktualisierungen

Version in `desktop/package.json` erhöhen, Oberfläche und Programm bauen, hochladen, freigeben. Server **zuerst** aktualisieren:
Ein älteres Spiel verbindet sich mit einem neueren Server nur, solange sich das Protokoll nicht geändert hat.

## Grenzen

- Das Programm zeigt dieselbe Oberfläche wie der Browser. Schummelprogramme lassen sich damit nicht ausschließen; der Server prüft,
  was er prüfen kann.
- `steamworks.js` kennt nur Einladungen in Lobbys. „Spiel beitreten“ in der Freundesliste läuft deshalb über eine Lobby je Gruppe.
- Mac und Linux: Der Bau für Linux läuft (`node build.mjs --platform=linux`), ist aber nicht für Steam eingerichtet.

Quellen: [Ablauf und Wartezeiten](https://partner.steamgames.com/doc/gettingstarted/onboarding),
[Gebühr](https://partner.steamgames.com/doc/gettingstarted/appfee), [Steam Direct](https://partner.steamgames.com/steamdirect),
[Coming Soon](https://partner.steamgames.com/doc/store/coming_soon), [Prüfung](https://partner.steamgames.com/doc/store/review_process),
[Shopbilder](https://partner.steamgames.com/doc/store/assets/standard), [Bibliotheksbilder](https://partner.steamgames.com/doc/store/assets/libraryassets),
[Trailer](https://partner.steamgames.com/doc/store/trailer), [Erfolge](https://partner.steamgames.com/doc/features/achievements/ach_guide),
[SteamPipe](https://partner.steamgames.com/doc/sdk/uploading), [Anmeldung](https://partner.steamgames.com/doc/webapi/ISteamUserAuth).
