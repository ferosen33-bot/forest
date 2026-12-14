// Charakter-Editor: Hautton, Frisur, Kleidung, Statur. Jede Änderung wird sofort am 3D-Modell gezeigt.
import type { EyeColor, HairStyle, Headwear, Jewelry, Outfit } from '../entities/CharacterModel';
import { PRINTS, printOf } from '../entities/Prints';
import { jewelryOf } from '../entities/Jewelry';
import { eyeColorOf } from '../entities/Eyes';
import { wearsWatch } from '../entities/Watch';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const SKIN = ['#f6d7c3', '#eac0a0', '#d9a07a', '#c68a5e', '#a86d45', '#8a5634', '#6b3f24', '#4a2a17'];
const HAIR = ['#0e0c0b', '#2b1a10', '#5a3a1e', '#8a5a2b', '#c48a3c', '#e8c77a', '#b8b8b8', '#ff5fa2', '#3d8bff', '#e84a2a'];
const TOPS = ['#ffffff', '#141414', '#ff6f91', '#2ec4b6', '#ffbf69', '#8ecae6', '#e63946', '#cdb4db', '#90be6d', '#1d3557', '#ffd166', '#6b4226'];
const BOTTOMS = ['#1d3557', '#f1faee', '#457b9d', '#15171d', '#c9ada7', '#6d597a', '#e9c46a', '#264653', '#8b0000', '#556b2f'];
const SHOES = ['#f2f2f2', '#141414', '#ff3d8b', '#3d8bff', '#ffc23d', '#7a4a2a'];
const ACCENT = ['#ffc23d', '#ff3d8b', '#38e8ff', '#7cff6b', '#b46bff', '#ff6a3d', '#ffffff', '#141414'];

const EYE_CHOICES: [EyeColor, string][] = [['dark', 'Dunkelbraun'], ['brown', 'Braun'], ['hazel', 'Haselnuss'], ['green', 'Grün'], ['blue', 'Blau'], ['grey', 'Grau']];
const HAIR_STYLES: [HairStyle, string][] = [['short', 'Kurz'], ['buzz', 'Buzz'], ['curly', 'Locken'], ['bob', 'Bob'], ['long', 'Lang'], ['bun', 'Zopf']];
const HEADWEAR: [Headwear, string][] = [['none', 'Nichts'], ['cap', 'Cap'], ['beanie', 'Mütze'], ['bandana', 'Bandana']];
type TopKind = 'tee' | 'longsleeve' | 'hoodie' | 'jacket';
const TOP_KINDS: [TopKind, string][] = [['tee', 'T-Shirt'], ['longsleeve', 'Langarm'], ['hoodie', 'Hoodie'], ['jacket', 'Lederjacke']];
type PantsKind = 'jeans' | 'pants' | 'shorts';
const PANTS_KINDS: [PantsKind, string][] = [['jeans', 'Jeans'], ['pants', 'Stoffhose'], ['shorts', 'Shorts']];

export function defaultOutfit(): Outfit {
  return {
    skin: '#d9a07a', hair: '#0e0c0b', hairStyle: 'short', jacket: '#ffffff', top: 'tee', shortSleeves: true, pants: '#1d3557', shorts: false, jeans: true,
    shoes: '#f2f2f2', accent: '#ff3d8b', headwear: 'none', glasses: true, build: 1.05, height: 1.0,
  };
}

const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export function randomOutfit(): Outfit {
  const top = pick(TOP_KINDS)[0];
  return {
    skin: pick(SKIN), hair: pick(HAIR), hairStyle: pick(HAIR_STYLES)[0], jacket: pick(TOPS), top, jacketLeather: top === 'jacket',
    shortSleeves: top === 'tee', pants: pick(BOTTOMS), shorts: Math.random() < 0.4, jeans: Math.random() < 0.6, shoes: pick(SHOES), accent: pick(ACCENT),
    headwear: pick(HEADWEAR)[0], glasses: Math.random() < 0.4, build: 0.9 + Math.random() * 0.25, height: 0.94 + Math.random() * 0.1,
    body: Math.random() < 0.5 ? 'm' : 'f', beard: Math.random() < 0.3,
  };
}

export class CharacterCreator {
  private outfit: Outfit = defaultOutfit();
  private open = false;

