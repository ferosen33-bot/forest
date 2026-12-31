import type { LookSide } from './looks';
import type { ModeId } from './protocol';
import { WEAPON_BY_ID, type WeaponCategory } from './weapons';

/**
 * Die Leute von SIGNAL BAY. Jede der zwölf Spielfiguren (looks.ts) ist eine Person mit Namen, Eigenheiten und einer kleinen
 * Geschichte in vier Kapiteln. Ein Kapitel ist ein Auftrag für die normalen Spielmodi (dossier.ts rechnet ab). Es gibt keine
 * Fristen: Was man angenommen hat, bleibt liegen, bis man es erledigt.
 */
export const WORLD = {
  place: 'SIGNAL BAY',
  freq: '88,8',
  motto: 'Elf Jahre Funkstille. Eine Insel sendet noch.',
  story: [
    'Vor elf Jahren ging das Netz aus. Alles, überall, an einem Dienstag. Die Leute nennen ihn den Stillen Tag.',
    'Auf einer kleinen Insel lief ein alter Sender weiter, weil niemand daran gedacht hatte, ihn abzuschalten. Wer hier sendet, wird auf der halben Welt gehört.',
    'RAVEN sagt: Das Signal gehört allen. AEGIS sagt: Ein Signal ohne Ordnung ist nur Lärm. Beide haben recht, und beide haben zu viele Waffen.',
    'Statt die Insel in Schutt zu legen, gibt es DIE ABMACHUNG: Gestritten wird draußen, in Runden, fünf gegen fünf. Wer gewinnt, bestimmt das Programm. Danach trinken alle in derselben Bar.',
    'Angesagt wird das Ganze von RAUSCHEN, der Sendeautomatik. Sie läuft seit elf Jahren ohne Aufsicht und hat inzwischen zu allem eine Meinung.',
  ],
} as const;

export type GoalWhat = 'kills' | 'hs' | 'assists' | 'mvps' | 'wins' | 'matches' | 'damage' | 'waves' | 'value' | 'seats';
export type GoalModes = 'five' | 'zombie' | 'curfew' | 'shift' | 'open';
export const GOAL_MODES: Record<GoalModes, { modes: readonly ModeId[]; name: string }> = {
  five: { modes: ['competitive', 'casual'], name: 'im 5v5' },
  zombie: { modes: ['zombie'], name: 'in Zombie Escape' },
  curfew: { modes: ['curfew'], name: 'in der SPERRSTUNDE' },
  shift: { modes: ['shift'], name: 'in der LETZTEN SCHICHT' },
  open: { modes: ['deathmatch', 'armsrace'], name: 'in Deathmatch oder Wettrüsten' },
};
export interface Goal {
  what: GoalWhat;
  n: number;
  /** muss in einem einzigen Match gelingen */
  once?: true;
  mode?: GoalModes;
  /** Karten-ID und ihr Name */
  map?: readonly [string, string];
  /** nur mit dieser Waffengattung oder Waffe */
  gun?: WeaponCategory | (string & {});
}
const GUNS: Partial<Record<WeaponCategory, string>> = { pistol: 'Pistolen', smg: 'Maschinenpistolen', shotgun: 'Schrotflinten', lmg: 'Maschinengewehren', rifle: 'Sturmgewehren', dmr: 'Präzisionsgewehren', sniper: 'Scharfschützengewehren', knife: 'dem Messer', grenade: 'Granaten' };
const num = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const COUNT: Record<GoalWhat, (n: string, one: boolean) => string> = {
  kills: (n, one) => `${n} ${one ? 'Abschuss' : 'Abschüsse'}`,
  hs: (n, one) => `${n} ${one ? 'Kopfschuss' : 'Kopfschüsse'}`,
  assists: (n, one) => `${n} ${one ? 'Vorlage' : 'Vorlagen'}`,
  mvps: (n) => `${n}-mal bester Spieler einer Runde`,
  wins: (n, one) => `${n} ${one ? 'Sieg' : 'Siege'}`,
  matches: (n, one) => `${n} ${one ? 'Match' : 'Matches'} zu Ende spielen`,
  damage: (n) => `${n} Schaden`,
  waves: (n, one) => `${n} ${one ? 'Welle' : 'Wellen'} überstehen`,
  value: (n) => `Beute im Wert von ${n} im Zug`,
  seats: (n, one) => (one ? 'Einen Platz im Zug bekommen' : `${n}-mal einen Platz im Zug bekommen`),
};
export function goalText(g: Goal): string {
  const gun = g.gun ? ` mit ${GUNS[g.gun as WeaponCategory] ?? WEAPON_BY_ID[g.gun]?.name ?? g.gun}` : '';
  const where = [g.map ? `auf ${g.map[1]}` : '', g.mode ? GOAL_MODES[g.mode].name : ''].filter(Boolean).join(' ');
  return `${g.once ? 'In einem Match: ' : ''}${COUNT[g.what](num(g.n), g.n === 1)}${gun}${where ? ` ${where}` : ''}`;
}

