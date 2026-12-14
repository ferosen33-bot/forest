// Spielstand: alles, was gespeichert wird. Neue Felder einfach hier ergänzen
// (und in `load` einen Standardwert setzen, damit alte Spielstände weiter laden).
import { cleanClaims, type TurfClaim } from './GangTurf';
import { cleanGang, type Gang } from './Gang';
import type { QualityLevel } from '../config';
import type { Outfit } from '../entities/CharacterModel';
import type { Tune, VehicleKind } from '../entities/Vehicle';
import { cleanBag, type Bag } from './Items';
import { cleanArsenal, newArsenal, type Arsenal } from './Weapons';

export interface CrewMemberData {
  name: string;
  seed: number;
}

export interface GameStateData {
  version: number;
  level: number;
  xp: number;
  cash: number;
  crew: CrewMemberData[];
  ownedSpots: number[];
  totalKos: number;
  jobsDone: number;
  quality: QualityLevel | null;
  crewName: string;
  /** Name der Spielfigur */
  playerName: string;
  /** Aussehen aus dem Charakter-Editor (null = noch nicht erstellt) */
  outfit: Outfit | null;
  ownedVehicles: { kind: VehicleKind; color: string; tune?: Tune; fuel?: number; plus?: number }[];
  /** gekaufte Wohnungen (IDs aus City.properties) */
  ownedProperties: string[];
  hours: number;
  taxiFares: number;
  /** abgeschlossene Schichten aus dem Jobcenter */
  workShifts: number;
  /** Rucksack: Gegenstand → Anzahl */
  items: Bag;
  /** Waffen, Munition, ausgerüstete Waffe */
  arsenal: Arsenal;
  /** Resthaft in Sekunden (0 = frei) und Sterne bei der Festnahme (für die Kaution) */
  jail: number;
  jailStars: number;
  /** eigene Gang / Gruppe */
  gang: Gang | null;
  /** Register der Gang-Reviere, wie zuletzt bekannt */
  gangTurf: TurfClaim[];
  /** wann zuletzt gespeichert (ms) – entscheidet zwischen Handy- und Cloud-Spielstand */
  savedAt?: number;
}

const KEY = 'crew-empire-save-v2';

export function newState(): GameStateData {
  return {
    version: 1,
    level: 1,
    xp: 0,
    cash: 300,
    crew: [],
    ownedSpots: [],
    totalKos: 0,
    jobsDone: 0,
    quality: null,
    crewName: 'Deine Crew',
    playerName: 'Boss',
    outfit: null,
    ownedVehicles: [{ kind: 'sport', color: '#ff2e63' }, { kind: 'taxi', color: '#ffc300' }],
    ownedProperties: [],
    hours: 17.2,
    taxiFares: 0,
    workShifts: 0,
    items: { drink: 1 },
    arsenal: newArsenal(),
    jail: 0,
    jailStars: 0,
    gang: null,
    gangTurf: [],
  };
}

export function loadState(): GameStateData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newState();
    return cleanState({ ...newState(), ...(JSON.parse(raw) as Partial<GameStateData>) });
  } catch {
    return newState();
  }
}

/** Felder prüfen, die aus fremder Hand kommen können (alter Spielstand, Cloud) */
export function cleanState(s: GameStateData): GameStateData {
  s.items = cleanBag(s.items);
  s.arsenal = cleanArsenal(s.arsenal);
  s.gang = cleanGang(s.gang);
  s.gangTurf = cleanClaims(s.gangTurf);
  s.jail = Math.max(0, Math.min(180, Number(s.jail) || 0));
  return s;
}

export function saveState(s: GameStateData): void {
  try {
    s.savedAt = Date.now();
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* Speicher voll oder privat-Modus: Spiel läuft trotzdem weiter */
  }
}

export function clearState(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nichts zu löschen */
  }
}
