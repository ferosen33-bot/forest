// Gemeinsamer Zugriff der Spielsysteme auf die Welt – ohne dass sie sich gegenseitig importieren.
import type * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { Character } from '../entities/Character';
import type { City } from '../world/City';
import type { GameStateData } from './State';

export interface GameContext {
  scene: THREE.Scene;
  city: City;
  bus: EventBus;
  state: GameStateData;
  player: Character;
  /** Alle lebenden + k.o. Crew-Mitglieder (ohne Boss) */
  crew: Character[];
  /** Alle Rivalen in der Stadt */
  rivals: Character[];
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  save(): void;
}