  constructor(
    private onChange: (o: Outfit) => void,
    private onDone: (name: string, o: Outfit) => void,
  ) {
    $('cr-random').addEventListener('click', () => {
      this.outfit = randomOutfit();
      this.render();
      this.onChange(this.outfit);
    });
    $('cr-done').addEventListener('click', () => {
      const name = $<HTMLInputElement>('cr-name').value.trim() || 'Boss';
      this.hide();
      this.onDone(name, { ...this.outfit });
    });
    // Tastatur-Eingaben im Namensfeld nicht ans Spiel weiterreichen
    $('cr-name').addEventListener('keydown', (e) => e.stopPropagation());
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(current: Outfit | null, name: string): void {
    this.outfit = { ...(current ?? defaultOutfit()) };
    $<HTMLInputElement>('cr-name').value = name;
    this.open = true;
    $('creator').classList.remove('hidden');
    this.render();
    this.onChange(this.outfit);
  }

  hide(): void {
    this.open = false;
    $('creator').classList.add('hidden');
  }

  private topKind(): TopKind {
    const o = this.outfit;
    if (o.top && o.top !== 'uniform') return o.top;
    if (o.jacketLeather) return 'jacket';
    return o.shortSleeves ? 'tee' : 'hoodie';
  }

  private pantsKind(): PantsKind {
    const o = this.outfit;
    if (o.shorts) return 'shorts';
    return o.jeans === false ? 'pants' : 'jeans';
  }

  private render(): void {
    const o = this.outfit;
    const box = $('cr-options');
    box.innerHTML = '';
    const group = (title: string) => {
      const g = document.createElement('div');
      g.className = 'group';
      g.innerHTML = `<b>${title}</b>`;
      box.appendChild(g);
      return g;
    };
    const swatches = (title: string, colors: string[], get: () => string, set: (c: string) => void) => {
      const g = group(title);
      const row = document.createElement('div');
      row.className = 'swatches';
      for (const c of colors) {
        const b = document.createElement('button');
        b.className = `sw${get() === c ? ' on' : ''}`;
        b.style.background = c;
        b.setAttribute('aria-label', c);
        b.addEventListener('click', () => { set(c); this.changed(); });
        row.appendChild(b);
      }
      g.appendChild(row);
    };
    const chips = <T extends string>(title: string, opts: [T, string][], get: () => T, set: (v: T) => void) => {
      const g = group(title);
      const row = document.createElement('div');
      row.className = 'chips';
      for (const [v, label] of opts) {
        const b = document.createElement('button');
        b.className = `chip${get() === v ? ' on' : ''}`;
        b.textContent = label;
        b.addEventListener('click', () => { set(v); this.changed(); });
        row.appendChild(b);
      }
      g.appendChild(row);
    };
    const slider = (title: string, min: number, max: number, get: () => number, set: (v: number) => void) => {
      const g = group(title);
      const r = document.createElement('input');
      r.type = 'range';
      r.min = String(min);
      r.max = String(max);
      r.step = '0.01';
      r.value = String(get());
      r.addEventListener('input', () => { set(Number(r.value)); this.onChange(this.outfit); });
      g.appendChild(r);
    };

    chips('Körper', [['m', 'Mann'], ['f', 'Frau']] as ['m' | 'f', string][], () => o.body ?? 'm', (v) => (o.body = v));
    swatches('Hautton', SKIN, () => o.skin, (c) => (o.skin = c));
    chips('Frisur', HAIR_STYLES, () => o.hairStyle ?? 'short', (v) => (o.hairStyle = v));
    swatches('Haarfarbe', HAIR, () => o.hair, (c) => (o.hair = c));
    chips('Augenfarbe', EYE_CHOICES, () => eyeColorOf(o), (v) => (o.eyes = v));
    if ((o.body ?? 'm') === 'm') chips('Bart', [['no', 'Ohne'], ['yes', 'Vollbart']] as ['yes' | 'no', string][], () => (o.beard ? 'yes' : 'no'), (v) => (o.beard = v === 'yes'));
    chips('Oberteil', TOP_KINDS, () => this.topKind(), (v) => { o.top = v; o.jacketLeather = v === 'jacket'; o.shortSleeves = v === 'tee'; });
    swatches('Oberteil-Farbe', TOPS, () => o.jacket, (c) => (o.jacket = c));
    chips('Hose', PANTS_KINDS, () => this.pantsKind(), (v) => { o.shorts = v === 'shorts'; o.jeans = v === 'jeans'; });
    swatches('Hosen-Farbe', BOTTOMS, () => o.pants, (c) => (o.pants = c));
    swatches('Schuhe', SHOES, () => o.shoes, (c) => (o.shoes = c));
    chips('Kopf', HEADWEAR, () => o.headwear, (v) => (o.headwear = v));
    chips('Sonnenbrille', [['yes', 'Ja'], ['no', 'Nein']] as ['yes' | 'no', string][], () => (o.glasses ? 'yes' : 'no'), (v) => (o.glasses = v === 'yes'));
    chips('Aufdruck (T-Shirt, Hoodie)', PRINTS.map((n, i) => [String(i), n]) as [string, string][], () => String(printOf(o)), (v) => (o.print = Number(v)));
    chips('Schmuck', [['none', 'Ohne'], ['chain', 'Kette'], ['earrings', 'Ohrringe'], ['both', 'Beides']] as [Jewelry, string][], () => jewelryOf(o), (v) => (o.jewelry = v));
    chips('Armbanduhr', [['yes', 'Ja'], ['no', 'Nein']] as ['yes' | 'no', string][], () => (wearsWatch(o) ? 'yes' : 'no'), (v) => (o.watch = v === 'yes'));
    swatches('Akzentfarbe (Cap, Gürtel)', ACCENT, () => o.accent, (c) => (o.accent = c));
    slider('Statur', 0.85, 1.2, () => o.build ?? 1, (v) => (o.build = v));
    slider('Größe', 0.92, 1.08, () => o.height ?? 1, (v) => (o.height = v));
  }

  private changed(): void {
    const scroll = $('cr-options').parentElement!.scrollTop;
    this.render();
    $('cr-options').parentElement!.scrollTop = scroll;
    this.onChange(this.outfit);
  }
}
