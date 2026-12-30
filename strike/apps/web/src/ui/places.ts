import { MAPS } from '@strike/shared';
import type { RauschenCue } from '../game/audio/rauschen';
import { assetUrl } from '../game/render/assets';

/** Bild eines Ortes (assets/art, aufgenommen im Spiel) */
export const artOf = (id: string) => assetUrl(`art/${id}.webp`);

/** Orte der Welt: was auf Ladebildschirm und Karten zur Auswahl über sie steht. Schlüssel: Karten-ID, dazu „curfew“ (SPERRSTUNDE) */
export interface Place {
  name: string;
  sub: string;
  /** ein Satz zur Geschichte des Ortes */
  lore: string;
  tint: string;
  cue: RauschenCue;
}
const P: Record<string, Omit<Place, 'name' | 'sub'>> = {
  hub: { lore: 'Eine Insel, ein Sender, zwölf Leute mit zu viel Zeit und zu vielen Waffen.', tint: '#ffb36b', cue: 'hub' },
  dustfront: { lore: 'Am Stillen Tag war hier Markttag. Die Stände stehen noch. Die Preise auch.', tint: '#ffb45e', cue: 'dustfront' },
  ironworks: { lore: 'Das letzte Schiff kam vor elf Jahren an. Auf dem Kran wartet man noch auf den Papierkram.', tint: '#ff8a4a', cue: 'ironworks' },
  neon: { lore: 'Die ersten, die wieder Strom hatten, haben ihn sofort für Reklame ausgegeben.', tint: '#ff4fa3', cue: 'neon' },
  frostline: { lore: 'Hier wurde das Signal zum ersten Mal vermessen. Der Bericht ist eingefroren. Wörtlich.', tint: '#8fd8ff', cue: 'frostline' },
  terrarium: { lore: 'Gebaut, um einen Wald zu retten. Der Wald hat das anders verstanden und das Gebäude übernommen.', tint: '#7fe07a', cue: 'terrarium' },
  ze_outbreak: { lore: 'Die Stadt wurde in einer Nacht geräumt. Nicht alle haben die Durchsage gehört.', tint: '#9bdc4a', cue: 'ze_outbreak' },
  ze_lasttrain: { lore: 'Der Fahrplan hängt noch. Ein Zug steht drauf, und der wartet nicht.', tint: '#ffca57', cue: 'ze_lasttrain' },
  ze_whiteout: { lore: 'POLAR hat hier allein überwintert. Frag ihn nicht nach dem Klopfen.', tint: '#bfe6ff', cue: 'ze_whiteout' },
  blacktide: { lore: 'KUTTER setzt euch ab und holt euch wieder. Dazwischen gehört die Insel dem Meer.', tint: '#3fd0c0', cue: 'blacktide' },
  training: { lore: 'Früher ein Parkplatz. Heute darf man hier alles umfahren.', tint: '#c9d4e0', cue: 'training' },
};
export const PLACES: Record<string, Place> = {
  ...Object.fromEntries(MAPS.filter((m) => P[m.id]).map((m) => [m.id, { name: m.name.replace(/^ZE /, ''), sub: m.subtitle, ...P[m.id] }])),
  hub: { name: 'SIGNAL BAY', sub: 'Die Insel', ...P.hub },
  curfew: { name: 'SPERRSTUNDE', sub: 'Neon District, kurz nach Mitternacht', lore: 'Neunzig Sekunden Strom, dann gehört die Stadt den anderen. Der letzte Zug hat drei Plätze.', tint: '#b45cff', cue: 'curfew' },
};
export const placeOf = (map: string, mode?: string): Place => PLACES[mode === 'curfew' ? 'curfew' : map] ?? PLACES.training;

/** Hinweise beim Laden: kurz, wahr und nützlich */
export const TIPS: readonly string[] = [
  'Kurze Feuerstöße treffen weiter. Wer durchzieht, zielt an die Decke.',
  'Stehenbleiben macht den Schuss genau. Am schnellsten steht man, wenn man kurz gegenlenkt.',
  'Mit dem Messer in der Hand läufst du schneller. Nur bitte nicht in ein Gewehr hinein.',
  'Eine Sprenggranate bläst ein Loch in den Rauch.',
  'Schüsse schneiden für einen Moment einen Tunnel durch den Rauch.',
  'Die Granatenübung zeigt dir die Flugbahn vor dem Wurf. Eigene Würfe kannst du speichern.',
  'Geh zu den Leuten auf der Insel. Jeder hat Aufträge, und jeder zahlt anders.',
  'Jede Waffe hat eigene Stufen. Mit 700 Abschüssen bekommt sie ihren Meisterschliff.',
  'Rechtzeitig sparen ist kein Feigling-Plan. Es ist ein Plan.',
  'In der SPERRSTUNDE verrät dich Licht. Und Lärm. Und Gier.',
  'In der LETZTEN SCHICHT gewinnt, wer nachlädt, bevor er muss.',
  'Glas geht kaputt. Das hört man, und das sieht man.',
  'Auf dem Funkmenü liegen kurze Ansagen. Bots hören darauf.',
  'Leise gehen kostet Zeit. Laut laufen kostet manchmal mehr.',
];

