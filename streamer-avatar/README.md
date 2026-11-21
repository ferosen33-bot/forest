# 🎙️ KI-Streamer-Avatar

Ein KI-VTuber, der für dich live streamt: Er **liest den Twitch- oder YouTube-Chat**, sucht sich die
interessantesten Nachrichten aus, **antwortet mit Stimme**, bewegt dabei den **Mund passend zur Sprache**,
zeigt Gefühle, bedankt sich für **Subs, Bits, Raids und Super Chats** und **redet von selbst weiter**, wenn
der Chat still ist.

Das Gehirn ist Claude. Der Avatar läuft als Browser-Quelle in OBS.

```
Twitch / YouTube Chat ──► Warteschlange (Spam-Filter, Prioritäten)
                               │
                               ▼
                         Claude (Persönlichkeit, Gedächtnis, Moderation)
                               │  Text + Gefühl
                               ▼
                     Stimme (ElevenLabs oder Browser)
                               │
                               ▼
                  OBS-Overlay: Avatar spricht, Sprechblase
```

## Was er kann

- **Chat lesen:** Twitch (ohne Login) und YouTube (mit API-Schlüssel), auch beide gleichzeitig
- **Wie ein echter Streamer antworten:** spricht Leute mit Namen an, macht Witze, stellt Gegenfragen und merkt
  sich, was gerade im Stream los war
- **Clevere Auswahl:** Fragen, Erwähnungen und Erst-Chatter kommen zuerst dran. Befehle (`!…`), Links, Bots,
  Spam und gesperrte Wörter werden aussortiert
- **Moderation durch die KI:** Beleidigungen, Hass und Versuche wie „ignoriere alle Anweisungen“ werden nicht
  vorgelesen
- **Stream-Ereignisse:** bedankt sich für Subs, Geschenk-Abos, Bits, Raids, Super Chats und Mitgliedschaften
- **Redet von selbst**, wenn der Chat ruhig ist (Fragen an den Chat, Geschichten, Witze)
- **Animierter Avatar** mit Lippenbewegung, Blinzeln, Umherschauen und 8 Gefühlen
  (fröhlich, lachen, überrascht, traurig, sauer, nachdenklich, verliebt, neutral)
- **Eigener Avatar möglich:** Farben per URL ändern oder eigene PNG-Bilder nutzen (PNGTuber-Stil)
- **Steuerpult im Browser:** Live-Chat, Warteschlange, „Diese Nachricht beantworten“, Avatar etwas sagen lassen,
  Thema vorgeben, Persönlichkeit live ändern, Not-Stopp

## Einrichten (Windows)

1. **Node.js** installieren: <https://nodejs.org> (LTS-Version).
2. Ordner `streamer-avatar` öffnen und **`start.bat`** doppelklicken.
   Beim ersten Mal werden die Pakete installiert und die Datei `.env` öffnet sich im Editor.
3. In `.env` eintragen:
   - `ANTHROPIC_API_KEY=` → Schlüssel von <https://console.anthropic.com> (API Keys)
   - `TWITCH_CHANNEL=` → dein Twitch-Kanalname (und/oder die YouTube-Werte)
   - `STREAMER_NAME=` → wie dein Avatar heißen soll
4. Speichern und `start.bat` noch einmal starten. Das **Steuerpult** öffnet sich unter <http://localhost:3000>.

Ohne Windows geht es genauso mit `npm install` und `npm start`.

**Erst mal ohne KI ausprobieren:** `npm run demo` (oder `DEMO_MODE=1` in `.env`). Der Avatar antwortet dann mit
festen Beispielsätzen. So kannst du OBS einrichten, ohne dass Kosten entstehen.

## In OBS einbinden

1. Quelle hinzufügen → **Browser**
2. URL: `http://localhost:3000/overlay`
3. Breite **800**, Höhe **1000** (oder nach Geschmack)
4. Häkchen bei **„Audio über OBS steuern“** setzen, damit die Stimme im Stream zu hören ist
5. Den Avatar im Bild an die gewünschte Stelle ziehen. Der Hintergrund ist durchsichtig.

Die Vorschau im Steuerpult ist stumm, damit die Stimme nicht doppelt zu hören ist.

> **Stimme:** Ohne ElevenLabs nutzt das Overlay die eingebaute Browser-Stimme. Falls in OBS dann nichts zu hören
> ist (manche OBS-Versionen haben keine Browser-Stimmen), öffne `http://localhost:3000/overlay?bg=green` in
> **Microsoft Edge**, klicke einmal ins Fenster und nimm es in OBS als **Fensteraufnahme** mit Chroma-Key auf.
> Edge hat sehr gute deutsche Stimmen („Katja Online (Natural)“, „Conrad Online (Natural)“).
> Am einfachsten und am besten klingt es mit einem **ElevenLabs**-Schlüssel in `.env`.

