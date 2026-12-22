/**
 * Detailstufe für Figuren: entfernte oder nicht sichtbare Figuren werden seltener animiert
 * und werfen ab einer Entfernung keinen Schatten mehr. Die Stufen sind so gewählt, dass in
 * Kampfentfernung (bis ~25 m) alles wie bisher jedes Bild läuft.
 */
export const LOD = {
  /** bis hier jedes Bild animieren */
  near: 25,
  /** bis hier jedes 2. Bild, darüber jedes 3. */
  mid: 50,
  /** ab hier das vereinfachte Netz der Figur (Zielfernrohr verkürzt die Entfernung) */
  mesh: 20,
  /** ab hier kein Schattenwurf mehr */
  shadow: 38,
  /** außerhalb des Sichtkegels: jedes 6. Bild (Position/Ausrichtung laufen weiter jedes Bild) */
  offscreen: 6,
};

/** Wie viele Bilder zwischen zwei Animationsschritten liegen (1 = jedes Bild). */
export function animInterval(dist: number, onScreen: boolean): number {
  if (!onScreen) return LOD.offscreen;
  if (dist <= LOD.near) return 1;
  if (dist <= LOD.mid) return 2;
  return 3;
}

/**
 * Sammelt die Zeit übersprungener Bilder, damit die Animation beim nächsten Schritt
 * nicht langsamer läuft. Gestaffelt per `phase`, damit nicht alle Figuren im selben Bild rechnen.
 */
export class AnimThrottle {
  private acc = 0;
  private n: number;
  constructor(phase = 0) {
    this.n = phase;
  }
  /** Liefert die aufgelaufene Zeit, wenn in diesem Bild animiert werden soll, sonst null. */
  step(dt: number, interval: number, force = false): number | null {
    this.acc += dt;
    this.n++;
    if (!force && interval > 1 && this.n % interval !== 0) return null;
    const out = Math.min(this.acc, 0.25);
    this.acc = 0;
    return out;
  }
}
