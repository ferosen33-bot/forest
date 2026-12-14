// Gangs der Stadt und Zufalls-Outfits.
import { Random } from '../core/Random';
import type { HairStyle, Outfit } from '../entities/CharacterModel';

export interface Faction {
  id: number;
  name: string;
  color: string;
  jackets: string[];
  headwear: Outfit['headwear'][];
  leather: number;
}

export const CREW_COLOR = '#ffc23d';

export const RIVALS: Faction[] = [
  { id: 1, name: 'Red Vipers', color: '#ff3b4f', jackets: ['#5a0f16', '#2a0a0e', '#7a1520'], headwear: ['bandana', 'cap'], leather: 0.6 },
  { id: 2, name: 'Iron Saints', color: '#4aa3ff', jackets: ['#14223d', '#0e1626', '#2b3a55'], headwear: ['beanie', 'none'], leather: 0.3 },
  { id: 3, name: 'Jade Dragons', color: '#34e39a', jackets: ['#0f3a2a', '#0a241b', '#1d4a3a'], headwear: ['cap', 'none', 'bandana'], leather: 0.2 },
];

export function factionById(id: number): Faction | undefined {
  return RIVALS.find((f) => f.id === id);
}

const SKIN = ['#f1c7a5', '#e0ac85', '#c68b62', '#a26a45', '#7a4b2f', '#5a3522', '#f5d3bc'];
const HAIR = ['#141110', '#2b1d14', '#4a3020', '#7a5a3a', '#c9a46a', '#1b1b1f', '#6b2a1a'];
const PANTS = ['#1a1f2b', '#111114', '#2c2f36', '#2a2f22', '#1d2a3f'];
const SHOES = ['#f2f2f2', '#141414', '#7a1616', '#2a2a2a', '#d9d2c3'];

export const CREW_NAMES = ['Kalle', 'Momo', 'Dino', 'Ray', 'Jojo', 'Tarik', 'Lina', 'Nico', 'Big Ben', 'Zoe', 'Ali', 'Mika',
  'Sami', 'Vito', 'Kira', 'Leo', 'Ivy', 'Rico', 'Nash', 'Yara', 'Enzo', 'Ozzy', 'Pia', 'Max'];

export function crewOutfit(seed: number): Outfit {
  const r = new Random(seed);
  return {
    skin: r.pick(SKIN),
    hair: r.pick(HAIR),
    jacket: r.pick(['#1a1a1d', '#2b2418', '#3a2a10', '#111', '#4a3a12']),
    ...topOf(r.pick(['jacket', 'jacket', 'hoodie', 'hoodie', 'tee', 'longsleeve'] as const)),
    pants: r.pick(PANTS),
    shoes: r.pick(SHOES),
    accent: CREW_COLOR,
    headwear: r.pick(['cap', 'beanie', 'bandana', 'none'] as const),
    build: r.range(0.92, 1.12),
    height: r.range(0.94, 1.06),
    ...body(r, 0.3),
  };
}

/** Oberteil-Art samt der alten Felder (für einfache Ersatzfiguren und alte Spielstände) */
function topOf(top: NonNullable<Outfit['top']>): Pick<Outfit, 'top' | 'jacketLeather' | 'shortSleeves'> {
  return { top, jacketLeather: top === 'jacket', shortSleeves: top === 'tee' };
}

/** Körper und Bart zufällig (Anteil Frauen = f) */
function body(r: Random, f: number): Pick<Outfit, 'body' | 'beard' | 'hairStyle'> {
  if (r.chance(f)) return { body: 'f', hairStyle: r.pick(['long', 'bun', 'long', 'short', 'bob'] as const) };
  return { body: 'm', beard: r.chance(0.3), hairStyle: r.pick(['short', 'buzz', 'short'] as const) };
}

export function bossOutfit(): Outfit {
  return {
    skin: '#d9a07a', hair: '#141110', jacket: '#1b1712', ...topOf('jacket'), shirt: '#e9e5dd', pants: '#15171d', shoes: '#f2f2f2',
    accent: CREW_COLOR, headwear: 'cap', build: 1.08, height: 1.02, body: 'm', beard: true,
  };
}

export function rivalOutfit(f: Faction, seed: number): Outfit {
  const r = new Random(seed);
  return {
    skin: r.pick(SKIN),
    hair: r.pick(HAIR),
    jacket: r.pick(f.jackets),
    ...topOf(r.chance(f.leather) ? 'jacket' : r.pick(['hoodie', 'hoodie', 'tee', 'longsleeve'] as const)),
    pants: r.pick(PANTS),
    shoes: r.pick(SHOES),
    accent: f.color,
    headwear: r.pick(f.headwear),
    build: r.range(0.92, 1.15),
    height: r.range(0.95, 1.05),
    ...body(r, 0.25),
  };
}

const SUMMER_TOPS = ['#ffffff', '#ff6f91', '#2ec4b6', '#ffbf69', '#8ecae6', '#f4f1de', '#e63946', '#cdb4db', '#90be6d', '#1d3557', '#ffd166'];
const SUMMER_BOTTOMS = ['#1d3557', '#f1faee', '#457b9d', '#2b2d42', '#c9ada7', '#6d597a', '#e9c46a', '#264653'];
const HAIR_STYLES: HairStyle[] = ['short', 'long', 'bun', 'buzz', 'curly', 'bob'];

/** Passanten im Sommer-Look: Shorts, T-Shirts, Sonnenbrillen. */
export function civilianOutfit(seed: number): Outfit {
  const r = new Random(seed);
  return {
    skin: r.pick(SKIN),
    hair: r.pick(HAIR),
    hairStyle: r.pick(HAIR_STYLES),
    jacket: r.pick(SUMMER_TOPS),
    ...topOf(r.chance(0.75) ? 'tee' : r.pick(['longsleeve', 'hoodie'] as const)),
    pants: r.pick(SUMMER_BOTTOMS),
    shorts: r.chance(0.55),
    shoes: r.pick(SHOES),
    accent: r.pick(SUMMER_TOPS),
    headwear: r.chance(0.25) ? 'cap' : 'none',
    glasses: r.chance(0.35),
    build: r.range(0.88, 1.14),
    height: r.range(0.92, 1.06),
    ...body(r, 0.5),
  };
}

export function policeOutfit(seed: number): Outfit {
  const r = new Random(seed);
  return {
    skin: r.pick(SKIN), hair: r.pick(HAIR), jacket: '#1b2a4a', top: 'uniform', shortSleeves: r.chance(0.5), jeans: false,
    pants: '#141c2e', shoes: '#0d0d0d', accent: '#e8c547', headwear: 'police', glasses: r.chance(0.3),
    build: r.range(1.0, 1.15), height: r.range(0.98, 1.06),
    ...(r.chance(0.3) ? { body: 'f' as const, hairStyle: 'bun' as const } : { body: 'm' as const, hairStyle: 'short' as const }),
  };
}