export interface Chapter {
  title: string;
  /** Bitte der Person und ihre Worte danach */
  ask: string;
  done: string;
  goal: Goal;
}
export interface Person {
  id: string;
  /** Rufname; `civil` steht in der Akte */
  name: string;
  civil: string;
  side: LookSide;
  look: number;
  job: string;
  /** ein Satz für Auswahl und Ladebildschirm */
  line: string;
  bio: string;
  /** Spruch der eigenen Figur nach einer gewonnenen Runde */
  quote: string;
  /** gesprochene Begrüßungen auf der Insel */
  hello: readonly [string, string, string];
  /** Kennfarbe */
  color: string;
  /** Stufe, ab der die Person einem Aufträge gibt */
  from: number;
  /** Station der Insel, an der sie steht */
  at: string;
  /** Lohn der ganzen Geschichte: Lackierung (skins.ts) und Titel */
  paint: string;
  title: string;
  chapters: readonly [Chapter, Chapter, Chapter, Chapter];
}

export const CAST: readonly Person[] = [
  {
    id: 'kamin',
    name: 'KAMIN',
    civil: 'Jaro Winter',
    side: 1,
    look: 0,
    job: 'Rauch und Feuer',
    line: 'Hat die Maske seit elf Jahren nicht abgenommen.',
    bio: 'War Schornsteinfeger, bis es keine Schornsteine mehr zu fegen gab. Behauptet, er könne am Geruch erkennen, wer eine Rauchgranate gebaut hat. Mit Maske. Niemand fragt nach.',
    quote: 'Riecht ihr das? Das ist Erfolg. Oder mein Ärmel brennt.',
    hello: ['Na, auch so verraucht hier? Ach nein, das bin ich.', 'Wer im Rauch steht, wird nicht gesehen. Alte Kaminweisheit.', 'Komm näher. Nein, nicht auf die Granaten.'],
    color: '#ff8a3c',
    from: 6,
    at: 'nades',
    paint: 's_kamin',
    title: 'Kamins Lehrling',
    chapters: [
      { title: 'Anzünden', ask: 'Du willst was über Feuer lernen? Dann wirf erst mal was. Und zwar dahin, wo jemand steht. Theorie kommt später.', done: 'Na also. Augenbrauen noch dran? Dann hast du mehr Talent als ich am ersten Tag.', goal: { what: 'kills', n: 5, gun: 'grenade' } },
      { title: 'Alte Heimat', ask: 'IRONWORKS. Da hab ich achtzig Schlote gefegt. Spiel dort drei Matches und sag mir, ob der große noch steht.', done: 'Er steht noch? Gut. Da liegt mein Butterbrot drin. Seit elf Jahren. Nein, hol es nicht.', goal: { what: 'matches', n: 3, map: ['ironworks', 'IRONWORKS'] } },
      { title: 'Heißer Kopf', ask: 'Im Rauch siehst du nur Umrisse. Also übe, den richtigen Teil davon zu treffen. Oben. Dreißigmal.', done: 'Dreißig! Ich hab mitgezählt. Gut, bei zwölf bin ich eingeschlafen, aber ich glaub dir.', goal: { what: 'hs', n: 30 } },
      { title: 'Die Maske', ask: 'Hol mir fünf Siege im 5v5. Danach erzähl ich dir, warum ich die Maske nicht abnehme. Versprochen.', done: 'Also gut. Der Verschluss klemmt. Seit elf Jahren. Mehr ist da nicht. Erzähl es keinem, die glauben alle an ein dunkles Geheimnis. Hier, meine Farbe. Trag sie mit Würde.', goal: { what: 'wins', n: 5, mode: 'five' } },
    ],
  },
  {
    id: 'antenne',
    name: 'ANTENNE',
    civil: 'Milla Voss',
    side: 1,
    look: 1,
    job: 'Piratenfunk',
    line: 'Sendet nachts, was tagsüber verboten ist: gute Musik.',
    bio: 'Hat als Kind mit einer Kuchengabel und dreißig Metern Klingeldraht das erste Signal nach dem Stillen Tag aufgefangen. Es war der Wetterbericht. Sie hat geweint. Seitdem ist sie bei RAVEN.',
    quote: 'Das war live. Wer es verpasst hat: Wiederholung gibt es nicht.',
    hello: ['Hey, frische Stimme! Bleib dran, ich zeig dir die Insel.', 'Achtundachtzig Komma acht. Merk dir das. Das ist zu Hause.', 'Hörst du das Rauschen? Ich auch. Die Leitung ist sauber.'],
    color: '#ff5fb0',
    from: 1,
    at: 'info',
    paint: 's_antenne',
    title: 'Mitternachtssender',
    chapters: [
      { title: 'Erste Sendung', ask: 'Du bist neu, das hör ich am Schritt. Mach einfach mit: zwei Matches, egal wo, egal wie es ausgeht. Ich sag dich an.', done: 'Hast du es gehört? Dein Name, auf der 88,8! Gut, ich hab ihn falsch ausgesprochen. Aber laut.', goal: { what: 'matches', n: 2 } },
      { title: 'Störsender', ask: 'Irgendwer legt mir auf NEON DISTRICT ein Pfeifen auf die Frequenz. Geh hin, mach Lärm. Zwanzig Abschüsse sollten reichen, um das zu übertönen.', done: 'Pfeifen ist weg. Es war übrigens mein eigener Teekessel. Aber die Einschaltquote war fantastisch.', goal: { what: 'kills', n: 20, map: ['neon', 'NEON DISTRICT'] } },
      { title: 'Duett', ask: 'Allein senden ist nur Selbstgespräch. Hilf den anderen: fünfzehn Vorlagen. Ich will hören, dass da ein Team spielt.', done: 'Das war fast schon mehrstimmig! RAUSCHEN hat geseufzt. Bei RAUSCHEN ist das Applaus.', goal: { what: 'assists', n: 15 } },
      { title: 'Der Wetterbericht', ask: 'Ich such den Menschen, der damals den Wetterbericht vorgelesen hat. Acht Siege, dann hab ich genug Sendezeit, um die ganze Küste abzufragen.', done: 'Ich hab die Stimme gefunden. Es war RAUSCHEN. Schon damals. Es hat elf Jahre lang jeden Morgen das Wetter gesagt, für den Fall, dass jemand zuhört. Ich brauch kurz einen Moment. Nimm das hier.', goal: { what: 'wins', n: 8 } },
    ],
  },
  {
    id: 'wespe',
    name: 'WESPE',
    civil: 'Tarek Linde',
    side: 1,
    look: 2,
    job: 'Zuerst durch die Tür',
    line: 'Schnell rein, schneller raus. Türen sind Vorschläge.',
    bio: 'Hält den Inselrekord für „in ein Gebäude hinein und durch ein anderes Fenster wieder heraus“. Trinkt vier Espresso vor dem Frühstück. Das Frühstück ist ein Espresso.',
    quote: 'Fertig! Sind die anderen auch schon da? Nein? Ich lauf noch mal.',
    hello: ['Da bist du ja! Los, los, los!', 'Ich steh hier schon ewig. Vier Sekunden!', 'Nicht reden. Rennen!'],
    color: '#ffd02e',
    from: 1,
    at: 'training',
    paint: 's_wespe',
    title: 'Erster durch die Tür',
    chapters: [
      { title: 'Warmlaufen', ask: 'Fünfzehn Abschüsse, Deathmatch oder Wettrüsten. Da gibt es keine Pausen. Pausen sind für Leute mit Stühlen.', done: 'Siehst du? Ging doch! Und jetzt gleich noch mal! Nein? Na gut. Aber innerlich noch mal!', goal: { what: 'kills', n: 15, mode: 'open' } },
      { title: 'Kurze Wege', ask: 'Maschinenpistole. Klein, laut, ungeduldig. Wie ich. Fünfundzwanzig Stück damit.', done: 'Das Geräusch! Hast du das Geräusch gehört? Brrrrt! Ich hab Gänsehaut.', goal: { what: 'kills', n: 25, gun: 'smg' } },
      { title: 'In einem Zug', ask: 'Zwanzig Abschüsse. In EINEM Match. Nicht zwei. Eins. Ich warte hier. Beeil dich.', done: 'Zwanzig! In einem! Ich hab in der Zeit sechsmal die Promenade geschafft. Unentschieden.', goal: { what: 'kills', n: 20, once: true } },
      { title: 'Stehenbleiben', ask: 'Jetzt was Schweres. Sei zehnmal der Beste einer Runde. Dafür muss man manchmal … warten. Ich weiß. Ich weiß!', done: 'Weißt du, ich renn so, weil am Stillen Tag alle stehen geblieben sind. Alle. Einfach so, auf der Straße, und haben auf ihre Geräte geguckt. Ich will nie wieder stehen bleiben. Hier. Und jetzt: los!', goal: { what: 'mvps', n: 10 } },
    ],
  },
  {
    id: 'elster',
    name: 'ELSTER',
    civil: 'Nico Fahrenholz',
    side: 1,
    look: 3,
    job: 'Kisten, Fracht, Fundsachen',
    line: '‚Gefunden‘ ist ein weiter Begriff.',
    bio: 'Leitet das Depot. Weiß immer, was in einer Kiste ist, sagt es aber nie. Wurde angeblich dreimal von AEGIS verhaftet und hat jedes Mal die Handschellen behalten.',
    quote: 'Das hier gehört jetzt uns. Papiere kommen später. Sehr viel später.',
    hello: ['Pst. Willst du eine Kiste? Frag nicht, woher.', 'Alles legal. Na ja. Alles da.', 'Du glänzt heute so. Ist das neu? Pass gut drauf auf.'],
    color: '#4fe3d0',
    from: 3,
    at: 'cases',
    paint: 's_elster',
    title: 'Ehrlicher Finder',
    chapters: [
      { title: 'Nachtschicht', ask: 'In der SPERRSTUNDE liegt Zeug herum, das keiner vermisst. Noch nicht. Bring Beute für fünftausend in den Zug.', done: 'Schön. Sehr schön. Das war nie hier, du warst nie hier, und die Quittung isst du bitte auf.', goal: { what: 'value', n: 5000, mode: 'curfew' } },
      { title: 'Zollfrei', ask: 'Auf DUSTFRONT stehen Kisten von mir. Unter einem Laster. Gewinn dort zweimal, dann guckt keiner so genau hin.', done: 'Kisten sind da. In einer war übrigens eine Katze. Sie heißt jetzt Zoll.', goal: { what: 'wins', n: 2, map: ['dustfront', 'DUSTFRONT'] } },
      { title: 'Leise Töne', ask: 'Pistolen. Klein, passen in jede Tasche, auch in fremde. Zwanzig Abschüsse damit, ich will sehen, dass du Fingerspitzen hast.', done: 'Hübsch. Du hast nicht zufällig noch meine Uhr? Ah. Doch. Danke. Guter Griff.', goal: { what: 'kills', n: 20, gun: 'pistol' } },
      { title: 'Rückgabe', ask: 'Hör zu. Es gibt eine Kiste, die ich zurückgeben muss. Dafür brauch ich den letzten Zug, viermal. Halt mir einen Platz frei.', done: 'War ein Teddybär drin. Hab ich am Stillen Tag aus einem Koffer genommen, da war ich neun. Die Besitzerin ist jetzt vierzig. Sie hat gelacht. Ich auch. Nimm die Farbe und sag keinem, dass ich weich bin.', goal: { what: 'seats', n: 4, mode: 'curfew' } },
    ],
  },
  {
    id: 'uhu',
    name: 'UHU',
    civil: 'Bela Quast',
    side: 2,
    look: 0,
    job: 'Nachtwache',
    line: 'Vier Augen, alle offen.',
    bio: 'Schiebt seit neun Jahren freiwillig die Nachtschicht. Kennt jeden Schatten der Insel beim Vornamen. Tagsüber sitzt das Nachtsichtgerät trotzdem, „falls jemand das Licht ausmacht“.',
    quote: 'Ich hab euch gesehen. Schon gestern.',
    hello: ['Leise. Ich höre dich seit der Promenade.', 'Du blinzelst zu oft.', 'Nachts ist die Insel schöner. Da sieht man die Leute nicht.'],
    color: '#7dff9b',
    from: 1,
    at: 'neon',
    paint: 's_uhu',
    title: 'Dritte Nachtwache',
    chapters: [
      { title: 'Aus der Ferne', ask: 'Nimm ein Scharfschützengewehr. Such dir einen Platz. Atme. Zehn Treffer, die zählen. Mehr sage ich nicht.', done: 'Zehn. Du hast beim vierten die Luft angehalten. Hab ich gehört. Von hier.', goal: { what: 'kills', n: 10, gun: 'sniper' } },
      { title: 'Runde drehen', ask: 'Zwei Nächte SPERRSTUNDE. Ich kann nicht überall sein. Doch, eigentlich schon. Aber geh trotzdem.', done: 'Bericht? Brauch ich nicht. Der Automat in der Ecke hat geflackert, du hast dich erschreckt. War ein guter Sprung.', goal: { what: 'matches', n: 2, mode: 'curfew' } },
      { title: 'Zwischen die Augen', ask: 'Wer lange hinschaut, sieht mehr. Fünfzig Kopfschüsse. Lass dir Zeit. Ich hab welche.', done: 'Fünfzig. Weißt du, was Eulen und wir gemeinsam haben? Wir sind beide müde. Geh schlafen.', goal: { what: 'hs', n: 50 } },
      { title: 'Morgengrauen', ask: 'Ich hab seit neun Jahren keinen Sonnenaufgang gesehen. Zu hell für das Gerät. Gewinn mir zehn Matches. Ich brauch einen Grund, es abzunehmen.', done: 'Heute Morgen, sechs Uhr zwölf. Ich hab das Gerät hochgeklappt. Orange. Ich hatte vergessen, dass es orange ist. Danke. Hier, das ist mein Grün. Du brauchst es jetzt mehr als ich.', goal: { what: 'wins', n: 10 } },
    ],
  },
  {
    id: 'amboss',
    name: 'AMBOSS',
    civil: 'Gero Stahl',
    side: 2,
    look: 1,
    job: 'Waffenmeister',
    line: 'Gibt jeder Waffe einen Namen. Und Hausarrest.',
    bio: 'Verwaltet die Waffenkammer für beide Seiten, weil sich sonst keiner traut. Wer ein Gewehr schmutzig zurückbringt, bekommt ein Gespräch. Niemand hat je zwei Gespräche gebraucht.',
    quote: 'Sauber geschossen. Und jetzt sauber gemacht. Beides, bitte.',
    hello: ['Finger vom Abzug. Finger vom Tresen. So. Guten Tag.', 'Welche hast du heute mitgenommen? Sag mir, dass du sie geölt hast.', 'Eine Waffe ist wie ein Hund. Nur dass der Hund aufräumt.'],
    color: '#6fc3ff',
    from: 1,
    at: 'weapons',
    paint: 's_amboss',
    title: 'Hüter des Lappens',
    chapters: [
      { title: 'Grundausstattung', ask: 'Bevor du hier was Teures anfasst: zwanzig Abschüsse mit Sturmgewehren. Ich will wissen, ob du am richtigen Ende hältst.', done: 'Richtiges Ende, sauberer Abzug. Und du hast sie abgeputzt. Ich hab da was im Auge. Öl. Es ist Öl.', goal: { what: 'kills', n: 20, gun: 'rifle' } },
      { title: 'Nahbereich', ask: 'Die Schrotflinten schmollen. Keiner nimmt sie mit, alle wollen nur Reichweite. Geh mit ihnen aus. Fünfzehnmal.', done: 'Schau, wie sie glänzen. Die hatten einen schönen Tag. Danke, dass du dir Zeit genommen hast.', goal: { what: 'kills', n: 15, gun: 'shotgun' } },
      { title: 'Belastungsprobe', ask: 'Ich brauch Zahlen für mein Heft. Fünfundzwanzigtausend Schaden, egal womit. Und ich will hinterher keine Kratzer sehen.', done: 'Fünfundzwanzigtausend. Ein Kratzer. Einer. Ich hab ihn schon poliert, wir reden nicht darüber.', goal: { what: 'damage', n: 25000 } },
      { title: 'Lancer', ask: 'Die Lancer DMR hängt seit Jahren an der Wand. Sie gehörte meinem Bruder. Der ist damals zu RAVEN gegangen. Dreißig Abschüsse damit. Sie soll wieder arbeiten.', done: 'Er war gestern hier. Mein Bruder. Hat gesagt, er hat die Lancer im Funk gehört, am Klang erkannt. Wir haben zusammen den Lauf geputzt. Kein Wort geredet. War schön. Nimm das.', goal: { what: 'kills', n: 30, gun: 'marksman' } },
    ],
  },
  {
    id: 'prisma',
    name: 'PRISMA',
    civil: 'Ines Valko',
    side: 2,
    look: 2,
    job: 'Auswertung',
    line: 'Zählt alles. Auch, wie oft du das hier liest.',
    bio: 'Führt die Ruhmeshalle und sämtliche Statistiken. Kann dir auf zwei Nachkommastellen sagen, wie wahrscheinlich es ist, dass du gleich etwas Dummes tust. Sie liegt meistens richtig.',
    quote: 'Siegchance vor der Runde: 38,2 Prozent. Ich liebe es, falsch zu liegen.',
    hello: ['Achtundsiebzig Prozent deiner Besuche dauern unter zehn Sekunden.', 'Deine Werte sind da. Setz dich lieber.', 'Ich habe eine Tabelle über dich. Eine schöne.'],
    color: '#9d8cff',
    from: 8,
    at: 'stats',
    paint: 's_prisma',
    title: 'Statistischer Ausreißer',
    chapters: [
      { title: 'Stichprobe', ask: 'Ich brauche Daten. Fünf Matches auf beliebigen Karten. Bitte verhalte dich natürlich. Also schlecht. Ich meine: normal.', done: 'Vielen Dank. Du bist jetzt Zeile 4.118. Das ist eine gute Zeile. Sie liegt neben meiner.', goal: { what: 'matches', n: 5 } },
      { title: 'Ausreißer', ask: 'Statistisch schafft niemand in deiner Gruppe acht Kopfschüsse in einem Match. Widerleg mich. Bitte. Es ist so langweilig hier.', done: 'Acht. Ich musste die Achse verlängern. Weißt du, wann ich das letzte Mal eine Achse verlängert habe?', goal: { what: 'hs', n: 8, once: true } },
      { title: 'Kontrollgruppe', ask: 'FROSTLINE. Alle meine Werte von dort sind seltsam. Vier Matches. Und zieh dich warm an, das ist kein Messwert, das ist ein Rat.', done: 'Die Werte sind normal. Der Sensor war eingefroren. Ich habe drei Jahre lang das Wetter gemessen und es ‚Moral‘ genannt.', goal: { what: 'matches', n: 4, map: ['frostline', 'FROSTLINE'] } },
      { title: 'Der Fehler', ask: 'In meinen Daten vom Stillen Tag gibt es einen Fehler. Eine einzige Person hat um 14:07 Uhr gelacht. Zwölf Siege, dann habe ich Zugriff auf das Archiv.', done: 'Es war ich. Ich war sieben. Der Strom war weg und mein Vater hatte zum ersten Mal Zeit, mit mir Karten zu spielen. Ich lösche den Fehler nicht. Hier. Das ist in keiner Tabelle.', goal: { what: 'wins', n: 12 } },
    ],
  },
  {
    id: 'bollwerk',
    name: 'BOLLWERK',
    civil: '[geschwärzt]',
    side: 2,
    look: 3,
    job: 'Mauer. Beruflich.',
    line: 'Ob da jemand drin ist, weiß keiner. Es gießt aber Blumen.',
    bio: 'Steht. Spricht selten, dann in kurzen Sätzen. Die Personalakte besteht aus schwarzen Balken und einem Foto von einem Farn. Der Farn heißt Klaus.',
    quote: 'Tür zu. Problem weg. Farn gießen.',
    hello: ['Halt. Ah. Du. Weiter.', 'Ich stehe hier. Das ist meine Aufgabe. Und du?', 'Nicht auf das Gras treten.'],
    color: '#8fb8a0',
    from: 12,
    at: 'ranked',
    paint: 's_bollwerk',
    title: 'Klaus’ Pate',
    chapters: [
      { title: 'Halten', ask: 'Fünf Siege. Fünf gegen fünf. Du hältst. Ich zähle.', done: 'Fünf. Gut gehalten. Du darfst dich kurz anlehnen.', goal: { what: 'wins', n: 5, mode: 'five' } },
      { title: 'Grünzeug', ask: 'TERRARIUM. Dort ist es feucht. Klaus mag feucht. Fünf Matches. Sieh nach, ob es den Pflanzen gut geht.', done: 'Den Pflanzen geht es gut. Das ist wichtig. Dir auch? Das ist auch wichtig. Etwas weniger.', goal: { what: 'matches', n: 5, map: ['terrarium', 'TERRARIUM'] } },
      { title: 'Vor die Mannschaft', ask: 'Jemand muss vorne stehen. Fünfzigtausend Schaden. Dann hinten Vorlagen für die anderen. Fang mit dem ersten an.', done: 'Die anderen sagen, du bist jetzt auch ein Bollwerk. Es gibt nur ein Bollwerk. Aber gut. Du bist ein Zaun.', goal: { what: 'damage', n: 50000 } },
      { title: 'Ableger', ask: 'Klaus hat einen Ableger bekommen. Er braucht einen Platz am Fenster. Sei fünfzehnmal der Beste. Ein Fenster muss man sich verdienen.', done: 'Der Ableger heißt wie du. Er wächst schief. Das ist kein Vorwurf. Ich nehme den Helm sonst nie ab. Aber er sollte wissen, wer ihn gießt. Hier. Farbe von Moos. Beste Farbe.', goal: { what: 'mvps', n: 15 } },
    ],
  },
  {
    id: 'kutter',
    name: 'KUTTER',
    civil: 'Fiete Harms',
    side: 3,
    look: 0,
    job: 'Fähre nach BLACKTIDE',
    line: 'Fährt bei jedem Wetter. Auch wenn man ihn bittet, es zu lassen.',
    bio: 'Fährt das einzige Boot, das bei Sturm zur Bohrinsel übersetzt. Es heißt „Zweiter Versuch“. Nach dem ersten fragt man besser nicht.',
    quote: 'Moin. Das war jetzt aber mal ordentlich, nich.',
    hello: ['Moin.', 'Bisschen Wind heut. Fahren wir trotzdem.', 'Schwimmwesten sind unterm Sitz. Einer hat eine.'],
    color: '#5aa7d6',
    from: 3,
    at: 'blacktide',
    paint: 's_kutter',
    title: 'Seefest',
    chapters: [
      { title: 'Überfahrt', ask: 'Willst rüber? Denn man los. Halt da drüben fünf Wellen durch, dann hol ich dich wieder ab. Meistens.', done: 'Siehste. Bist noch ganz. Hab extra langsam gemacht mit dem Abholen, wollt nich stören.', goal: { what: 'waves', n: 5, mode: 'shift' } },
      { title: 'Beifang', ask: 'Die Viecher knabbern mir am Rumpf. Mach mir hundertfuffzig davon weg, denn is Ruhe im Kahn.', done: 'Rumpf is heil. Und ich hab sieben Zähne rausgezogen. Nich meine. Willst einen?', goal: { what: 'kills', n: 150, mode: 'shift' } },
      { title: 'Zweiter Versuch', ask: 'Gewinn mir eine ganze Schicht. Bis zum Hubschrauber. Hat hier noch nich jeder geschafft. Ich auch nich.', done: 'Hab vom Boot aus zugeguckt. Hab sogar gewinkt. War dunkel, macht nix.', goal: { what: 'wins', n: 1, mode: 'shift' } },
      { title: 'Erster Versuch', ask: 'Na schön. Vierzig Wellen, denn erzähl ich dir vom ersten Boot.', done: 'War das Boot von meinem Vadder. Hab am Stillen Tag damit Leute vonner Bohrinsel geholt. Beim vierten Mal is es abgesoffen, aber da war’n alle schon runter. Sechsundvierzig Mann. Da fragt nie einer nach. Hier, min Farbe.', goal: { what: 'waves', n: 40, mode: 'shift' } },
    ],
  },
  {
    id: 'hydrant',
    name: 'HYDRANT',
    civil: 'Sami Brandt',
    side: 3,
    look: 1,
    job: 'Feuerwehr, Restbestand',
    line: 'Letzter Löschzug der Stadt. Der Zug fehlt.',
    bio: 'Ist mit dem Helm von jemand anderem aus der Quarantänezone gekommen und hat ihn seitdem nicht hergegeben. Fragt jeden, ob er einen Rauchmelder hat. Das ist kein Scherz. Prüf deinen Rauchmelder.',
    quote: 'Alle raus? Alle raus. Dann ist es ein guter Tag.',
    hello: ['Notausgang ist hinter dir. Nur, damit du es weißt.', 'Hast du einen Rauchmelder? Hast du ihn geprüft?', 'Wir gehen zusammen rein, wir gehen zusammen raus.'],
    color: '#e6f04a',
    from: 4,
    at: 'ze_outbreak',
    paint: 's_hydrant',
    title: 'Letzter Löschzug',
    chapters: [
      { title: 'Einsatz', ask: 'Quarantänezone. Da drin sind noch Leute. Drei Matches Zombie Escape. Du musst nicht gewinnen. Du musst hingehen.', done: 'Du bist hingegangen. Weißt du, wie viele das nicht tun? Setz dich. Trink was. Wasser. Es ist immer Wasser.', goal: { what: 'matches', n: 3, mode: 'zombie' } },
      { title: 'Fluchtweg', ask: 'Und jetzt holen wir sie raus. Drei Siege. Niemand bleibt zurück, der noch laufen kann.', done: 'Dreimal alle raus, die wollten. Ich hab die Namen in den Helm geschrieben. Deiner steht vorne.', goal: { what: 'wins', n: 3, mode: 'zombie' } },
      { title: 'Rückzug decken', ask: 'Einer muss hinten bleiben und schießen, damit die anderen laufen. Hundert. Danach reden wir über den Helm.', done: 'Hundert. Du zitterst. Das ist richtig so. Wer nicht zittert, hört irgendwann auf hinzugehen.', goal: { what: 'kills', n: 100, mode: 'zombie' } },
      { title: 'Der Helm', ask: 'Er gehörte meiner Wachführerin. Sie ist zurück in den Zug, um noch jemanden zu holen. ZE LAST TRAIN. Gewinn dort zweimal. Einmal für sie, einmal für den, den sie geholt hat.', done: 'Der, den sie geholt hat, war ich. So. Jetzt weißt du es. Hier, das ist die Farbe der Streifen. Man sieht sie im Dunkeln. Das ist der ganze Sinn.', goal: { what: 'wins', n: 2, map: ['ze_lasttrain', 'ZE LAST TRAIN'] } },
    ],
  },
  {
    id: 'polar',
    name: 'POLAR',
    civil: 'Ole Nordahl',
    side: 3,
    look: 2,
    job: 'Wirt der Hafenbar',
    line: 'Friert seit Whiteout nicht mehr. Der Mantel ist Gewohnheit.',
    bio: 'Hat allein auf einer Polarstation überwintert, während draußen etwas an die Tür klopfte. Hat irgendwann „besetzt“ gerufen. Seitdem erschreckt ihn nichts mehr, außer leeren Gläsern.',
    quote: 'Runde geht aufs Haus! Welches Haus? Das da. Das brennt.',
    hello: ['Setz dich! Suppe ist heiß, Bier ist kalt, Gespräch ist umsonst.', 'Bei mir sitzen RAVEN und AEGIS am selben Tresen. Weil ich nur einen habe.', 'Draußen Krieg, drinnen Schuhe abtreten.'],
    color: '#ffb469',
    from: 1,
    at: 'friends',
    paint: 's_polar',
    title: 'Stammgast',
    chapters: [
      { title: 'Deckel aufmachen', ask: 'Neuer Gast, neuer Deckel! Regel des Hauses: Wer drei Matches gespielt hat, bekommt die Suppe umsonst. Wer fragt, was drin ist, nicht.', done: 'Hier, deine Suppe. Du hast nicht gefragt. Du bist mir sympathisch.', goal: { what: 'matches', n: 3 } },
      { title: 'Runde schmeißen', ask: 'Eine Bar lebt davon, dass einer was zu feiern hat. Gewinn dreimal und erzähl es laut. Du darfst übertreiben.', done: 'Und dann waren es wirklich ZWÖLF Gegner? Großartig. Ich hab es schon weitererzählt. Bei mir sind es zwanzig.', goal: { what: 'wins', n: 3 } },
      { title: 'Es klopft', ask: 'Die alte Station. WHITEOUT. Irgendwas klopft da immer noch. Spiel dort zweimal und sag denen, dass besetzt ist.', done: 'Und? Haben sie geklopft? Höflich, was? Man kann über die sagen, was man will. Aber die klopfen.', goal: { what: 'matches', n: 2, map: ['ze_whiteout', 'ZE WHITEOUT'] } },
      { title: 'Letzte Bestellung', ask: 'Fünfzig Vorlagen. Weißt du, warum? Weil man allein nicht durch den Winter kommt. Ich hab es probiert.', done: 'Hundertdreiundachtzig Tage war ich allein da oben. Am letzten hat es wieder geklopft und ich hab aufgemacht. Es war Kutter. Er hat ‚Moin‘ gesagt. Das schönste Wort, das ich je gehört hab. Du bist jetzt Stammgast. Für immer.', goal: { what: 'assists', n: 50 } },
    ],
  },
  {
    id: 'rune',
    name: 'RUNE',
    civil: 'Signe Falk',
    side: 3,
    look: 3,
    job: 'Atelier und Bemalung',
    line: 'Malt jedem ins Gesicht, was er lieber verschweigt.',
    bio: 'Jägerin, Schneiderin, Tätowiererin, in dieser Reihenfolge. Sieht einen drei Sekunden an und weiß die Kleidergröße. Und was man letzte Nacht geträumt hat. Beides stimmt.',
    quote: 'Schön war das nicht. Aber wahr.',
    hello: ['Bitte stillhalten. Größe zweiundfünfzig, und du schläfst schlecht.', 'Farbe ist kein Schmuck. Farbe ist eine Ansage.', 'Zieh das aus. Nein, wirklich. Das beleidigt mich.'],
    color: '#ff6b5e',
    from: 10,
    at: 'outfit',
    paint: 's_rune',
    title: 'Gezeichnet',
    chapters: [
      { title: 'Grundierung', ask: 'Ich bemale niemanden, den ich nicht kenne. Fünfzig Abschüsse. Dann seh ich, wer du bist, wenn es eng wird.', done: 'Ah. So einer bist du. Keine Sorge. Das ist eine gute Farbe.', goal: { what: 'kills', n: 50 } },
      { title: 'Ohne Lärm', ask: 'Eine Jägerin braucht kein Magazin. Fünf mit dem Messer. Nah genug, dass du ihren Atem hörst.', done: 'Deine Hände sind ruhig. Meine waren es beim ersten Mal nicht. Sag das keinem.', goal: { what: 'kills', n: 5, gun: 'knife' } },
      { title: 'Zweite Haut', ask: 'Fünfzehn Siege. So lange dauert es, bis Farbe hält. Vorher wäscht sie der Regen wieder ab.', done: 'Sie hält. Schau in den Spiegel. Nein, länger. So.', goal: { what: 'wins', n: 15 } },
      { title: 'Das eigene Zeichen', ask: 'Jetzt dein Zeichen. Aber ein Zeichen, das alle sehen, muss man sich vor allen holen. Fünfundzwanzig Abschüsse in einem Match.', done: 'Das in meinem Gesicht? Hat meine Tochter gemalt. Mit Kohle, am Stillen Tag, damit sie im Dunkeln etwas zu tun hatte. Ich male es jeden Morgen nach. Sie sagt, es sieht jedes Mal anders aus. Hier. Jetzt hast du auch eins.', goal: { what: 'kills', n: 25, once: true } },
    ],
  },
];
export const PERSON: Record<string, Person> = Object.fromEntries(CAST.map((p) => [p.id, p]));
/** Wer steckt in dieser Figur? */
export const personOf = (side: LookSide, look: number): Person => CAST.find((p) => p.side === side && p.look === look) ?? CAST[0];
