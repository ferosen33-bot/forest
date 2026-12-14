// Kleine Gespräche mit Leuten in Gebäuden: je nach Ort, Rolle (Personal/Gast) und Tageszeit.
// Reine Textauswahl, damit Leute mehr sagen als nur ihre Begrüßung.

const ANY_STAFF = [
  'Viel los heute. Aber ich beschwer mich nicht.',
  'Noch drei Stunden, dann hab ich Feierabend.',
  'Wenn du was brauchst, sag einfach Bescheid.',
  'Der Chef ist heute zum Glück nicht da.',
  'Hast du die Sirenen vorhin auch gehört?',
];

const ANY_GUEST = [
  'Schönes Wetter draußen, oder?',
  'Ich komm fast jeden Tag hierher.',
  'Hast du gehört? In Palmvale wird eine neue Straße gebaut.',
  'Ich warte eigentlich auf jemanden …',
  'Die Preise in Solara Bay werden auch immer verrückter.',
  'Kennst du den Strand bei der Marina? Da ist es abends am schönsten.',
  'Mein Cousin fährt Taxi. Sagt, nachts ist es am lustigsten.',
  'Pass auf dich auf, in der Gegend gibt es Gangs.',
  'Ich hab gestern ein Straßenrennen am Boulevard gesehen. Wahnsinn.',
  'Sierra Rosa ist so ruhig. Manchmal zu ruhig.',
];

const BY_TYPE: Record<string, { staff?: string[]; guest?: string[] }> = {
  cafe: { staff: ['Der Flat White ist heute besonders gut.', 'Frischer Kuchen kommt gleich aus dem Ofen.'], guest: ['Ohne Kaffee geht bei mir gar nichts.', 'Hier ist das WLAN am besten.'] },
  diner: { staff: ['Der Burger des Tages ist mit Jalapeños.', 'Nachschlag Kaffee geht aufs Haus.'], guest: ['Die Pommes hier sind die besten der Stadt.', 'Ich ess hier seit zwanzig Jahren.'] },
  bar: { staff: ['Heute Abend spielt eine Band.', 'Kein Ärger hier drin, verstanden?'], guest: ['Noch eine Runde, dann geh ich. Versprochen.', 'Ich hab beim Darts gerade zwanzig Dollar verloren.'] },
  market: { staff: ['Die Avocados sind im Angebot.', 'Der Kühlschrank hinten brummt schon wieder.'], guest: ['Wo haben die hier bloß das Brot versteckt?', 'Ich hab meine Einkaufsliste vergessen.'] },
  liquor: { staff: ['Ausweis bitte, falls du was Hartes willst.'], guest: ['Nur was für heute Abend.'] },
  pawn: { staff: ['Alles hier ist ehrlich erworben. Fast alles.'], guest: ['Ich verkauf die Uhr von meinem Onkel. Er weiß es noch nicht.'] },
  barber: { staff: ['Seitlich kurz, oben lang? Das ist gerade in.', 'Bart trimmen dauert nur zehn Minuten.'], guest: ['Ich hab morgen ein Vorstellungsgespräch.', 'Der Letzte hat mir viel zu viel abgeschnitten.'] },
  boutique: { staff: ['Die neue Kollektion ist gerade reingekommen.', 'Die Umkleiden sind hinten links.'], guest: ['Steht mir das? Ehrlich?', 'Ich such was für eine Hochzeit.'] },
  bank: { staff: ['Für ein Konto brauchst du einen Termin.', 'Bitte hinter der Linie warten.'], guest: ['Die Schlange ist immer so lang.', 'Ich will nur Geld einzahlen. Seit vierzig Minuten.'] },
  office: { staff: ['Das Meeting hätte auch eine E-Mail sein können.', 'Der Drucker im dritten Stock geht schon wieder nicht.', 'Hast du einen Termin?'], guest: ['Ich hab ein Vorstellungsgespräch oben.'] },
  pharmacy: { staff: ['Gegen Sonnenbrand hilft das hier am besten.'], guest: ['Ich brauch was gegen Kopfweh.'] },
  laundry: { staff: ['Maschine vier ist kaputt, nimm eine andere.'], guest: ['Meine Socken verschwinden hier immer.', 'Noch zwanzig Minuten Schleudern.'] },
  florist: { staff: ['Die Orchideen kommen aus Sierra Rosa.'], guest: ['Ich hab den Hochzeitstag vergessen. Hilfe.'] },
  electronics: { staff: ['Die neue Boombox hat richtig Bass.'], guest: ['Mein Handy-Akku hält keine zwei Stunden mehr.'] },
  jeweler: { staff: ['Alles echt, mit Zertifikat.'], guest: ['Ich such einen Ring. Psst.'] },
  motel: { staff: ['Frühstück gibt es nicht. Aber der Automat geht.'], guest: ['Die Wand ist so dünn, ich hör den Nachbarn schnarchen.'] },
  home: { staff: ['Fühl dich wie zu Hause.', 'Willst du was trinken?', 'Die Kinder sind oben, pass auf die Bälle auf der Treppe auf.'], guest: ['Mama sagt, ich darf heute länger aufbleiben.'] },
  police: { staff: ['Anzeigen bitte am Schalter.', 'Ruhige Schicht bisher. Hoffentlich bleibt das so.'], guest: ['Mir wurde das Fahrrad geklaut.', 'Ich soll hier meine Aussage machen.'] },
  hospital: { staff: ['Bitte Platz nehmen, du wirst aufgerufen.', 'Wir sind heute unterbesetzt.'], guest: ['Ich warte schon zwei Stunden.', 'Nur eine Verstauchung, hoffe ich.'] },
  jobcenter: { staff: ['Hast du deine Unterlagen dabei?'], guest: ['Ich such was mit Autos.', 'Taxifahrer werden immer gesucht, sagen die.'] },
};

function timeLine(hour: number, staff: boolean): string {
  if (hour < 6) return staff ? 'Nachtschicht. Der Kaffee hält mich wach.' : 'Ich kann nicht schlafen.';
  if (hour < 11) return staff ? 'Guten Morgen! Gerade erst aufgemacht.' : 'Viel zu früh für mich.';
  if (hour < 14) return staff ? 'Mittagszeit, gleich wird es voll.' : 'Kurze Mittagspause.';
  if (hour < 18) return staff ? 'Der Nachmittag zieht sich.' : 'Nach der Arbeit noch schnell vorbeigeschaut.';
  if (hour < 22) return staff ? 'Abends ist hier am meisten los.' : 'Schöner Abend heute.';
  return staff ? 'Bald machen wir zu.' : 'Ich sollte langsam nach Hause.';
}

/** Gesprächszeile für einen Ort (`type`), Rolle und Uhrzeit; `seed` wählt aus */
export function chatLine(type: string, role: 'staff' | 'guest', hour: number, playerName: string, seed: number): string {
  const staff = role === 'staff';
  const own = BY_TYPE[type]?.[role] ?? [];
  const pool = [...own, ...own, ...(staff ? ANY_STAFF : ANY_GUEST), timeLine(hour, staff)];
  if (playerName) pool.push(staff ? `Du bist doch ${playerName}, oder? Hab schon von dir gehört.` : `Hey ${playerName}! Lange nicht gesehen.`);
  return pool[Math.abs(seed) % pool.length];
}
