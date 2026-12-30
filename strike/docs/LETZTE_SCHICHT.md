# LETZTE SCHICHT

Stand: 30.12.2026 · **Spielbar mit drei Bots** (Insel → Tor „LETZTE SCHICHT“ an der Promenade oder M → „Letzte Schicht (neu)“). Der Name ist ein Arbeitstitel, seine Markenlage ist nicht geprüft.

## In einem Satz

Zu viert auf einer sinkenden Bohrinsel: zehn Wellen klettern über die Reling, nach jeder wählt man eine von drei Verbesserungen, am Ende holt einen der Hubschrauber.

## So läuft eine Schicht (etwa 15 Minuten)

| Abschnitt | Was passiert |
| --- | --- |
| **Vorbereiten** (22 s) | Drei Karten, eine nehmen; Waffen kaufen (jede ist erlaubt); mit J „bereit“ melden |
| **Welle** | Gegner klettern an 30 Stellen über die Reling. Ab Welle 2 ruft die Insel einmal je Welle um Hilfe: hinlaufen, E halten, dafür gibt es sofort Hilfe und danach eine Karte mehr |
| **Pause** (30 s) | Geld, Heilung, Karten. Danach stimmt die Mannschaft ab: ruhige See oder Sturm |
| **Boss** in Welle 5 | Der Vorarbeiter: stürmt los und schlägt auf das Deck. Rennt er gegen eine Wand, ist er kurz verwundbar |
| **Boss** in Welle 10 | Die Tiefe: Fangarme schlagen auf das Deck, dort sind sie am besten zu treffen |
| **Rettung** (55 s) | Aufs Hubschrauberdeck. Nur wer dort steht, gilt als gerettet |

Wer fällt, liegt 40 Sekunden am Boden und kann aufgeholfen werden. Danach ist er bis zur nächsten Pause raus. Liegen alle, ist die Schicht vorbei.

## Was daran anders ist

1. **Kein Lauf gleicht dem anderen.** 31 Verbesserungen in sechs Sorten (Kugel, Feuer, Strom, Sprengung, Leben, Gerät) und drei Seltenheiten. Drei Stufen einer Sorte ergeben einen Satz mit eigener Wirkung. Verbesserungen greifen ineinander: Leuchtspur setzt in Brand, Weißglut macht das Feuer stärker, und mit Ölfilm steckt jeder brennende Tote die Gegner ringsum an.
2. **Mehr wagen, mehr bekommen.** Ein Sturm macht die nächste Welle auf eine von sieben Arten gefährlicher (Blutrausch, Stromausfall, Kolosse, Pulverfass, Blitzschlag, Säureregen, Doppelschicht) und bringt vier bessere Karten und mehr Geld.
3. **Die Karte ändert sich.** Das Meer steigt von Welle zu Welle. Ab Welle 8 steht das Kellerdeck unter Wasser, mit ihm seine neun Kletterstellen, Schränke und Einsätze.
4. **Fünf Schichtstufen.** Jede gewonnene Schicht öffnet die nächste: Lehrling, Bohrarbeiter, Vormann, Schichtführer, Letzter Mann.

Nichts davon kostet Geld, und nichts läuft ab. Ruf und Kistenmarken sind dieselben wie in der SPERRSTUNDE.

## Die Karte BLACKTIDE

Eine Bohrinsel bei Nacht mitten im Sturm: Kellerdeck, Hauptdeck, Oberdeck und Hubschrauberdeck, Bohrturm, Kran, Gasfackel, Kantine, Werkstatt, Steuerstand. Ringsum offenes Meer mit echten Wellen, Blitze, Regen, Gischt. Wer über Bord geht, verliert Leben und steht wieder an Deck.

Die Kletterstellen, Schränke, Einsätze und das Hubschrauberdeck stehen in `rig` der Karte (`packages/shared/src/maps/blacktide.ts`).

## Wo was steht

| Was | Datei |
| --- | --- |
| Zahlen: Wellen, Gegner, Verbesserungen, Stürme, Stufen, Meer | `packages/shared/src/sim/shift.ts` |
| Ablauf, Bosse, Wirkung der Verbesserungen, Bots | `packages/shared/src/sim/modes/ShiftMode.ts` |
| Schichtbuch: Bestmarken, offene Stufen, Ruf, Sammlung (reine Rechnung) | `packages/shared/src/shiftBook.ts` |
| Speicher auf diesem Gerät (`strike.shift.v1`) | `apps/web/src/shift.ts` |
| Bild: Meer, Himmel, Inselteile, Gegner, Fangarme | `apps/web/src/game/render/rig*.ts`, `shift*.ts` |
| Anzeige im Spiel, Ergebnis, Startseite | `apps/web/src/ui/hud/Shift*.tsx`, `ui/shiftBoard.tsx`, `ui/hub/ShiftScreen.tsx` |

## Mit Freunden

- **Über den Server:** Allein kommt man in eine offene Schicht, mit einer Gruppe spielt ihr zusammen; freie Plätze füllen gekennzeichnete Bots.
  Mehr als vier passen nicht hinein. „Nur meine Gruppe“ schließt die Schicht für Fremde.
- **Im Tester ohne Server:** „Mit Freunden“ → Modus Letzte Schicht. Das Spiel rechnet im Browser des Gastgebers.
- Die Stufe wählt der Leiter der Gruppe, sonst wer am längsten da ist. Er kann nur Stufen wählen, die er selbst freigespielt hat.
- „Noch eine Schicht“ gilt gemeinsam, das Ergebnis landet bei jedem im eigenen Schichtbuch.

## In Zahlen (nur Bots, mit Menschen noch nicht gemessen)

Vier Bots allein, 30.12.2026:

| Stufe | Bot-Stärke | Gerettet | Dauer im Mittel | Häufigstes Ende |
| --- | --- | --- | --- | --- |
| Lehrling | 0,55 | 6 von 16 | 8,8 min | Welle 7 |
| Bohrarbeiter | 0,7 | 3 von 16 | 7,9 min | Welle 7 |
| Vormann | 0,8 | 1 von 12 | 7,9 min | Welle 9 |
| Schichtführer | 0,9 | 1 von 12 | 6,6 min | Welle 5 |
| Letzter Mann | 1 | 0 von 12 | 4,7 min | Welle 4 |

Ein gewonnener Lauf dauert bei Bots 11 bis 12,5 Minuten. Menschen brauchen länger, weil sie Karten lesen und einkaufen.

## Was noch fehlt

- Balance mit echten Spielern.
- Bildrate auf einer echten Grafikkarte. Bisher gibt es nur Aufnahmen ohne Grafikkarte.
