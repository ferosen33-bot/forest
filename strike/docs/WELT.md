# SIGNAL BAY: Welt, Leute und Stufen

Stand: 31.12.2026. Was davon geprüft ist, steht in [PROGRESS.md](PROGRESS.md).

## Die Geschichte in fünf Sätzen

Vor elf Jahren ging das Netz aus, überall, an einem Dienstag: der **Stille Tag**. Auf einer kleinen Insel lief ein alter Sender
weiter, weil ihn niemand abgeschaltet hat. **KRAWALL** (Angriff, Orange, Zeichen: eine wilde Welle) will, dass das Signal allen gehört
und laut ist. **DEAD AIR** (Verteidigung, Cyan, Zeichen: eine flache Linie; im Funk heißt so die Stille auf Sendung) will Ruhe im Äther. Statt die
Insel zu zerlegen, gibt es **THE DEAL**: Gestritten wird draußen, in Runden, und wer gewinnt, bestimmt das Programm.
Angesagt wird alles von **STATIC** auf 88,8, der Sendeautomatik, die seit elf Jahren ohne Aufsicht läuft.

Text und Zahlen stehen in `packages/shared/src/cast.ts` (Leute) und `packages/shared/src/dossier.ts` (Rechenregeln).

## Namen

Eigennamen sind überwiegend englisch, mit etwas Deutsch dazwischen (KRAWALL, BOLLWERK, KUTTER, der Stille Tag). Erklärungen, Aufträge und
Gespräche bleiben deutsch. Im Quelltext heißen die Seiten weiter `raven` (1) und `aegis` (2) und die Leute wie früher (`kamin`, `wespe` …),
damit gespeicherte Stände und Aufzeichnungen gültig bleiben. Beide Zeichen stehen als Linienzug in `apps/web/src/game/render/teamSign.ts`.

## Die zwölf Leute

Jede der zwölf Spielfiguren ist eine Person mit Namen, Eigenheiten und einer Geschichte in vier Kapiteln.

| Name | Seite | Aufgabe | Aufträge ab Stufe |
| --- | --- | --- | --- |
| REVERB | KRAWALL | Piratenfunk | 1 |
| JITTER | KRAWALL | Zuerst durch die Tür | 1 |
| MAGPIE | KRAWALL | Kisten, Fracht, Fundsachen | 3 |
| SOOT | KRAWALL | Rauch und Feuer | 6 |
| NIGHTJAR | DEAD AIR | Nachtwache | 1 |
| ANVIL | DEAD AIR | Waffenmeister | 1 |
| PRISM | DEAD AIR | Auswertung | 8 |
| BOLLWERK | DEAD AIR | Mauer. Beruflich. | 12 |
| KUTTER | frei | Fähre nach BLACKTIDE | 3 |
| HYDRANT | frei | Feuerwehr, Restbestand | 4 |
| POLAR | frei | Wirt der Harbor Bar | 1 |
| RUNE | frei | Atelier und Bemalung | 10 |

- Sie **stehen auf der Insel** an ihren Plätzen (`maps/hub.ts`), drehen sich um, grüßen und haben Aufträge (Sprechblase mit „!“).
- Ein **Kapitel** ist ein Auftrag für die normalen Modi, zum Beispiel „20 Abschüsse auf NEON DISTRICT“. Höchstens drei zugleich, ohne
  Frist. Man kann einen Auftrag zurückgeben, der Stand ist dann weg.
- Lohn je Kapitel: 250 / 450 / 700 / 1.200 Erfahrung und 1 / 1 / 2 / 3 Kistenmarken. Nach dem vierten gibt es Titel, Kartenbild und
  eine Lackierung, die es nur dort gibt.

## Stufen

Eine Akte für alle Modi. Nichts davon ist käuflich, nichts verfällt, nichts macht im Spiel stärker.

| Posten nach dem Match | Erfahrung |
| --- | --- |
| Sendezeit | 14 je Minute, höchstens 420 |
| Sieg / bis zum Ende dabei | 160 / 60 |
| Abschuss, Kopfschuss | 12, dazu 5 (in Horden-Modi 2, dazu 1), höchstens 480 und 150 |
| Vorlage, bester Spieler der Runde | 7 und 25, höchstens 120 und 200 |
| Wellen, gerettete Beute | 22 je Welle, höchstens 260; Wert durch 40, höchstens 220 |

- Von Stufe *n* zur nächsten: 450 + 75 × (*n* − 1), höchstens 3.000. Kurzbesuche unter 45 Sekunden zählen nirgends.
- **Jede Stufe bringt etwas**: eine Kistenmarke, alle fünf Stufen zwei und 10 Splitter. Dazu 13 Titel, 12 Kartenbilder und vier
  Lackierungen (Stufe 10, 25, 50, 100).
- **Waffenstufen**: 25 / 75 / 175 / 350 / 700 Abschüsse mit derselben Waffe (@@). „Master“
  schaltet den Master Cut für genau diese Waffe frei.

## Wo man es sieht

- **Dossier** (Stufen, Leute, Waffen) im Menü und auf der Insel, **Spielerkarte** mit Bild, Titel und Stufe
- **Abrechnung** nach jedem Match, Posten für Posten, mit Aufträgen, Waffen und Stufenaufstieg
- Einblendung am Fadenkreuz bei Abschüssen, Karte des Gegners in der Wiederholung
- **Ladebildschirm** mit Bild des Ortes, seiner Geschichte, einem Funkspruch und einem Tipp

## Wer die Akte führt

- **Mit Konto** führt der Server sie (Tabelle aus `apps/server/migrations/014_dossier.sql`): Der Browser meldet nur, welchen Auftrag oder
  Titel er möchte. Erfahrung und Abschüsse kommen aus dem Match, das der Server selbst gerechnet hat.
- **Gegen Bots und „Mit Freunden“** führt sie das Gerät. Sie ist dort veränderbar wie jede Datei auf dem eigenen Rechner und wird
  deshalb nie auf ein Konto übertragen.

## Stimmen und Bilder

- STATIC und die zwölf Leute sprechen mit **künstlichen Stimmen** (Piper, Stimmen Thorsten und Kerstin, CC0), nachbearbeitet mit
  Funkklang. Untertitel stehen immer dabei.
- Porträts und Kartenbilder sind **Aufnahmen aus dem Spiel selbst**, keine Zeichnungen und keine Bilder aus dem Netz.
- Abschaltbar in den Einstellungen: die Radiostimme und die Einblendung der Erfahrung am Fadenkreuz.
