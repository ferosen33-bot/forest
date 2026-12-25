import type * as THREE from 'three';
import { dirFromAngles, eyeHeight, type FlightPath, type GrenadeKind, type NadePractice, type SimPlayer, type Vec3 } from '@strike/shared';
import type { HudStore, NadeHud } from './hudStore';
import type { Predictor } from './predict';
import { NadeOverlay } from './render/nadeOverlay';

interface FrameInfo {
  pred: Predictor;
  /** Blickrichtung dieses Bildes */
  yaw: number;
  pitch: number;
  camera: THREE.Camera;
  time: number;
  w: number;
  h: number;
  show: boolean;
}

/** Granatenübung im Browser: verbindet die Simulation (NadePractice) mit Anzeige, Tasten und Menü */
export class NadeTrainer {
  private overlay: NadeOverlay;
  private line = true;
  private shownSpots = false;
  private shownThrow = 0;
  private sig = '';
  private state = '';
  /** Zündpunkt der gezeigten Vorschau (Minikarte) */
  target: Vec3 | null = null;
  kind: GrenadeKind = 'smoke';

  constructor(
    readonly mode: NadePractice,
    private me: () => SimPlayer | undefined,
    private now: () => number,
    private hud: HudStore,
    scene: THREE.Scene,
  ) {
    this.overlay = new NadeOverlay(scene);
  }

  private floor(p: Vec3): number | null {
    const y = this.mode.world.supportHeight(p.x, p.z, 0.05, p.y - 2.5, p.y + 0.3);
    return y > -Infinity ? y : null;
  }

  frame(f: FrameInfo) {
    const { mode, overlay } = this,
      { pred } = f;
    overlay.group.visible = f.show;
    if (!f.show) return;
    if (mode.spots && !this.shownSpots) {
      this.shownSpots = true;
      overlay.setSpots(mode.spots);
    }
    const g = pred.gun;
    const held: GrenadeKind | null = pred.alive && g.active === 4 && g.switchAt === 0 ? (g.grenades[Math.min(g.grenadeSel, g.grenades.length - 1)] ?? null) : null;

    // Vorschau: nur neu rechnen, wenn sich etwas geändert hat
    const { pos, vel, duck } = pred.move;
    const lob = g.pin === 2;
    const sig = held && this.line ? [held, lob, g.pin, f.yaw, f.pitch, pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, duck].join() : '';
    if (sig !== this.sig) {
      this.sig = sig;
      const path: FlightPath | null = sig ? mode.preview({ x: pos.x, y: pos.y + eyeHeight(duck), z: pos.z }, vel, held!, f.yaw, f.pitch, lob) : null;
      this.target = path?.end ?? null;
      this.kind = held ?? this.kind;
      overlay.setPreview(held ?? 'smoke', path, path && this.floor(path.end), g.pin !== 0, f.yaw);
    }

    const last = mode.last;
    if ((last?.n ?? 0) !== this.shownThrow) {
      this.shownThrow = last?.n ?? 0;
      overlay.setLast(last?.kind ?? 'smoke', last?.path ?? null, last && this.floor(last.path.end));
    }

    // Wurfstelle, an der man steht: am liebsten eine für die Granate in der Hand
    const near = pred.alive ? mode.near(pos) : [];
    const spot = near.find((o) => o.kind === held) ?? near[0] ?? null;
    const c = f.camera.position;
    overlay.setAim({ x: c.x, y: c.y, z: c.z }, spot && spot.kind === held ? dirFromAngles(spot.yaw, spot.pitch) : null, spot?.kind ?? 'smoke');
    overlay.update(f.time, f.camera, f.w, f.h);

    // Ergebnis erst zeigen, wenn die Granate gezündet hat
    const landed = last && this.now() >= last.at + last.path.time ? last : null;
    const hud: NadeHud = {
      line: this.line,
      spots: mode.spots,
      held,
      near: spot,
      last: landed && {
        kind: landed.kind,
        dist: Math.hypot(landed.path.end.x - landed.pos.x, landed.path.end.z - landed.pos.z),
        time: landed.path.time,
        spot: landed.spot,
        miss: landed.miss,
      },
      canBack: !!last,
    };
    const state = [this.line, !!mode.spots, held, spot?.id, landed?.n, hud.canBack].join();
    if (state !== this.state) {
      this.state = state;
      this.hud.patch({ nade: hud });
    }
  }

  go(id: string) {
    const p = this.me();
    return !!p && this.mode.goTo(p, id);
  }
  back() {
    const p = this.me();
    return !!p && this.mode.back(p);
  }
  clear() {
    this.mode.clear();
  }
  toggleLine() {
    this.line = !this.line;
  }
  dispose() {
    this.overlay.dispose();
  }
}
