/**
 * STATIC, die Sendeautomatik von SIGNAL BAY: kommentiert Ladebildschirme, Ergebnisse, Aufstiege und den Alltag auf der
 * Insel. Die Texte stehen hier (Untertitel), die Aufnahmen in castVoice.gen.ts (künstlich erzeugt, tools/cast/voices.py).
 */
export const RAUSCHEN = {
  hello: ['Ach. Da ist ja jemand. Willkommen in Signal Bay. Ich bin Static. Das Rauschen zwischen den Sendern. Und jetzt bin ich der Sender.'],
  title: [
    'Hier ist Static, auf der achtundachtzig Komma acht. Elf Jahre am Stück, und keiner hat mich gefragt.',
    'Signal Bay, guten Abend. Das Wetter: ja.',
    'Sie hören den einzigen Sender der Welt. Umschalten ist zwecklos.',
  ],
  win: [
    'Und gewonnen! Ich wusste es. Ich habe es nur nicht gesagt.',
    'Sieg! Ich spiele jetzt Ihr Lied. Es ist auch mein einziges.',
    'Das war gut. Ich habe kurz aufgehört zu rauschen.',
    'Sie bestimmen diese Woche das Programm. Bitte keine Panflöte.',
  ],
  lose: [
    'Verloren. Im Radio sagt man dazu: technische Störung.',
    'Die anderen waren besser. Das bleibt unter uns. Und allen Hörern.',
    'Nicht schlimm. Ich sende seit elf Jahren, und mir hat noch nie jemand zurückgeschrieben.',
    'Das üben wir noch einmal. Ich habe Zeit.',
  ],
  level: [
    'Eine Stufe höher. Ich habe Ihren Namen etwas lauter gestellt.',
    'Aufstieg! Die Aussicht ist dieselbe, aber man nickt Ihnen jetzt zu.',
    'Ihr Signal wird stärker. Das meine ich technisch. Und auch sonst.',
    'Neue Stufe. Ich habe es ins Programm genommen, direkt nach dem Wetter.',
  ],
  job: ['Da ist jemand sehr zufrieden mit Ihnen. Schauen Sie einmal vorbei.', 'Auftrag erledigt. Ich sage es weiter. Das ist mein Beruf.'],
  idle: [
    'Es ist spät. Oder früh. Meine Uhr ist am Stillen Tag stehen geblieben, und ich fand das höflich.',
    'Eine Durchsage: Wer das gelbe Boot vor der Bar geparkt hat, es schwimmt. Weg.',
    'Krawall und Dead Air sitzen heute wieder an einem Tisch. Einer schreit, einer flüstert. Das ist Fortschritt.',
    'Ich werde oft gefragt, ob ich einsam bin. Nein. Ich werde nie etwas gefragt.',
    'Das Wetter morgen: irgendetwas mit Wasser. Wir sind eine Insel.',
    'Eine Verkehrsmeldung: Jitter.',
    'Verloren gegangen: ein Paar Handschellen. Hinweise bitte an Dead Air. Oder an Magpie. Vor allem an Magpie.',
    'Es folgt eine Minute Stille. Das war gelogen. Ich kann das gar nicht.',
    'Geburtstage heute: keiner. Ich gratuliere trotzdem. Man weiß ja nie.',
    'Falls da draußen jemand zuhört, auf dem Festland: Wir haben Suppe.',
  ],
  // Ladebildschirme: Karten-ID, dazu die Sperrstunde als eigener Modus
  hub: ['Willkommen zurück in Signal Bay. Ich habe das Licht angelassen.'],
  dustfront: ['Dustfront. Achtunddreißig Grad im Schatten. Schatten ist leider aus.'],
  ironworks: ['Ironworks. Der Hafen war früher für Fracht. Heute eher für Meinungsverschiedenheiten.'],
  neon: ['Neon District. Hier hat man den Strom wieder eingeschaltet und dann nicht mehr aufgehört.'],
  frostline: ['Frostline. Bitte bewegen Sie sich. Nicht wegen der Gegner. Wegen der Kälte.'],
  terrarium: ['Terrarium. Ein Regenwald unter Glas. Wer mit Steinen wirft, trifft den Gärtner.'],
  ze_outbreak: ['Quarantänezone. Die Bewohner sind gesellig. Etwas zu gesellig.'],
  ze_lasttrain: ['Der letzte Zug fährt gleich. Er hat elf Jahre Verspätung und wartet auf niemanden mehr.'],
  ze_whiteout: ['Whiteout. Wenn es an der Tür klopft, sagen Sie bitte: besetzt.'],
  blacktide: ['Blacktide. Seegang mittel, Stimmung schlecht, Zähne vorhanden.'],
  curfew: ['Es ist Sperrstunde. Bitte bleiben Sie zu Hause. Außer, Sie haben einen Bohrer dabei.'],
  training: ['Proving Grounds. Hier dürfen Sie danebenschießen. Genießen Sie es.'],
} as const satisfies Record<string, readonly string[]>;
export type RauschenCue = keyof typeof RAUSCHEN;
