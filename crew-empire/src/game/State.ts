// Spielstand: alles, was gespeichert wird. Neue Felder einfach hier ergänzen
// (und in `load` einen Standardwert setzen, damit alte Spielstände weiter laden).
import type { QualityLevel } from '../config';
import type { Outfit } from '../entities/CharacterModel';
import type { Tune, VehicleKind } from '../entities/Vehicle';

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
  ownedVehicles: { kind: VehicleKind; color: string; tune?: Tune }[];
  /** gekaufte Wohnungen (IDs aus City.properties) */
  ownedProperties: string[];
  hours: number;
  taxiFares: number;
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
  };
}

export function loadState(): GameStateData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newState();
    return { ...newState(), ...(JSON.parse(raw) as Partial<GameStateData>) };
  } catch {
    return newState();
  }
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
