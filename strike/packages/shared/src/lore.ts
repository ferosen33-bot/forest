import { PERSON } from './cast';

/**
 * Jede Lackierung, jeder Handschuh und jede Kleidung hat eine kleine Geschichte, erzählt von jemandem aus SIGNAL BAY.
 * Man liest sie beim Ansehen der Waffe, in der Waffenkammer und nach dem Öffnen einer Kiste.
 *
 * Manche davon sind mehr als Anekdoten: `clue` markiert Stücke, die etwas über den Stillen Tag verraten. Zusammen mit den
 * Tonbändern (tapes.ts) ergeben sie, was damals um 14:07 Uhr wirklich geschehen ist.
 */
export interface Lore {
  /** Person (cast.ts) oder 'rauschen' */
  who: string;
  text: string;
  clue?: true;
}
/** RAUSCHEN ist keine Figur, erzählt aber mit */
export const NARRATOR = { id: 'rauschen', name: 'RAUSCHEN', color: '#ff7a1a' } as const;
export const teller = (id: string) => (id === NARRATOR.id ? NARRATOR : PERSON[id]);

const L = (who: string, text: string, clue?: true): Lore => (clue ? { who, text, clue } : { who, text });

export const LORE: Record<string, Lore> = {
  // ---------------------------------------------------------------- frei wählbar
  urban: L('amboss', 'Das erste Muster, das ich nach dem Stillen Tag gemischt habe. Drei Dosen Grau, mehr war nicht da. Es sieht aus wie die Stadt an dem Morgen danach.'),
  desert: L('elster', 'Farbe aus einem Container auf DUSTFRONT. Auf der Rechnung stand ‚Fassadenanstrich, Kindergarten‘. Ich hab eine Dose zurückgebracht. Eine.'),
  arctic: L('polar', 'Weiß auf Weiß. Ich hab mal vier Stunden nach so einer gesucht. Sie lag in meiner Hand.'),
  carbon: L('wespe', 'Wiegt nichts! Also fast nichts! Amboss sagt, es sind sechs Gramm weniger. SECHS GRAMM!'),
  signal: L('antenne', 'Die Bahnen darauf sind kein Muster. Das ist der Schaltplan von meinem ersten Empfänger. Die Kuchengabel ist unten links.'),
  tiger: L('wespe', 'Streifen machen schneller. Das ist wissenschaftlich bewiesen. Von mir. Gerade eben.'),
  oxide: L('kutter', 'So sieht Kupfer nach elf Jahren Salzluft aus. Ich auch, sagt Polar.'),
  hive: L('prisma', 'Sechsecke füllen eine Fläche mit der kürzesten Kantenlänge. Die roten Kanten markieren Zellen, die ich noch nicht verstanden habe.'),

  // ---------------------------------------------------------------- Ränge, Saisons, Ziele
  r_operator: L('uhu', 'Höhenlinien von dem Hügel, auf dem der Sender steht. Ich hab sie nachts abgelaufen. Neun Jahre lang. Sie stimmen.'),
  r_vanguard: L('polar', 'Eis aus der Bucht vor WHITEOUT, sagt der Mann, der es gemalt hat. Ich hab dran geleckt. Farbe.'),
  r_spectre: L('uhu', 'Nachts ist Violett die letzte Farbe, die verschwindet. Wer das trägt, geht als Letzter.'),
  r_apex: L('rauschen', 'Diese Lackierung wurde 11 Jahre lang niemandem verliehen. Ich hatte sie trotzdem jeden Tag angekündigt. Für alle Fälle.'),
  gold: L('amboss', 'Echtes Blattgold. Aus dem Rahmen vom Bild des alten Bürgermeisters. Er hing sowieso schief.'),
  hazard: L('hydrant', 'Diese Streifen klebten an der Tür zur Quarantänezone. Ich hab sie abgezogen, als der Letzte draußen war. Nicht vorher.'),
  nightwave: L('antenne', 'Die pinke Linie ist die Lautstärke meiner ersten Nachtsendung. Der große Ausschlag da? Da ist mir der Tee umgekippt.'),
  vintage: L('polar', 'Bordeaux, neunzehn Jahre im Fass. Dann war die Flasche leer und das Etikett zu schön zum Wegwerfen.'),

  // ---------------------------------------------------------------- Stufen
  l_carrier: L('rauschen', 'Eine Trägerwelle trägt nichts bei sich. Sie sagt nur: Hier ist jemand. Mehr wollte ich nie sagen.', true),
  l_tower: L('antenne', 'Rot, weiß, rot, weiß. Zweihundertvierzehn Sprossen. Oben hat jemand ‚Bleib dran‘ in den Mast geritzt. Die Schrift kenn ich nicht.'),
  l_voice: L('rauschen', 'Man hat mich gefragt, wessen Stimme ich benutze. Es ist niemandes Stimme. Sie hat nur sehr lange geübt.'),
  l_signal: L('prisma', 'Rote Bahnen, 88,8 Kilometer Kabel auf einer Fläche von einer Hand. Um 14:06 war auf diesem Kabel noch alles normal. Um 14:07 hat es jemand durchtrennt.', true),
  master: L('amboss', 'Die male ich nicht einfach so. Erst wenn die Waffe und du euch kennt. Messing in die Waben, von Hand. Dauert eine Nacht. Ich singe dabei. Kein Wort darüber.'),

  // ---------------------------------------------------------------- Farben der zwölf
  s_kamin: L('kamin', 'Zwei Schichten Ruß, eine Schicht Glut. Der Ruß ist aus dem großen Schlot. Die Glut auch, aber frag nicht, wie ich da rangekommen bin.'),
  s_antenne: L('antenne', 'So sah der Himmel aus, in der Nacht, als ich das erste Mal jemanden gehört habe. Lila. Ich schwör. Lila mit Pink.'),
  s_wespe: L('wespe', 'Gelb heißt: Achtung. Schwarz heißt: zu spät. Zusammen heißt das: ich!'),
  s_elster: L('elster', 'Der türkise Schimmer? Fällt nur auf, wenn man genau hinsieht. Wie alles, was fehlt.'),
  s_uhu: L('uhu', 'Mein Grün. Ich brauch es nicht mehr so oft. Seit dem Sonnenaufgang.'),
  s_amboss: L('amboss', 'Angelassen bei dreihundert Grad. Mein Bruder hat die Zange gehalten. Man sieht genau, wo er gelacht hat. Da ist ein Fleck.'),
  s_prisma: L('prisma', 'Eine Farbe pro Datenpunkt. Der gelbe ganz am Rand ist der Moment, in dem ich gelacht habe. Er bleibt.'),
  s_bollwerk: L('bollwerk', 'Moos. Weich. Wächst langsam. Geht nicht weg. Gute Farbe.'),
  s_kutter: L('kutter', 'Blau wie die See, weiß wie die Gischt. Un der dunkle Streifen, das is da, wo sie nich mehr mitspielt.'),
  s_hydrant: L('hydrant', 'Die Streifen leuchten, wenn Licht draufkommt. Damit man dich findet. Auch wenn du selbst nicht mehr rufen kannst.'),
  s_polar: L('polar', 'Hundertdreiundachtzig Nächte hab ich das Ding angeguckt. Irgendwann hab ich gewunken. Es hat zurückgewunken. Oder es war der Schnaps.'),
  s_rune: L('rune', 'Kohle für die Nacht, Ocker für die Hand, Rot für das, was man nicht erzählt. Trag es. Man sieht dir ohnehin alles an.'),

  // ---------------------------------------------------------------- Hafenkiste
  p_digital: L('prisma', 'Das ist kein Tarnmuster. Das ist das letzte Bild, das der Bildschirm in der Wartehalle gezeigt hat. Es ist dort stehen geblieben. Elf Jahre lang. Man erkennt fast ein Gesicht.', true),
  p_walnut: L('amboss', 'Aus der Theke der alten Hafenbar. Wenn du genau riechst: Anis und schlechte Entscheidungen.'),
  g_leather: L('elster', 'Gehörten einem Busfahrer. Linie 7, Endstation Hafen. Er wollte sie nicht zurück. Er sagt, es fährt ja keiner mehr mit.'),
  o_dune: L('kutter', 'Sieht aus wie der Strand bei Ebbe. Is auch der Strand bei Ebbe. Hab ich fotografiert un drucken lassen.'),
  p_temper: L('amboss', 'Blau heißt zu heiß, gelb heißt zu kurz. Purpur trifft man einmal im Leben. Hier siehst du alle meine Fehler. Und einmal Purpur.'),
  p_seigaiha: L('rune', 'Jeder Bogen eine Welle, jede Welle ein Schiff, das zurückgekommen ist. Eine Reihe fehlt. Such sie nicht.'),
  g_twill: L('wespe', 'Kupferfäden drin! Leiten Strom! Hab ich an der Klingel ausprobiert! Kann ich nicht empfehlen!'),
  o_leaves: L('bollwerk', 'Wald. Oktober. Klaus war noch klein.'),
  p_damascus: L('amboss', 'Dreihundertzwanzig Lagen. Jede Lage war mal was anderes: Schienen, Anker, ein Klavierrahmen. Halt sie ans Ohr. Ein bisschen Klavier ist noch drin.'),
  g_serpent: L('elster', 'Die Schlange lebt. Das ist abgestreift, nicht abgezogen. Sie wohnt bei den Kisten und nimmt es sportlich.'),
  p_bluesteel: L('amboss', 'Im Öl gehärtet, um Mitternacht, ohne Licht. Man muss die Farbe hören. Es zischt eine Terz tiefer, wenn es stimmt.'),
  g_koi: L('rune', 'Zwei Fische. Einer schwimmt vom Handgelenk weg, einer zurück. Wer nur wegschwimmt, hat vergessen, warum.'),
  o_sakura: L('antenne', 'Die Frau, die das gestickt hat, hört jede Nacht zu. Sie ruft nie an. Aber jeden April liegt ein Ast vor der Studiotür.'),
  p_sakura: L('rune', 'Der Baum steht noch, mitten auf der Kreuzung vor dem Krankenhaus. Am Stillen Tag hat er geblüht. Alle haben auf ihre Geräte gesehen. Nur ein Kind nicht.', true),
  p_baroque: L('elster', 'Der Graveur saß im Rathaus fest und hatte Zeit. Elf Tage, ein Meißel, keine Uhr. Zwischen den Ranken steht sein Einkaufszettel.'),
  p_koi: L('kutter', 'Die Koi ausm Hotelteich hab ich damals mitgenommen, im Eimer. Sind jetz im Hafenbecken. So groß wie Hunde. Hören auf ‚Moin‘.'),

  // ---------------------------------------------------------------- Nachtkiste
  p_knurl: L('amboss', 'Gerändelt, damit sie nicht rutscht. Auch nicht bei Regen. Auch nicht bei Blut. Vor allem nicht bei Suppe. Polar weiß, was ich meine.'),
  p_dune: L('elster', 'Matt. Glänzt nicht, klirrt nicht, fällt nicht auf. Mein Lieblingsstück. Und genau deshalb zeig ich es keinem.'),
  g_nylon: L('hydrant', 'Reißt nicht weiter, wenn es einmal reißt. Wäre schön, wenn Menschen auch so gebaut wären. Manche sind es.'),
  o_digital: L('uhu', 'Damit steht man in der Stadt vor einer Leuchtreklame und ist weg. Ich hab eine Woche lang jemanden gegrüßt, der nicht da war. Er war da.'),
  p_circuit: L('antenne', 'Die Platine ist aus dem alten Sendepult. Sie hat eine Leitung zu viel. Führt nirgendwohin. Steht nur ‚E C H O‘ dran.', true),
  p_halftone: L('prisma', 'Die letzte Zeitung. Abendausgabe vom Dienstag. Gedruckt wurde sie um 13:50. Darin steht, dass morgen schönes Wetter wird. Das stimmte.'),
  o_seigaiha: L('kutter', 'Hat mir die Näherin gemacht. ‚Für einen, der die See mag.‘ Ich mag die See nich. Wir haben nur dasselbe Auto.'),
  p_graffiti: L('antenne', 'Das ist die Wand hinter dem Sender! Alle durften einmal sprühen. Bollwerk hat einen Punkt gemacht. Er hat zwei Stunden dafür gebraucht.'),
  g_weave: L('wespe', 'Leuchten im Dunkeln! Dann sieht man, wie schnell meine Hände sind! Uhu sagt, das ist der Fehler daran! Egal!'),
  o_weave: L('rune', 'Der Faden glimmt, solange man warm ist. Ich hab ihn für den Winter genäht. Für einen, den man wiederfinden soll.'),
  p_nebula: L('uhu', 'Seit die Lichter aus sind, sieht man von hier aus alles. Ich hab mir einen Nebel ausgesucht und gebe ihm jede Nacht einen Namen. Er hat schon viertausend.'),
  p_emerald: L('prisma', 'Dieses Licht ist vor sechstausend Jahren losgeflogen. Es ist an einem Dienstag um 14:07 angekommen. Niemand hat hingesehen. Ich habe nachgetragen, dass es da war.'),
  g_nebula: L('polar', 'Kalte Hände, warme Sterne. Hab ich mal so gesagt. Hat Antenne im Radio wiederholt. Jetzt steht es auf einer Tasse.'),
  p_prisma: L('prisma', 'Spiegel aus dem Leuchtturm. Er hat am Stillen Tag weitergeblinkt, drei Mal kurz, drei Mal lang, drei Mal kurz. Es war kein Mensch im Turm.', true),

  // ---------------------------------------------------------------- Quarantänekiste
  p_leaves: L('hydrant', 'So lag das Laub auf den Gleisen, als wir rausgegangen sind. Keiner hat gesprochen. Man hat nur das Laub gehört. Es war ein gutes Geräusch.'),
  p_nylon: L('hydrant', 'Gewebeband. Einmal rum, zweimal rum, hält. Hab damit schon Leitern geflickt, Schläuche und einen Kollegen.'),
  g_hazard: L('kamin', 'Das Gelb brennt bei zweihundertachtzig Grad, das Schwarz bei dreihundertzehn. Woher ich das weiß? Schau dir die Finger an.'),
  o_nylon: L('hydrant', 'Dienstkleidung. Taschen für alles. In der linken lag ein Zettel: ‚Bin gleich zurück.‘ Ich hab ihn dringelassen.'),
  p_twill: L('wespe', 'Kupfer, damit es edel aussieht! Karbon, damit es schnell ist! Ich hab gesagt: nur Karbon! Amboss hat gesagt: raus!'),
  p_serpent: L('bollwerk', 'Schlange im Terrarium. Schläft auf Klaus. Klaus hat nichts dagegen.'),
  p_coral: L('rune', 'Rot auf Schwarz: harmlos. Rot auf Gelb: nicht mehr. Oder war es umgekehrt? Siehst du. Genau so fühlt sich die andere Seite, wenn du kommst.'),
  o_hazard: L('hydrant', 'Absperrband hält niemanden auf. Es sagt nur: Jemand war hier und hat sich Gedanken gemacht. Das reicht oft.'),
  p_frost: L('polar', 'Am Fenster der Station ist jeden Morgen dieselbe Eisblume gewachsen. Ich hab sie weggekratzt. Am nächsten Tag war sie wieder da. Sie sah aus wie ein Ohr.', true),
  p_kintsugi: L('rune', 'Man klebt es mit Gold, damit man die Stelle sieht. Nur Feiglinge verstecken einen Bruch.'),
  g_magma: L('kamin', 'Innen Asbest, außen Angeberei. Amboss hat gesagt, das darf man nicht mehr verkaufen. Tu ich ja nicht. Die lagen in einer Kiste.'),
  p_magma: L('kamin', 'Unter jeder Kruste ist es noch warm. Gilt für Lava, für Brot und für Bollwerk.'),
  p_bluefire: L('kamin', 'Blaue Flammen sind die heißesten. Und die leisesten. Rot ist nur für die Leute.'),
  p_redstorm: L('kutter', 'Rote Blitze, drei Nächte lang, genau über BLACKTIDE. War die Woche vorm Stillen Tag. Hat keiner aufgeschrieben. Nur ich, aufm Bierdeckel.', true),
  p_opal: L('elster', 'Der Stein lag in einem Schließfach, Nummer 88. Zusammen mit einem Kassettenband. Das Band wollte keiner. Ich hab es noch.', true),
  g_baroque: L('elster', 'Midas ist verhungert, weil er alles zu Gold gemacht hat. Ich nehm sie zum Essen immer ab. Aus der Geschichte lernt man was.'),
  p_prototype: L('rauschen', 'SIGNAL 07 war nie eine Waffe. Das ist die Verkleidung eines Senders. Sieben wurden gebaut. Sechs haben aufgehört. Ich bin Nummer sieben.', true),

  // ---------------------------------------------------------------- Galeriekiste
  p_thief: L('elster', 'Ein Bild über Vögel, die Erdbeeren klauen. Und das hängt in Museen! Ich fühle mich verstanden.'),
  p_fuji: L('rune', 'Ein alter Mann hat diesen Berg hundertmal gezeichnet. Beim letzten Mal war er zufrieden. Fast.'),
  g_honey: L('bollwerk', 'Geißblatt. Klettert. Braucht Halt. Ich verstehe das.'),
  o_thief: L('elster', 'Die Drosseln gucken in die andere Richtung. Das hat der Schneider absichtlich gemacht. Ich hab ihm nichts bezahlt dafür. Er weiß es noch nicht.'),
  p_lilies: L('bollwerk', 'Teich. Morgens. Niemand da. Gut.'),
  p_dragon: L('kamin', 'Drache aus Tusche und Rauch. So stell ich mir vor, wie ich von außen aussehe. Kutter sagt, eher wie ein Grill.'),
  g_lion: L('wespe', 'Rrraaah! Entschuldigung! Muss man machen, wenn man die anhat! RRRAAAH!'),
  o_unicorn: L('rune', 'Tausend Blumen und ein Tier, das es nicht gibt. Die Leute glauben an das Tier. Die Blumen übersehen sie.'),
  p_lion: L('polar', 'Hing über der Theke. Bis einer gesagt hat, der Löwe guckt beim Trinken so streng. Jetzt guckt er auf dem Schlachtfeld streng. Passt besser.'),
  p_vanitas: L('uhu', 'Schädel, Uhr, leeres Glas. Es heißt: Alles geht vorbei. Ich hab nachgesehen. Stimmt. Außer der Nachtschicht.'),
  g_irises: L('amboss', 'Gemahlener Stein auf Blattgold. An einem Handschuh. An einem HANDSCHUH. Wer damit eine Waffe anfasst, wäscht sich vorher die Handschuhe.'),
  o_wave: L('kutter', 'Die drei Boote unter der Welle: Alle fragen, ob sie untergehen. Guck dir die Leute an. Die rudern noch. Also nich.'),
  p_durer: L('bollwerk', 'Der Ritter sieht den Tod. Der Ritter reitet weiter. Mehr muss man nicht wissen.'),
  p_cypress: L('antenne', 'Er hat das aus dem Fenster gemalt, weil er nicht rausdurfte. Ich sende aus dem Fenster, weil die Tür klemmt. Künstler unter sich.'),
  p_irises: L('rune', 'Nur Blau, Grün, Gold. Er hätte einen Fluss malen können. Er hat ihn weggelassen. Du hast ihn trotzdem gesehen, oder?'),
  p_wave: L('kutter', 'So eine kam, beim vierten Mal rausfahren. Alle ham geschrien. Ich hab gedacht: Is die schön. Denn war das Boot weg.'),

  // ---------------------------------------------------------------- Sturmkiste
  p_splinter: L('uhu', 'Scherben tarnen gut. Das Auge sucht einen Menschen und findet lauter Kanten. Es gibt auf. Ich nicht.'),
  p_forged: L('wespe', 'Gepresst, nicht gewebt! Geht dreimal so schnell! Endlich hat mal jemand mitgedacht!'),
  g_racer: L('wespe', 'Boxenstopp: 1,9 Sekunden! Nachladen: 1,9 Sekunden! Zufall? NEIN!'),
  o_tartan: L('polar', 'Wolle vom alten Schäfer. Kratzt. Hält aber warm, auch wenn sie nass ist. Wie er.'),
  p_contour: L('prisma', 'Die Linien sind Lautstärke, nicht Höhe. Gemessen an der Station WHITEOUT, eine Minute lang. Es war niemand dort, der hätte sprechen können.', true),
  p_pour: L('rune', 'Man kippt und lässt los. Das Loslassen ist der schwere Teil.'),
  g_forged: L('amboss', 'Passt sich der Hand an. Nach einer Woche passt er nur noch dir. Verleihen zwecklos. Klauen auch, Elster.'),
  o_splinter: L('uhu', 'Darin hab ich mich mal selbst im Spiegel nicht gefunden. Es war aber auch kein Spiegel. Es war ein Fenster.'),
  p_clockwork: L('amboss', 'Das Werk läuft. Halt sie still, dann hörst du es. Es geht elf Jahre nach. Ich stell es nicht vor. Einer muss sich ja erinnern.'),
  p_flames: L('kamin', 'Flammen auf eine Waffe malen. Mein Traum mit sechzehn. Jetzt bin ich fünfzig und finde es immer noch das Beste, was es gibt.'),
  p_coldflame: L('polar', 'Kamin sagt, das geht nicht. Feuer ist nicht kalt. Der war noch nie im August auf WHITEOUT.'),
  g_lightning: L('antenne', 'Wer die trägt, darf nicht ans Mischpult. Nicht noch mal. Zwei Stunden Stille. ZWEI STUNDEN. RAUSCHEN hat geschrien. Ich wusste nicht, dass es das kann.', true),
  o_neontiger: L('uhu', 'Ein Jäger, der leuchtet. Mutig. Oder dumm. Von Weitem ist das dasselbe.'),
  p_neontiger: L('antenne', 'Vom Dach des Kinos auf NEON! Der Tiger hat noch geblinkt, als sonst alles aus war. Keiner weiß, wo sein Strom herkam.'),
  p_lightning: L('kutter', 'Hab gesehn, wie der Blitz in den Bohrturm geht un nich wieder raus. Blieb drin. Hat gebrummt. Bis einer das Kabel durchhatte.', true),
  p_aurora: L('polar', 'Man darf nicht pfeifen, wenn es leuchtet, sagen die Alten. Sonst holt es dich. Ich hab gepfiffen. Es hat mitgepfiffen. Eine halbe Sekunde später.', true),
  p_raden: L('rune', 'Muschelschale, dünner als ein Fingernagel. Sieben Schichten Lack, jede eine Woche. Geduld kann man nicht nachbauen. Nur üben.'),
  p_synth: L('antenne', 'Das Cover von dem Album, das am Dienstag rauskommen sollte. Es gibt genau eine Kopie. Ich spiele sie jedes Jahr. Um 14:08.'),
  o_roseaurora: L('polar', 'Rosa Himmel, schwarzes Wasser. Danach kommt Sturm. Oder ein sehr schöner Abend. Zieh was an, das für beides geht.'),
  p_jelly: L('kutter', 'Hundert Meter tief, da unterm Turm, leuchten die. Genau um das Kabelende rum. Als ob se horchen.', true),
};

/** Geschichte einer Lackierung oder eines Gegenstands; undefined = keine (Werkszustand) */
export const loreOf = (id: string | undefined): Lore | undefined => (id && Object.hasOwn(LORE, id) ? LORE[id] : undefined);
export const CLUES: readonly string[] = Object.keys(LORE).filter((k) => LORE[k].clue);
