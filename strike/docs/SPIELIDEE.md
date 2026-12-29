# Spielidee: SPERRSTUNDE

Stand: 29.12.2026 · **Erster Versuch gegen Bots ist spielbar** (Insel → M → „Sperrstunde (neu)“). Was davon schon drin ist, steht unten. Der Name ist ein Arbeitstitel, seine Markenlage ist nicht geprüft.

## In einem Satz

Vier Dreierteams steigen in dieselbe gesperrte Stadt ein und holen Beute, dann fällt der Strom aus, die Infizierten kommen, und im letzten Zug sind nur sechs Plätze für zwölf Leute.

## So läuft eine Runde (etwa 12 Minuten)

| Minute | Was passiert |
| --- | --- |
| 0–4 **Einstieg** | Strom an, zwölf Spieler in vier Teams. Tresore und Lager aufbohren: Das dauert und ist laut, jeder in der Nähe hört es. |
| 4–9 **Stromausfall** | Die Stadt wird dunkel. Infizierte kommen und laufen dem Lärm nach. Wer leise ist, wird übersehen. Türen, Tore und Schalter helfen oder verraten einen. |
| 9–12 **Letzter Zug** | Ein Zug fährt ein, sechs Plätze. Man hört Gegner in der Nähe sprechen und kann verhandeln, sich zusammentun oder betrügen. |

## Was daran anders ist

1. **Niemand sitzt draußen.** Wer stirbt, kommt als Infizierter zurück, jagt die anderen und verdient eigene Beute. In CS2 wartet man bis zur nächsten Runde.
2. **Pakt.** Zwei Teams können sich per Taste verbünden. Wer den Pakt bricht, ist für alle auf der Karte markiert, und auf ihn gibt es Kopfgeld.
3. **Lärm ist eine Waffe.** Schüsse, Bohrer und Scherben locken Infizierte an, auch auf andere Teams. Dafür ist der Raumklang mit Echos schon gebaut.
4. **Man verliert nur die Beute dieser Runde.** Skins, Handschuhe und Kleidung sind immer sicher.
5. **Die Beute sind Skins.** Aus dem Zug bringt man Teile mit, aus denen im Atelier Lacke und Kleidung entstehen. Nichts davon macht stärker.
6. **Auch allein.** Eigene Suche nur für Einzelspieler; Bots füllen auf und sind immer als Bots gekennzeichnet.

Ranked 5v5 bleibt daneben bestehen. SPERRSTUNDE wäre das, womit das Spiel auffällt.

## Warum das gerade passt

- Lockere Shooter mit viel Spaß und wenig Frust sind zurück, und Spieler mögen seltsame Begegnungen und Verrat ([PC Gamer, 27.12.2025](https://www.pcgamer.com/games/fps/welcome-to-the-fps-vibe-shift)).
- ROB RUN (Banken ausrauben und entkommen) hatte an einem Tag bis zu 309.097 Spieler gleichzeitig ([games.gg](https://games.gg/news/rob-run-stijgt-van-nr-62-naar-nr-7-in-steams-wereldwijde-hitlijst/)). Kritisiert werden Ruckeln, lauernde Gruppen, harte Verluste und dass es allein zu schwer ist ([gamingpromax.com](https://gamingpromax.com/rob-run-review/)). Punkt 1, 4 und 6 antworten darauf.
- Bei ARC Raiders rufen sich Fremde als „friendly“ an, statt sofort zu schießen ([The Star, 6.4.2026](https://www.thestar.com.my/tech/tech-news/2026/04/06/from-tarkov-to-arc-raiders-the-evolving-landscape-of-extraction-shooters)).
- Warnung: Wardogs erreichte 400.000 gleichzeitige Spieler und fiel wegen Serverproblemen auf 57 % positive Wertungen ([tech4gamers, 13.9.2026](https://tech4gamers.com/indie-shooter-wardogs-400k-players-steam/)). Der Server muss zum Start also halten.

## Was schon da ist und was fehlt

| Im Versuch drin | Fehlt noch |
| --- | --- |
| Vier Dreiertrupps, zwölf Leute; elf davon Bots, alle gekennzeichnet | Online-Räume mit echten Leuten |
| Lagerkisten, Tresore, Haupttresore: Bohren dauert und ist laut; Rucksack mit 12 Plätzen, volle Taschen bremsen | Beute wird zu Teilen für Lacke und Kleidung (jetzt zählt sie nur für das Match) |
| Stromausfall mit Taschenlampen; Infizierte laufen Lärm und Licht nach | eigene Karte (jetzt Neon District, umgebaut) |
| Wer stirbt, jagt als Infizierter weiter: 3 Kopfgeld je Mensch eines anderen Trupps | Pakt zwischen Trupps, Markierung beim Verrat |
| Letzter Zug mit sechs Plätzen, danach Abrechnung je Trupp | Sprachchat mit Leuten in der Nähe |

## Der Versuch in Zahlen

- Ein Match dauert höchstens gut 6 Minuten: 12 s Ausrüsten, 2:20 Einstieg, 2:10 Stromausfall, 1:20 letzter Zug. Kürzer als oben geplant, damit man es schnell noch einmal spielt.
- Welcher Trupp wo einsteigt, wird je Match ausgelost. In 32 Matches nur mit Bots gewannen die Einstiege Nachtmarkt 7, Hinterhof 8, Arkade 3 und Metro-Platz 10 Mal, viermal gab es keinen Sieger. Die Arkade ist noch im Nachteil; mit so wenigen Matches ist das eine grobe Zahl.
- Beim letzten Zug lebten im Mittel 7 bis 8 von 12 Leuten noch als Mensch, und knapp 4 der 6 Plätze waren bei der Abfahrt besetzt.
- Alle Zahlen des Modus (Zeiten, Beute, Lärm, Plätze) stehen an einer Stelle: `packages/shared/src/sim/curfew.ts`.

## Nächster Schritt

Spielen und sagen, ob es Spaß macht. Wenn ja: online mit Freunden, dann Pakt, Sprachchat in der Nähe und eine eigene Karte.