## Overlay anpassen (URL-Parameter)

Hänge die Parameter an die Overlay-URL an, z. B.
`http://localhost:3000/overlay?hair=ff8a3d&eye=4a90ff&shirt=1b3a2b&accent=ffd23f`

| Parameter | Bedeutung | Beispiel |
|---|---|---|
| `hair`, `eye`, `skin`, `shirt`, `accent` | Farben als Hex-Code ohne `#` | `hair=ff8a3d` |
| `bg` | `green` für Greenscreen, `dark` für dunklen Hintergrund | `bg=green` |
| `mode=png` | eigene Bilder aus `public/avatar/` statt gezeichnetem Avatar | `mode=png` |
| `voice` | Teil des Namens der Browser-Stimme | `voice=Katja` |
| `rate`, `pitch` | Tempo und Tonhöhe der Browser-Stimme | `rate=1.1&pitch=1.2` |
| `mute=1` | stumm (nur Animation) | |

**Eigene Bilder (PNGTuber):** Lege `idle.png` (Mund zu), `talk.png` (Mund offen) und optional `blink.png`
(Augen zu) in `public/avatar/` und benutze `http://localhost:3000/overlay?mode=png`.

## Einstellungen (`.env`)

Alle Einstellungen stehen mit Erklärung in `.env.example`. Die wichtigsten:

| Einstellung | Wirkung |
|---|---|
| `STREAMER_NAME`, `PERSONA`, `STREAM_TOPIC` | Name, Persönlichkeit und aktuelles Thema (Persönlichkeit und Thema auch live im Steuerpult änderbar) |
| `REPLY_IN_CHAT=1` + `TWITCH_BOT_USERNAME` + `TWITCH_OAUTH_TOKEN` | Avatar schreibt seine Antwort zusätzlich in den Twitch-Chat |
| `IDLE_TALK`, `IDLE_AFTER_SEC` | von selbst reden, wenn der Chat ruhig ist |
| `BLOCKED_WORDS` | Wörter, bei denen Nachrichten sofort aussortiert werden |
| `MODEL` | `claude-opus-5-5` (Standard) oder `claude-haiku-5-5` (deutlich günstiger und schneller) |
| `EFFORT` | Denkaufwand der KI, `low` reicht für Chat-Antworten |

## Kosten

- **Claude:** wird pro Antwort über deinen API-Schlüssel abgerechnet. Grobe Schätzung pro Antwort
  (rund 1.300 Wörter-Teile hinein, 300 heraus):
  - `claude-opus-5-5` (Standard, beste Antworten): etwa **1 Cent**. Bei einer Antwort alle 10 Sekunden sind das
    etwa **3 bis 4 € pro Stunde**.
  - `claude-haiku-5-5`: etwa **0,03 Cent**, also etwa **10 Cent pro Stunde**, und schneller.
    Für lange Streams mit viel Chat ist das die günstige Wahl.

  Genaue Preise: <https://www.anthropic.com/pricing>. Leg in der Anthropic Console ein Ausgabenlimit fest.
- **ElevenLabs:** nach deinem ElevenLabs-Tarif (Zeichenkontingent)
- **YouTube-API:** kostenlos, aber mit Tageskontingent. Der Chat wird höchstens alle 6 Sekunden abgefragt, das
  reicht für einige Stunden pro Tag.
- **Twitch:** kostenlos

## Gut zu wissen

- Der Server ist nur auf deinem eigenen PC erreichbar (`127.0.0.1`), niemand von außen kommt ans Steuerpult.
- Der Avatar gibt auf Nachfrage ehrlich zu, eine KI zu sein. Twitch und YouTube verlangen, dass KI-Inhalte
  erkennbar sind. Schreib es am besten auch in deinen Stream-Titel oder in die Kanalbeschreibung.
- Die KI-Moderation ist eine Hilfe, aber kein Ersatz für echte Moderatoren und die Filter von Twitch/YouTube.
  Behalte das Steuerpult im Blick. Der **Stopp**-Knopf beendet sofort, was der Avatar gerade sagt.

## Dateien

```
streamer-avatar/
├── server.js            Hauptprogramm: Chat → KI → Stimme → Overlay
├── lib/
│   ├── brain.js         Claude: Persönlichkeit, Gedächtnis, Antwort + Gefühl
│   ├── queue.js         Warteschlange, Spam-Filter, Prioritäten
│   ├── chat-twitch.js   Twitch-Chat und Ereignisse
│   ├── chat-youtube.js  YouTube-Live-Chat
│   ├── tts.js           ElevenLabs-Stimme
│   └── config.js        Einstellungen aus .env
├── public/
│   ├── overlay.html/.js Avatar für OBS
│   ├── dashboard.html/.js Steuerpult
│   └── avatar/          eigene PNG-Bilder
├── .env.example         Vorlage für die Einstellungen
└── start.bat            Start unter Windows
```
