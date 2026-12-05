// Spielstand: alles, was gespeichert wird. Neue Felder einfach hier ergänzen
// (und in `load` einen Standardwert setzen, damit alte Spielstände weiter laden).
import type { QualityLevel } from '../config';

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
}

const KEY = 'crew-empire-save-v1';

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
