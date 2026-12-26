/**
 * Wortfilter für Spielernamen, Servernamen und den Textchat. Er läuft nur auf dem Server; der Browser bekommt weder die
 * Liste noch den ungefilterten Text.
 *
 * Gesperrt sind Beleidigungen gegen Menschen, Hetze, Drohungen und Aufforderungen zur Selbstverletzung. Ausrufe wie
 * „Scheiße“ oder „fuck“ bleiben erlaubt. Kein Filter erkennt alles: Stummschalten, Meldungen und die Chatsperre durch
 * den Betreiber ergänzen ihn.
 *
 * Schreibweise der Listen: klein, ohne Umlaute (ä → a, ß → ss). Ein einzelner Buchstabe passt auf einen oder ab drei
 * gleiche („fiiick“), ein doppelter auf zwei und mehr. So bleiben „Fagott“, „Niger“ und „rapped“ erlaubt.
 */

/** Treffer an jeder Stelle eines Wortes */
const STEMS = `
  hurensohn hurensohne hurrensohn hurentochter hurenkind mistgeburt missgeburt arschloch arschlocher arschficker fotze votze
  wichser wixer wixxer wichsa schwuchtel schwanzlutscher schlitzauge untermensch untermenschen judensau drecksjude scheissjude
  saujude dreckjude judenschwein judenpack vergewaltig ziegenficker mutterficker kinderficker kinderfick kanake kanacke scheissneger
  drecksneger scheisskanake dreckskanake drecksau pissflitsche
  nigger nigga faggot motherfuck cocksuck asshole dickhead cuntface sonofabitch
  orospu amcik yarrak pidaras gaskammer vergasung hitlergruss heilhitler siegheil
`;
/** Treffer nur am Wortanfang */
const PREFIXES = `fick schlampe bitch bastard neger zigeuner kruppel mongoloid cunt whore slut retard siktir sikerim pizdu`;
/** Treffer nur als ganzes Wort */
const WORDS = `
  hure huren hurre nutte nutten huso hurnsohn hrnshn hrnsn gefickt mongo mongos spast spasti spastis spasten bimbo bimbos transe transen tunte
  tunten vergast vergasen votz fotz wichs wix kys fag fags kike kikes chink chinks spic spics tranny trannies rape raped rapist
  amk pidor pidar kahba
`;
/** Wortfolgen */
const PHRASES = `
  bring dich um|bringt euch um|hang dich auf|erhang dich|tote dich|geh sterben|bekomm krebs|krieg krebs|stirb an krebs|kill yourself|kill urself
  |kill ur self|neck yourself|hang yourself|fuck you|fuck u|fuck off|fuck your mother|suck my dick|heil hitler|sieg heil
  |lutsch meinen schwanz|lutsch mein schwanz|son of a bitch|ich fick|deine mutter ist eine
`;
/** Wörter, die trotz Treffer erlaubt sind (Anfang des Wortes) */
const SAFE = `trafick traffick grafick fickle fickett snigger niggard slutsky schlamper schlamperei negerkuss retarda retardie retarding vergassen vergasst`;
/** In Namen zusätzlich gesperrt: Verherrlichung, Sexuelles; im Chat dürfen diese Wörter vorkommen */
const NAME_STEMS = `hitler himmler goebbels gobbels auschwitz holocaust nsdap naziboy porno penis pimmel vagina muschi fuck kindermord amoklauf binladen`;
const NAME_WORDS = `nazi nazis neonazi mengele eichmann terrorist terroristen sex sexy arsch schwanz titten anal sperma hamas ss juden kz gestapo pussy cock shit scheisse kacke`;
/** Namen, die nach dem Betreiber klingen */
const STAFF = /^(admin|administrator|administration|moderator|moderation|mod|betreiber|support|supporter|kundendienst|offiziell|official|staff|team|teamleitung|system|server|entwickler|developer|owner|gamemaster|gm|projectstrike|strike|gast|geloscht)$/;

const list = (s: string) => s.split(/\s+/).filter(Boolean);
/** „nigger“ → n(?:nn+)?i(?:ii+)?g{2,}e(?:ee+)?r(?:rr+)? */
const loose = (w: string) =>
  [...w.matchAll(/(.)\1*/g)].map(([run, c]) => (c === ' ' ? ' ' : run.length > 1 ? `${c}{${run.length},}` : `${c}(?:${c}${c}+)?`)).join('');
const any = (words: string[]) => words.map(loose).join('|');

const SAFE_RE = new RegExp(`^(?:${any(list(SAFE))})`);
const WORD_RE = new RegExp(`${any(list(STEMS))}|^(?:${any(list(PREFIXES))})|^(?:${any(list(WORDS))})$`);
const PHRASE_RE = new RegExp(`(?<![a-z])(?:${any(PHRASES.split('|').map((p) => p.trim().replace(/\s+/g, ' ')))})(?![a-z])`, 'g');
const NAME_RE = new RegExp(`${any(list(NAME_STEMS))}|^(?:${any(list(NAME_WORDS))})$`);

/** Zeichen, die als Buchstabe gemeint sein können: kyrillische Doppelgänger immer, Ziffern und Symbole nur im Wort */
const TWINS: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', к: 'k', н: 'h', т: 't', м: 'm', в: 'b', ß: 'ss', æ: 'ae', ø: 'o', ł: 'l', ı: 'i' };
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e' };

