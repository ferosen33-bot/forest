// Einfache, schnelle Kollision: Figuren sind Kreise, Hindernisse achsenparallele Rechtecke.
// Reicht für eine Stadt völlig aus und läuft auch auf schwachen Handys.

export interface Box2 {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export class CollisionWorld {
  private boxes: Box2[] = [];
  private cellSize = 16;
  private grid = new Map<string, Box2[]>();
  bounds: Box2 = { minX: -1e9, minZ: -1e9, maxX: 1e9, maxZ: 1e9 };

  add(box: Box2): void {
    this.boxes.push(box);
    const cs = this.cellSize;
    for (let x = Math.floor(box.minX / cs); x <= Math.floor(box.maxX / cs); x++) {
      for (let z = Math.floor(box.minZ / cs); z <= Math.floor(box.maxZ / cs); z++) {
        const k = `${x},${z}`;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(box);
      }
    }
  }

  /** Schiebt einen Kreis (x, z, Radius) aus allen Hindernissen heraus. */
  resolve(pos: { x: number; z: number }, radius: number): void {
    const cs = this.cellSize;
    const cx = Math.floor(pos.x / cs);
    const cz = Math.floor(pos.z / cs);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const list = this.grid.get(`${gx},${gz}`);
        if (!list) continue;
        for (const b of list) {
          const nx = Math.max(b.minX, Math.min(pos.x, b.maxX));
          const nz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
          const dx = pos.x - nx;
          const dz = pos.z - nz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radius * radius) continue;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            pos.x = nx + (dx / d) * radius;
            pos.z = nz + (dz / d) * radius;
          } else {
            // Mittelpunkt steckt im Rechteck: zur nächsten Kante hinaus
            const l = pos.x - b.minX, r = b.maxX - pos.x, t = pos.z - b.minZ, bt = b.maxZ - pos.z;
            const m = Math.min(l, r, t, bt);
            if (m === l) pos.x = b.minX - radius;
            else if (m === r) pos.x = b.maxX + radius;
            else if (m === t) pos.z = b.minZ - radius;
            else pos.z = b.maxZ + radius;
          }
        }
      }
    }
    pos.x = Math.max(this.bounds.minX + radius, Math.min(this.bounds.maxX - radius, pos.x));
    pos.z = Math.max(this.bounds.minZ + radius, Math.min(this.bounds.maxZ - radius, pos.z));
  }

  /** Steht an (x, z) eine Wand (Rechteck mit mindestens `minSize` m Kantenlänge)? */
  wallAt(x: number, z: number, minSize = 2.5): boolean {
    return this.wallBox(x, z, minSize) !== null;
  }

  /** Die Wand an (x, z) (oder null) – für die Ausrichtung von Einschusslöchern */
  wallBox(x: number, z: number, minSize = 2.5): Box2 | null {
    const cs = this.cellSize;
    const list = this.grid.get(`${Math.floor(x / cs)},${Math.floor(z / cs)}`);
    if (!list) return null;
    for (const b of list) {
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && Math.max(b.maxX - b.minX, b.maxZ - b.minZ) >= minSize) return b;
    }
    return null;
  }

  /**
   * Sichtlinie: liegt zwischen a und b eine Wand? Kleine Hindernisse (Poller, Mülltonnen) halten keine Kugel auf.
   * Start und Ende zählen nicht (Schütze/Ziel stehen oft direkt an einer Wand).
   */
  blocked(ax: number, az: number, bx: number, bz: number, minSize = 2.5): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / 0.75));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.wallAt(ax + (bx - ax) * t, az + (bz - az) * t, minSize)) return true;
    }
    return false;
  }

  /** Wie weit kommt ein Strahl von (x, z) in Richtung (dx, dz) (normiert) höchstens `range` m, bis er eine Wand trifft? */
  rayLength(x: number, z: number, dx: number, dz: number, range: number, minSize = 2.5): number {
    for (let t = 0.75; t < range; t += 0.5) if (this.wallAt(x + dx * t, z + dz * t, minSize)) return t;
    return range;
  }

  get count(): number {
    return this.boxes.length;
  }
}
