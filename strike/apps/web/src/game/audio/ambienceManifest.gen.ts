// Automatisch erzeugt von tools/assets/prepare_ambience.py – nicht von Hand bearbeiten.
import type { SoundSprite } from './soundManifest.gen';
export interface AmbienceBed { file: string; loopStart: number; loopEnd: number }
export const AMBIENCE_MANIFEST: { beds: Record<string, AmbienceBed>; sprites: Record<string, SoundSprite> } = {
  "beds": {
    "outdoor": {
      "file": "sounds/amb_outdoor.mp3",
      "loopStart": 0.5,
      "loopEnd": 26.5
    },
    "birds": {
      "file": "sounds/amb_birds.mp3",
      "loopStart": 0.5,
      "loopEnd": 26.5
    },
    "hum": {
      "file": "sounds/amb_hum.mp3",
      "loopStart": 0.5,
      "loopEnd": 26.5
    },
    "traffic": {
      "file": "sounds/amb_traffic.mp3",
      "loopStart": 0.5,
      "loopEnd": 40.5
    },
    "wind": {
      "file": "sounds/amb_wind.mp3",
      "loopStart": 0.5,
      "loopEnd": 40.5
    },
    "fan": {
      "file": "sounds/amb_fan.mp3",
      "loopStart": 0.5,
      "loopEnd": 20.5
    },
    "motor": {
      "file": "sounds/amb_motor.mp3",
      "loopStart": 0.5,
      "loopEnd": 4.7
    },
    "fire": {
      "file": "sounds/amb_fire.mp3",
      "loopStart": 0.5,
      "loopEnd": 24.5
    }
  },
  "sprites": {
    "gull": {
      "file": "sounds/amb_gull.mp3",
      "slot": 4.0,
      "count": 6
    },
    "siren": {
      "file": "sounds/amb_siren.mp3",
      "slot": 5.0,
      "count": 4
    },
    "drone": {
      "file": "sounds/amb_drone.mp3",
      "slot": 4.8,
      "count": 5
    },
    "steam": {
      "file": "sounds/amb_steam.mp3",
      "slot": 1.9,
      "count": 5
    }
  }
};