interface Token {
  /** Lage im ursprünglichen Text */
  from: number;
  to: number;
  /** Lesarten: Ränder ohne Ziffern und Zeichen („hure1!“ → „hure“) und vollständig übersetzt („5chlampe“ → „schlampe“) */
  forms: string[];
}

function lastIndex<T>(a: readonly T[], f: (x: T) => boolean): number {
  let i = a.length - 1;
  while (i >= 0 && !f(a[i])) i--;
  return i;
}

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  // Großbuchstaben, Akzente und Umlaute einzeln glätten, damit die Lage im Text erhalten bleibt
  const chars: { at: number; len: number; s: string; letter: boolean }[] = [];
  for (const ch of text) {
    const base = ch.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    const s = [...base].map((c) => TWINS[c] ?? c).join('');
    chars.push({ at: i, len: ch.length, s, letter: /^[a-z]+$/.test(s) });
    i += ch.length;
  }
  for (let k = 0; k < chars.length; ) {
    if (!chars[k].letter && !(chars[k].s in LEET)) {
      k++;
      continue;
    }
    let e = k;
    while (e < chars.length && (chars[e].letter || chars[e].s in LEET)) e++;
    const run = chars.slice(k, e);
    if (run.some((c) => c.letter)) {
      const full = run.map((c) => (c.letter ? c.s : LEET[c.s])).join('');
      const a = run.findIndex((c) => c.letter);
      const b = lastIndex(run, (c) => c.letter);
      const core = run.slice(a, b + 1).map((c) => (c.letter ? c.s : LEET[c.s])).join('');
      out.push({ from: run[0].at, to: run[run.length - 1].at + run[run.length - 1].len, forms: core === full ? [full] : [core, full] });
    }
    k = e;
  }
  return out;
}

const bad = (f: string) => WORD_RE.test(f) && !SAFE_RE.test(f);

/** Einzeln getippte Buchstaben („f i c k“, „h.u.r.e“) zu einem Wort zusammenziehen, sonst bleibt alles, wie es ist */
function joinSpelled(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < tokens.length; ) {
    let e = i;
    while (e < tokens.length && tokens[e].forms[0].length === 1) e++;
    if (e - i >= 3) {
      out.push({ from: tokens[i].from, to: tokens[e - 1].to, forms: [tokens.slice(i, e).map((t) => t.forms[0]).join('')] });
      i = e;
    } else out.push(tokens[i++]);
  }
  return out;
}

/** Adressen im Chat: Werbung und Betrugsseiten; niemand muss im Match etwas anklicken */
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:(?:com|de|net|org|gg|io|ru|xyz|info|shop|tv|cc|ly|eu|at|ch)\b(?:\/\S*)?|[a-z]{2,10}\/\S+)/gi;

/** Chatnachricht prüfen: gesperrte Wörter werden zu „***“, Adressen zu „[Link]“ */
export function cleanChat(text: string): { text: string; hits: number } {
  let hits = 0;
  const src = text.replace(LINK, '[Link]');
  const tokens = tokenize(src);
  const marks: [number, number][] = [];
  for (const t of joinSpelled(tokens)) if (t.forms.some(bad)) marks.push([t.from, t.to]);
  // Wortfolgen über der geglätteten Fassung suchen; `pos` ordnet deren Zeichen wieder den Wörtern zu
  const plain = tokens.map((t) => t.forms[0]).join(' ');
  const starts: number[] = [];
  let n = 0;
  for (const t of tokens) {
    starts.push(n);
    n += t.forms[0].length + 1;
  }
  for (const m of plain.matchAll(PHRASE_RE)) {
    const a = lastIndex(starts, (s) => s <= m.index);
    const b = lastIndex(starts, (s) => s < m.index + m[0].length);
    marks.push([tokens[a].from, tokens[b].to]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = 0;
  for (const [a, b] of marks) {
    if (b <= at) continue;
    if (a >= at) {
      out += src.slice(at, a) + '***';
      hits++;
    }
    at = b;
  }
  return { text: out + src.slice(at), hits };
}

/** Anstößiger Name (Spieler oder Server)? Strenger als der Chat, weil ihn alle dauernd sehen. */
export function badName(name: string): boolean {
  // „DieHure“, „die_hure“, „xXHUREXx“: Wortgrenzen an Trennzeichen und Großbuchstaben, dazu alles am Stück
  const parts = name.replace(/([a-zäöüß0-9])([A-ZÄÖÜ])/g, '$1 $2').replace(/([A-ZÄÖÜ]{2,})([A-ZÄÖÜ][a-zäöüß])/g, '$1 $2').split(/[\s_\-.#!?'()]+/);
  const forms = [...parts, name.replace(/[\s_\-.#!?'()]+/g, '')].flatMap((p) => tokenize(p).flatMap((t) => t.forms));
  return forms.some((f) => bad(f) || (NAME_RE.test(f) && !SAFE_RE.test(f)));
}

/** Klingt nach Betreiber („Admin“, „Moderator_1“)? */
export function staffName(name: string): boolean {
  const plain = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return STAFF.test(plain.replace(/[\s_\-.0-9]+/g, '')) || plain.split(/[\s_\-.]+/).some((p) => /^(admin|administrator|moderator|betreiber)\d*$/.test(p));
}