/** Spielarten in der Auswahl „Spielen“: Bild, ein Satz und wer sie empfiehlt. `art` = immer dieses Bild, `tile` = Bild der Kachel, solange eine andere Spielart gewählt ist */
export type PlayId = 'bomb' | 'curfew' | 'shift' | 'zombie' | 'deathmatch' | 'armsrace' | 'drill';
export const PLAYS: { id: PlayId; name: string; line: string; text: string; who: string; quote: string; tint: string; art?: string; tile?: string }[] = [
  { id: 'bomb', name: '5v5 Bombe', line: 'Der Klassiker: zwei Teams, eine Bombe', text: 'RAVEN will die Bombe legen, AEGIS will das verhindern. Wer zuerst 13 Runden hat, gewinnt. Zwischen den Runden kaufst du ein, und jede Runde zählt.', who: 'bollwerk', quote: 'Dreizehn Runden, eine Bombe, keine Ausreden. Ich nehme die Tür.', tint: '#ff8a4a', tile: 'dustfront' },
  { id: 'curfew', name: 'Sperrstunde', line: 'Einbruch, Stromausfall, letzter Zug', text: 'Vier Trupps zu dritt brechen nachts in Neon ein. Bohrt Kisten und Tresore auf, dann fällt der Strom aus: Infizierte jagen alles, was Lärm macht oder leuchtet. Wer stirbt, jagt als Infizierter weiter. Es gewinnt der Trupp mit der meisten Beute im Zug.', who: 'elster', quote: 'Rein, einpacken, raus. Und wenn einer fragt: Du kennst mich nicht.', tint: '#b45cff', art: 'curfew' },
  { id: 'shift', name: 'Letzte Schicht', line: 'Zu viert gegen zehn Wellen im Sturm', text: 'Zu viert auf der Bohrinsel BLACKTIDE. Zehn Wellen klettern über die Reling, das Meer steigt. Nach jeder Welle wählst du eine von drei Verbesserungen. Nach Welle 5 und 10 kommt ein Boss, danach holt euch der Hubschrauber.', who: 'kutter', quote: 'Ich setz euch ab. Ob ich euch wieder abhole, liegt an euch. Und am Wetter.', tint: '#3fd0c0', art: 'blacktide' },
  { id: 'zombie', name: 'Zombie Escape', line: 'Laufen, halten, laufen', text: 'Zusammen zum Rettungspunkt: Haltet die Horde auf, bis sich die Tore öffnen, und lauft weiter. Wer gebissen wird, wechselt die Seite.', who: 'hydrant', quote: 'Tore gehen auf, Tore gehen zu. Sei auf der richtigen Seite.', tint: '#9bdc4a' },
  { id: 'deathmatch', name: 'Deathmatch', line: 'Sofort wieder dabei', text: 'Team gegen Team mit sofortigem Wiedereinstieg und freier Waffenwahl. Gut zum Warmwerden, schlecht für den Puls.', who: 'wespe', quote: 'Keine Runden! Keine Pause! Tot? Egal. Weiter, weiter, weiter!', tint: '#ffd23e', tile: 'ironworks' },
  { id: 'armsrace', name: 'Wettrüsten', line: 'Jeder Abschuss bringt die nächste Waffe', text: 'Jeder Abschuss gibt dir die nächste Waffe. Wer am Ende mit dem Messer trifft, gewinnt. Ein Messertreffer wirft den Gegner eine Stufe zurück.', who: 'amboss', quote: 'Jede einmal in die Hand. Und jede kommt sauber zurück, verstanden?', tint: '#ff5a48', tile: 'frostline' },
  { id: 'drill', name: 'Übungsplatz', line: 'Allein, ohne Druck', text: 'Geraden, Kurven, Sprünge, bewegte Ziele und Distanzmarken auf den PROVING GROUNDS. Oder Granaten ohne Ende auf den echten Karten.', who: 'kamin', quote: 'Hier darfst du danebenwerfen. Hier ist der einzige Ort.', tint: '#c9d4e0', art: 'training' },
];
