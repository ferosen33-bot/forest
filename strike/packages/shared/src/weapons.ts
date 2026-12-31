/**
 * Waffenarsenal – alle Balancing-Werte zentral. Eigene Namen und Designs.
 * Einheiten: Schaden in HP, Zeiten in Sekunden, Winkel in Grad, Distanzen in Metern.
 */
export type WeaponCategory = 'pistol' | 'smg' | 'shotgun' | 'lmg' | 'rifle' | 'sniper' | 'knife' | 'grenade';
export type WeaponSlot = 1 | 2 | 3 | 4;
export type GrenadeKind = 'smoke' | 'flash' | 'frag' | 'fire';
/** Reihenfolge für die Übertragung (Granaten im Flug) */
export const GRENADE_KINDS: readonly GrenadeKind[] = ['frag', 'flash', 'smoke', 'fire'];

export interface WeaponDef {
  id: string;
  name: string;
  /** Kurze Beschreibung für Kaufmenü/Loadout. */
  blurb: string;
  category: WeaponCategory;
  slot: WeaponSlot;
  price: number;
  killReward: number;
  /** Welche Teams kaufen dürfen (1 = Angreifer, 2 = Verteidiger). */
  teams: (1 | 2)[];
  damage: number;
  armorPen: number;
  /** Schadensmultiplikator pro 10 m. */
  falloff: number;
  range: number;
  fireInterval: number;
  auto: boolean;
  pellets: number;
  magSize: number;
  reserve: number;
  /** Magazinwechsel mit Patrone im Lauf (s) */
  reloadTime: number;
  /** leergeschossen: zusätzlich durchladen (s); fehlt der Wert, gilt `reloadTime` */
  reloadEmpty?: number;
  /** Patrone für Patrone laden (s): ansetzen, je Patrone, Hand zurück; leergeschossen zusätzlich `pump` */
  shells?: { start: number; each: number; end: number; pump: number };
  drawTime: number;
  speedFactor: number;
  /** Durchschlagskraft in Metern Beton-Äquivalent. */
  penetration: number;
  spread: {
    /** Grundstreuung stehend (Grad) */
    stand: number;
    crouch: number;
    /** Zusatz bei voller Laufgeschwindigkeit */
    move: number;
    air: number;
    /** Zusatz pro Schuss */
    perShot: number;
    max: number;
    /** Abbau der Schussstreuung pro Sekunde (Grad/s) */
    recovery: number;
  };
  /** Rückstoßmuster: Blickversatz pro Schuss [yaw, pitch] in Grad (pitch positiv = nach oben). */
  pattern: [number, number][];
  /** Rückstoß-Erholung (Anteil pro Sekunde, exponentiell). */
  recoilRecovery: number;
  /** Zoomstufen (FOV-Faktor), z. B. Scharfschützengewehre. */
  zoom?: number[];
  /** Streuung im Zoom (ersetzt stand/crouch). */
  zoomSpread?: number;
  /** Visuelle Parameter */
  visual: { body: WeaponCategory; color: number; accent: number; length: number };
  /** Klangparameter für die prozedurale Audio-Synthese */
  sound: { pitch: number; body: number; crack: number; tail: number };
  grenade?: GrenadeKind;
}

/** Erzeugt ein reproduzierbares Rückstoßmuster: erst vertikal, dann seitliches Ausbrechen in festem Rhythmus. */
function pattern(n: number, climb: number, settle: number, sway: number, swayPeriod: number, firstYaw = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const up = i < settle ? climb * (1 - (i / settle) * 0.45) : climb * 0.18;
    const phase = i < settle ? firstYaw * (i / settle) : Math.sin(((i - settle) / swayPeriod) * Math.PI * 2) * sway;
    out.push([+(phase * (i < settle ? 0.3 : 1)).toFixed(3), +up.toFixed(3)]);
  }
  return out;
}

/**
 * Sprühmuster aus Stützpunkten [Schuss, rechts, hoch] in Grad: So weit liegt der nächste Treffer nach diesem Schuss neben
 * dem Zielpunkt. Immer gleich, also lernbar. Zwischen den Stützen läuft eine runde Kurve; jeder Schuss reißt ein klein
 * wenig anders (`rough` Grad, ebenfalls immer gleich), damit es nach Waffe aussieht und nicht nach Lineal.
 * Jede Waffe hat ihre eigene Handschrift: siehe Kommentar an der Waffe.
 */
function spray(n: number, keys: [number, number, number][], rough = 0.07): [number, number][] {
  const K: [number, number, number][] = [[0, 0, 0], ...keys],
    m = K.length;
  // Steigung an jeder Stütze: dazwischen kein Überschwingen
  const slope = (j: number, c: 1 | 2) => {
    if (j === 0) return (K[1][c] - K[0][c]) / (K[1][0] - K[0][0]);
    if (j === m - 1) return (K[j][c] - K[j - 1][c]) / (K[j][0] - K[j - 1][0]);
    const u = (K[j][c] - K[j - 1][c]) / (K[j][0] - K[j - 1][0]),
      v = (K[j + 1][c] - K[j][c]) / (K[j + 1][0] - K[j][0]);
    return u * v <= 0 ? 0 : Math.sign(u) * Math.min(Math.abs(u + v) / 2, 3 * Math.min(Math.abs(u), Math.abs(v)));
  };
  const at = (i: number): [number, number] => {
    if (i <= 0) return [0, 0];
    let j = 0;
    while (j < m - 2 && i > K[j + 1][0]) j++;
    const h = K[j + 1][0] - K[j][0],
      k = Math.min(1, (i - K[j][0]) / h),
      k2 = k * k,
      k3 = k2 * k;
    const c = (q: 1 | 2) => K[j][q] + (K[j + 1][q] - K[j][q]) * (3 * k2 - 2 * k3) + h * ((k3 - 2 * k2 + k) * slope(j, q) + (k3 - k2) * slope(j + 1, q));
    // die ersten beiden Schuss bleiben sauber
    const r = i > 2 ? rough : 0;
    return [c(1) + r * Math.sin(i * 12.99 + n), c(2) + r * 0.6 * Math.sin(i * 7.23 + n * 2)];
  };
  return Array.from({ length: n }, (_, i) => {
    const p = at(i),
      q = at(i + 1);
    return [+(q[0] - p[0]).toFixed(3), +(q[1] - p[1]).toFixed(3)];
  });
}

/**
 * Anteil des Rückstoßes, den die Kamera mitmacht. Der Rest geht nur in die Kugeln: Das Bild bleibt ruhig genug zum Zielen,
 * die Treffer wandern über das Fadenkreuz hinaus und werden mit der Maus ausgeglichen.
 */
export const VIEW_RECOIL = 0.45;

const W = (d: Omit<WeaponDef, 'pellets' | 'killReward' | 'teams'> & Partial<Pick<WeaponDef, 'pellets' | 'killReward' | 'teams'>>): WeaponDef => ({
  pellets: 1,
  killReward: 300,
  teams: [1, 2],
  ...d,
});

export const WEAPONS: WeaponDef[] = [
  // ---------------- Pistolen ----------------
  W({
    id: 'p9',
    name: 'Kestrel P9',
    blurb: 'Standardpistole. Präzise im ersten Schuss, schnelle Erholung.',
    category: 'pistol',
    slot: 2,
    price: 200,
    damage: 32,
    armorPen: 0.5,
    falloff: 0.88,
    range: 120,
    fireInterval: 0.15,
    auto: false,
    magSize: 15,
    reserve: 45,
    reloadTime: 1.9,
    reloadEmpty: 2.2,
    drawTime: 0.9,
    speedFactor: 0.98,
    penetration: 0.25,
    spread: { stand: 0.35, crouch: 0.25, move: 2.6, air: 6, perShot: 0.55, max: 4.5, recovery: 9 },
    // springt sauber hoch, kippt spät nach links
    pattern: spray(15, [[1, 0.1, 1.3], [2, 0.3, 2.45], [3, 0.35, 3.4], [5, -0.1, 4.6], [8, -0.7, 5.6], [11, 0.2, 6.3], [15, 0.8, 6.9]]),
    recoilRecovery: 9,
    visual: { body: 'pistol', color: 0x2a2d31, accent: 0x8a6a3a, length: 0.215 },
    sound: { pitch: 1.25, body: 0.5, crack: 0.8, tail: 0.35 },
  }),
  W({
    id: 'merlin',
    name: 'Merlin M3',
    blurb: 'Dienstpistole mit großem Magazin. Wenig Rückstoß, schnelle Folgeschüsse.',
    category: 'pistol',
    slot: 2,
    price: 300,
    damage: 28,
    armorPen: 0.55,
    falloff: 0.86,
    range: 120,
    fireInterval: 0.125,
    auto: false,
    magSize: 18,
    reserve: 54,
    reloadTime: 2.05,
    reloadEmpty: 2.45,
    drawTime: 0.9,
    speedFactor: 0.98,
    penetration: 0.25,
    spread: { stand: 0.32, crouch: 0.24, move: 2.2, air: 6, perShot: 0.45, max: 4, recovery: 10 },
    // weich und schnell, wandert erst nach links
    pattern: spray(18, [[1, -0.1, 1.05], [2, -0.3, 2], [3, -0.3, 2.85], [5, 0.2, 3.9], [8, 0.8, 4.8], [11, 0.1, 5.4], [14, -0.6, 5.9], [18, 0.1, 6.3]]),
    recoilRecovery: 9.5,
    visual: { body: 'pistol', color: 0x1f2124, accent: 0x3a3d41, length: 0.194 },
    sound: { pitch: 1.2, body: 0.55, crack: 0.85, tail: 0.35 },
  }),
  W({
    id: 'vector45',
    name: 'Vector .45',
    blurb: 'Schwere Kompaktpistole. Hoher Schaden, langsame Kadenz.',
    category: 'pistol',
    slot: 2,
    price: 500,
    damage: 46,
    armorPen: 0.6,
    falloff: 0.86,
    range: 100,
    fireInterval: 0.22,
    auto: false,
    magSize: 8,
    reserve: 32,
    reloadTime: 1.9,
    drawTime: 0.9,
    speedFactor: 0.96,
    penetration: 0.35,
    spread: { stand: 0.45, crouch: 0.35, move: 3, air: 7, perShot: 0.9, max: 5, recovery: 7 },
    // harter Schlag, der zweite Schuss sitzt nur mit Geduld
    pattern: spray(8, [[1, -0.25, 2.6], [2, 0.1, 4.8], [3, 0.6, 6.3], [5, -0.3, 7.5], [8, 0.5, 8.7]]),
    recoilRecovery: 7.5,
    visual: { body: 'pistol', color: 0x55524c, accent: 0x1b1b1b, length: 0.262 },
    sound: { pitch: 0.95, body: 0.8, crack: 0.9, tail: 0.5 },
  }),
  W({
    id: 'harrier',
    name: 'Harrier .44',
    blurb: 'Lange Magnum-Pistole mit Mündungsbremse und Holzgriff. Ein Kopftreffer – eine Entscheidung.',
    category: 'pistol',
    slot: 2,
    price: 700,
    damage: 57,
    armorPen: 0.88,
    falloff: 0.9,
    range: 160,
    fireInterval: 0.28,
    auto: false,
    magSize: 7,
    reserve: 28,
    reloadTime: 2.1,
    reloadEmpty: 2.5,
    drawTime: 1.0,
    speedFactor: 0.93,
    penetration: 0.8,
    spread: { stand: 0.3, crouch: 0.2, move: 4, air: 9, perShot: 2.1, max: 6, recovery: 5 },
    // tritt wie ein Pferd
    pattern: spray(7, [[1, 0.2, 3.9], [2, -0.4, 6.5], [4, 0.5, 8.4], [7, -0.3, 9.8]]),
    recoilRecovery: 5.5,
    visual: { body: 'pistol', color: 0x33363c, accent: 0x7a3f1f, length: 0.38 },
    sound: { pitch: 0.7, body: 1.1, crack: 1.1, tail: 0.8 },
  }),
  // ---------------- Maschinenpistolen ----------------
  W({
    id: 'wasp',
    name: 'Wasp SMG',
    blurb: 'Leichte MP mit sehr hoher Kadenz. Stark auf kurze Distanz, hohe Kill-Prämie.',
    category: 'smg',
    slot: 1,
    price: 1250,
    killReward: 600,
    damage: 26,
    armorPen: 0.55,
    falloff: 0.8,
    range: 70,
    fireInterval: 0.067,
    auto: true,
    magSize: 30,
    reserve: 120,
    reloadTime: 1.85,
    reloadEmpty: 2.3,
    drawTime: 0.95,
    speedFactor: 0.97,
    penetration: 0.3,
    spread: { stand: 0.55, crouch: 0.45, move: 1.4, air: 5, perShot: 0.22, max: 3.2, recovery: 8 },
    // Zittern: kaum Höhe, dafür schnell hin und her, immer weiter
    pattern: spray(30, [[1, 0.12, 0.42], [2, -0.05, 0.9], [3, 0.2, 1.4], [5, -0.25, 2.4], [7, 0.4, 3.2], [9, -0.5, 3.8], [11, 0.65, 4.2], [13, -0.75, 4.5], [16, 0.95, 4.7], [19, -1.05, 4.9], [22, 1.1, 5], [25, -1.1, 5.1], [28, 0.9, 5.2], [30, 0.1, 5.2]]),
    recoilRecovery: 8.5,
    visual: { body: 'smg', color: 0x2c2f33, accent: 0xc9a227, length: 0.39 },
    sound: { pitch: 1.3, body: 0.45, crack: 0.6, tail: 0.3 },
  }),
  W({
    id: 'mako',
    name: 'Mako MP',
    blurb: 'Ausgewogene MP mit kontrollierbarem Muster.',
    category: 'smg',
    slot: 1,
    price: 1500,
    killReward: 600,
    damage: 29,
    armorPen: 0.6,
    falloff: 0.83,
    range: 80,
    fireInterval: 0.075,
    auto: true,
    magSize: 30,
    reserve: 120,
    reloadTime: 1.7,
    reloadEmpty: 2.4,
    drawTime: 0.95,
    speedFactor: 0.95,
    penetration: 0.35,
    spread: { stand: 0.45, crouch: 0.35, move: 1.6, air: 5, perShot: 0.2, max: 3, recovery: 8 },
    // Sichel: ein einziger langer Bogen nach rechts und zurück
    pattern: spray(30, [[1, 0, 0.48], [3, 0.1, 1.6], [5, 0.4, 2.7], [7, 0.9, 3.6], [9, 1.45, 4.2], [11, 1.95, 4.7], [14, 2.35, 5], [17, 2.2, 5.3], [20, 1.5, 5.5], [24, 0.3, 5.7], [27, -0.5, 5.8], [30, -1.1, 5.9]]),
    recoilRecovery: 8.5,
    visual: { body: 'smg', color: 0x3c4148, accent: 0x7a8c99, length: 0.588 },
    sound: { pitch: 1.15, body: 0.55, crack: 0.7, tail: 0.35 },
  }),
  W({
    id: 'hornet',
    name: 'Hornet 50',
    blurb: 'Lange MP mit 50 Schuss. Hört nicht auf zu stechen, wenn andere nachladen.',
    category: 'smg',
    slot: 1,
    price: 2150,
    damage: 25,
    armorPen: 0.65,
    falloff: 0.85,
    range: 90,
    fireInterval: 0.07,
    auto: true,
    magSize: 50,
    reserve: 100,
    reloadTime: 2.3,
    reloadEmpty: 2.85,
    drawTime: 1.05,
    speedFactor: 0.92,
    penetration: 0.35,
    spread: { stand: 0.5, crouch: 0.38, move: 1.5, air: 5, perShot: 0.17, max: 3, recovery: 8 },
    // Acht: zieht langsam eine liegende Acht
    pattern: spray(50, [[1, 0.05, 0.35], [4, -0.3, 1.5], [7, -0.85, 2.7], [10, -0.95, 3.6], [13, -0.2, 4.2], [16, 0.9, 4.6], [19, 1.45, 5], [22, 1.1, 5.35], [25, 0, 5.5], [29, -1.2, 5.3], [33, -1.6, 4.9], [37, -1, 4.6], [41, 0.2, 4.7], [45, 1.2, 5.1], [50, 1, 5.5]]),
    recoilRecovery: 8.5,
    visual: { body: 'smg', color: 0x2a2c2f, accent: 0x5b5f64, length: 0.606 },
    sound: { pitch: 1.2, body: 0.5, crack: 0.65, tail: 0.3 },
  }),
  // ---------------- Schwere Waffen ----------------
  W({
    id: 'breacher',
    name: 'Breacher 12',
    blurb: 'Pump-Schrotflinte. Verheerend in Räumen, nutzlos auf Distanz.',
    category: 'shotgun',
    slot: 1,
    price: 1100,
    killReward: 900,
    damage: 22,
    pellets: 9,
    armorPen: 0.5,
    falloff: 0.55,
    range: 40,
    fireInterval: 0.88,
    auto: false,
    magSize: 6,
    reserve: 30,
    reloadTime: 0,
    shells: { start: 0.33, each: 0.42, end: 0.3, pump: 0.4 },
    drawTime: 0.75,
    speedFactor: 0.94,
    penetration: 0.1,
    spread: { stand: 3.2, crouch: 3.0, move: 1, air: 3, perShot: 0, max: 4, recovery: 6 },
    pattern: pattern(6, 4, 1, 0.5, 2, 0),
    recoilRecovery: 5,
    visual: { body: 'shotgun', color: 0x3a2f25, accent: 0x222222, length: 0.82 },
    sound: { pitch: 0.65, body: 1.3, crack: 0.6, tail: 0.9 },
  }),
  W({
    id: 'tempest',
    name: 'Tempest Auto-12',
    blurb: 'Halbautomatische Flinte. Schneller, aber weniger Schaden pro Schrot.',
    category: 'shotgun',
    slot: 1,
    price: 1800,
    killReward: 900,
    damage: 17,
    pellets: 8,
    armorPen: 0.5,
    falloff: 0.6,
    range: 40,
    fireInterval: 0.32,
    auto: false,
    magSize: 8,
    reserve: 32,
    reloadTime: 0,
    shells: { start: 0.4, each: 0.4, end: 0.35, pump: 0 },
    drawTime: 0.85,
    speedFactor: 0.92,
    penetration: 0.1,
    spread: { stand: 3.6, crouch: 3.4, move: 1, air: 3, perShot: 0.3, max: 4.5, recovery: 6 },
    // schiebt schwer nach oben und wackelt
    pattern: spray(8, [[1, 0.2, 2.8], [2, -0.3, 4.8], [4, 0.6, 6.1], [6, -0.4, 6.9], [8, 0.3, 7.5]]),
    recoilRecovery: 5.5,
    visual: { body: 'shotgun', color: 0x24272b, accent: 0x6b6f75, length: 0.69 },
    sound: { pitch: 0.75, body: 1.1, crack: 0.6, tail: 0.8 },
  }),
  W({
    id: 'bastion',
    name: 'Bastion LMG',
    blurb: 'Leichtes Maschinengewehr, 100 Schuss im Gurt. Hält einen Weg allein zu. Geduckt am ruhigsten.',
    category: 'lmg',
    slot: 1,
    price: 4300,
    damage: 33,
    armorPen: 0.75,
    falloff: 0.96,
    range: 200,
    fireInterval: 0.083,
    auto: true,
    magSize: 100,
    reserve: 200,
    reloadTime: 5.6,
    drawTime: 1.35,
    speedFactor: 0.77,
    penetration: 1.1,
    spread: { stand: 0.62, crouch: 0.26, move: 7.5, air: 12, perShot: 0.3, max: 3.4, recovery: 5.5 },
    // Sturm und Ruhe: die ersten zehn Schuss reißen, danach liegt sie fast still – dranbleiben lohnt sich
    pattern: spray(100, [[1, 0.1, 0.5], [2, 0.3, 1.2], [3, 0.2, 2.1], [4, -0.2, 3], [6, -0.9, 4.5], [8, -1.2, 5.6], [10, -0.6, 6.3], [13, 0.8, 6.9], [16, 1.9, 7.2], [20, 2.2, 7.4], [25, 1, 7.7], [30, -0.6, 7.9], [36, -1.4, 8], [42, -0.9, 8.1], [50, 0.6, 8.2], [58, 1.2, 8.3], [66, 0.4, 8.4], [75, -0.9, 8.5], [85, -0.7, 8.6], [93, 0.5, 8.6], [100, 0.8, 8.7]]),
    recoilRecovery: 6.5,
    visual: { body: 'lmg', color: 0x2b2c2e, accent: 0x5a5c3c, length: 0.841 },
    sound: { pitch: 0.8, body: 1.1, crack: 1.0, tail: 0.75 },
  }),
  // ---------------- Sturmgewehre ----------------
  W({
    id: 'falcon',
    name: 'Falcon Carbine',
    blurb: 'Günstiges Sturmgewehr für beide Seiten. Hohe Kadenz, leichteres Kaliber.',
    category: 'rifle',
    slot: 1,
    price: 2000,
    damage: 30,
    armorPen: 0.7,
    falloff: 0.94,
    range: 160,
    fireInterval: 0.088,
    auto: true,
    magSize: 30,
    reserve: 90,
    reloadTime: 2.1,
    reloadEmpty: 2.7,
    drawTime: 1.15,
    speedFactor: 0.9,
    penetration: 0.6,
    spread: { stand: 0.3, crouch: 0.22, move: 4.2, air: 8, perShot: 0.38, max: 3.4, recovery: 7 },
    // Treppe: hoch, rüber, hoch, rüber
    pattern: spray(30, [[1, 0.05, 0.65], [2, 0.1, 1.5], [3, 0.15, 2.5], [4, 0.6, 3.3], [5, 1.05, 3.8], [6, 1.15, 4.6], [7, 1.1, 5.4], [8, 0.6, 5.9], [9, -0.1, 6.1], [10, -0.35, 6.4], [12, -0.45, 6.9], [14, -1.2, 7.05], [16, -2, 7.1], [18, -2.2, 7.25], [21, -1.2, 7.35], [24, 0.5, 7.35], [27, 1.7, 7.4], [30, 2, 7.6]]),
    recoilRecovery: 8,
    visual: { body: 'rifle', color: 0x5a5548, accent: 0x1e1e1e, length: 0.922 },
    sound: { pitch: 1.05, body: 0.8, crack: 0.85, tail: 0.5 },
  }),
  W({
    id: 'ak',
    name: 'Ravager AR',
    blurb: 'Angreifer-Sturmgewehr. Ein Kopftreffer tötet auch mit Helm.',
    category: 'rifle',
    slot: 1,
    price: 2700,
    teams: [1],
    damage: 36,
    armorPen: 0.775,
    falloff: 0.98,
    range: 200,
    fireInterval: 0.1,
    auto: true,
    magSize: 30,
    reserve: 90,
    reloadTime: 1.95,
    reloadEmpty: 2.7,
    drawTime: 1.0,
    speedFactor: 0.86,
    penetration: 0.9,
    spread: { stand: 0.18, crouch: 0.12, move: 5.5, air: 9, perShot: 0.42, max: 3.6, recovery: 6.5 },
    // Haken: sieben Schuss steil hoch, dann ein harter Haken nach rechts und der lange Weg zurück
    pattern: spray(30, [[1, -0.1, 0.78], [2, 0, 1.95], [3, 0.15, 3.35], [4, 0.1, 4.75], [5, -0.2, 5.95], [6, -0.5, 6.95], [7, -0.5, 7.7], [8, 0.05, 8.2], [9, 0.95, 8.4], [10, 1.85, 8.5], [12, 2.8, 8.6], [14, 3, 8.9], [16, 2.4, 9.1], [18, 1.1, 9.1], [20, -0.5, 9.1], [22, -1.9, 9.2], [24, -2.7, 9.3], [26, -2.7, 9.4], [28, -1.9, 9.5], [30, -0.8, 9.6]]),
    recoilRecovery: 7.5,
    visual: { body: 'rifle', color: 0x3b3126, accent: 0x9a6b3a, length: 0.861 },
    sound: { pitch: 0.85, body: 1.0, crack: 1.0, tail: 0.65 },
  }),
  W({
    id: 'm4',
    name: 'Sentinel M7',
    blurb: 'Verteidiger-Sturmgewehr. Präziser und leiser, etwas weniger Schaden.',
    category: 'rifle',
    slot: 1,
    price: 2900,
    teams: [2],
    damage: 32,
    armorPen: 0.7,
    falloff: 0.97,
    range: 200,
    fireInterval: 0.09,
    auto: true,
    magSize: 30,
    reserve: 90,
    reloadTime: 2.1,
    reloadEmpty: 2.3,
    drawTime: 1.0,
    speedFactor: 0.88,
    penetration: 0.8,
    spread: { stand: 0.15, crouch: 0.1, move: 5.2, air: 9, perShot: 0.36, max: 3.2, recovery: 7 },
    // Welle: gleichmäßiges S, das langsam breiter wird
    pattern: spray(30, [[1, 0.1, 0.6], [2, 0.25, 1.4], [3, 0.2, 2.45], [4, -0.05, 3.5], [5, -0.4, 4.5], [6, -0.6, 5.3], [7, -0.45, 5.95], [8, 0.05, 6.4], [9, 0.7, 6.7], [10, 1.25, 6.9], [12, 1.8, 7.1], [14, 1.45, 7.3], [16, 0.4, 7.4], [18, -0.9, 7.45], [20, -1.75, 7.5], [22, -1.95, 7.6], [24, -1.3, 7.65], [26, -0.1, 7.7], [28, 1, 7.75], [30, 1.6, 7.8]]),
    recoilRecovery: 8,
    visual: { body: 'rifle', color: 0x2b2e33, accent: 0x4b5a3a, length: 0.788 },
    sound: { pitch: 1.0, body: 0.85, crack: 0.9, tail: 0.55 },
  }),
  // ---------------- Präzision ----------------
  W({
    id: 'scout',
    name: 'Swift Scout',
    blurb: 'Leichtes Scharfschützengewehr. Beweglich, Kopftreffer entscheidend.',
    category: 'sniper',
    slot: 1,
    price: 1700,
    damage: 88,
    armorPen: 0.85,
    falloff: 0.98,
    range: 350,
    fireInterval: 1.15,
    auto: false,
    magSize: 10,
    reserve: 90,
    reloadTime: 2.9,
    drawTime: 1.1,
    speedFactor: 0.92,
    penetration: 1.5,
    spread: { stand: 2.8, crouch: 2.4, move: 6, air: 4, perShot: 0, max: 8, recovery: 4 },
    pattern: pattern(10, 2.5, 1, 0.3, 2, 0),
    recoilRecovery: 5.5,
    zoom: [0.35, 0.15],
    zoomSpread: 0.03,
    visual: { body: 'sniper', color: 0x4b5257, accent: 0x2c2c2c, length: 0.952 },
    sound: { pitch: 0.7, body: 1.1, crack: 1.3, tail: 0.9 },
  }),
  W({
    id: 'awm',
    name: 'Longbow .338',
    blurb: 'Repetier-Scharfschützengewehr. Körpertreffer tödlich, nur im Zoom präzise.',
    category: 'sniper',
    slot: 1,
    price: 4750,
    killReward: 100,
    damage: 115,
    armorPen: 0.97,
    falloff: 0.99,
    range: 400,
    fireInterval: 1.45,
    auto: false,
    magSize: 5,
    reserve: 30,
    reloadTime: 3.5,
    drawTime: 1.0,
    speedFactor: 0.78,
    penetration: 2.2,
    spread: { stand: 4.5, crouch: 4, move: 10, air: 16, perShot: 0, max: 16, recovery: 3 },
    pattern: pattern(5, 3.5, 1, 0.4, 2, 0),
    recoilRecovery: 5,
    zoom: [0.4, 0.15],
    zoomSpread: 0.02,
    visual: { body: 'sniper', color: 0x3b4532, accent: 0x1b1d1a, length: 1.197 },
    sound: { pitch: 0.55, body: 1.4, crack: 1.4, tail: 1.2 },
  }),
  // ---------------- Messer ----------------
  W({
    id: 'knife',
    name: 'Kampfmesser',
    blurb: 'Nahkampf. Linksklick: Schnitt, Rechtsklick: Stich.',
    category: 'knife',
    slot: 3,
    price: 0,
    killReward: 1500,
    damage: 40,
    armorPen: 0.85,
    falloff: 1,
    range: 1.9,
    fireInterval: 0.45,
    auto: true,
    magSize: 0,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.4,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    visual: { body: 'knife', color: 0x9aa0a6, accent: 0x202020, length: 0.268 },
    sound: { pitch: 1.6, body: 0.2, crack: 0.2, tail: 0.1 },
  }),
  W({
    id: 'claws',
    name: 'Klauen',
    blurb: 'Zombie-Nahkampf. Ein Treffer infiziert Überlebende.',
    category: 'knife',
    slot: 3,
    price: 0,
    teams: [],
    damage: 34,
    armorPen: 1,
    falloff: 1,
    range: 2.1,
    fireInterval: 0.55,
    auto: true,
    magSize: 0,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.3,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    visual: { body: 'knife', color: 0x5a6b3a, accent: 0x2a1a1a, length: 0.3 },
    sound: { pitch: 0.5, body: 0.6, crack: 0.2, tail: 0.3 },
  }),
  // ---------------- Granaten ----------------
  W({
    id: 'frag',
    name: 'Splittergranate',
    blurb: 'Explosiver Flächenschaden. Wird durch Wände blockiert.',
    category: 'grenade',
    slot: 4,
    price: 300,
    damage: 98,
    armorPen: 0.6,
    falloff: 1,
    range: 7.5,
    fireInterval: 0.9,
    auto: false,
    magSize: 1,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.5,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    grenade: 'frag',
    visual: { body: 'grenade', color: 0x3d4a2f, accent: 0x999999, length: 0.1 },
    sound: { pitch: 1, body: 1, crack: 1, tail: 1 },
  }),
  W({
    id: 'flash',
    name: 'Blendgranate',
    blurb: 'Blendet alle, die in Richtung der Explosion blicken.',
    category: 'grenade',
    slot: 4,
    price: 200,
    damage: 0,
    armorPen: 0,
    falloff: 1,
    range: 30,
    fireInterval: 0.9,
    auto: false,
    magSize: 1,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.5,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    grenade: 'flash',
    visual: { body: 'grenade', color: 0x8a8f96, accent: 0xdddddd, length: 0.1 },
    sound: { pitch: 1, body: 1, crack: 1, tail: 1 },
  }),
  W({
    id: 'smoke',
    name: 'Rauchgranate',
    blurb: 'Blockiert 18 Sekunden lang die Sicht.',
    category: 'grenade',
    slot: 4,
    price: 300,
    damage: 0,
    armorPen: 0,
    falloff: 1,
    range: 4.2,
    fireInterval: 0.9,
    auto: false,
    magSize: 1,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.5,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    grenade: 'smoke',
    visual: { body: 'grenade', color: 0x5a6b7a, accent: 0xeeeeee, length: 0.1 },
    sound: { pitch: 1, body: 1, crack: 1, tail: 1 },
  }),
  W({
    id: 'fire',
    name: 'Brandgranate',
    blurb: 'Setzt den Boden 7 Sekunden in Brand. Rauch löscht das Feuer.',
    category: 'grenade',
    slot: 4,
    price: 400,
    damage: 40,
    armorPen: 1,
    falloff: 1,
    range: 3,
    fireInterval: 0.9,
    auto: false,
    magSize: 1,
    reserve: 0,
    reloadTime: 0,
    drawTime: 0.5,
    speedFactor: 1,
    penetration: 0,
    spread: { stand: 0, crouch: 0, move: 0, air: 0, perShot: 0, max: 0, recovery: 1 },
    pattern: [[0, 0]],
    recoilRecovery: 10,
    grenade: 'fire',
    visual: { body: 'grenade', color: 0x8c3b1e, accent: 0xffb070, length: 0.1 },
    sound: { pitch: 1, body: 1, crack: 1, tail: 1 },
  }),
];

export const WEAPON_BY_ID: Record<string, WeaponDef> = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export const WEAPON_INDEX: Record<string, number> = Object.fromEntries(WEAPONS.map((w, i) => [w.id, i]));
export const weaponByIndex = (i: number) => WEAPONS[i];

export const EQUIPMENT = {
  kevlar: { id: 'kevlar', name: 'Schutzweste', price: 650 },
  helmet: { id: 'helmet', name: 'Weste + Helm', price: 1000 },
  defuser: { id: 'defuser', name: 'Entschärfer-Set', price: 400 },
} as const;

export const GRENADE_RULES = {
  maxTotal: 4,
  maxPerKind: { frag: 1, flash: 2, smoke: 1, fire: 1 } as Record<GrenadeKind, number>,
  throwSpeed: 17,
  /** Rechtsklick: kurzer Unterhandwurf */
  lobSpeed: 8,
  gravity: 14,
  restitution: 0.42,
  friction: 0.6,
  radius: 0.07,
  /** Brandgranate: zündet beim ersten Bodenkontakt, spätestens nach dieser Zeit */
  fuse: { frag: 1.6, flash: 1.5, smoke: 1.5, fire: 2 } as Record<GrenadeKind, number>,
  smokeDuration: 18,
  flashMaxDuration: 4.5,
} as const;

/** Trefferzonen-Multiplikatoren */
export const HIT_MULT = { head: 4, chest: 1, stomach: 1.25, legs: 0.75 } as const;
export type HitRegion = keyof typeof HIT_MULT;

/** Klassen, wie sie Kaufmenü und Ausrüstung zeigen (Reihenfolge = Spalten); darin aufsteigend nach Preis */
export const WEAPON_CLASSES: readonly { name: string; cats: readonly WeaponCategory[] }[] = [
  { name: 'Pistolen', cats: ['pistol'] },
  { name: 'Maschinenpistolen', cats: ['smg'] },
  { name: 'Schwere Waffen', cats: ['shotgun', 'lmg'] },
  { name: 'Sturmgewehre', cats: ['rifle'] },
  { name: 'Präzision', cats: ['sniper'] },
];

/** Scharfschützengewehre (alle mit Zielfernrohr) zeigen aus der Hüfte kein Fadenkreuz: Gezielt wird nur durchs Fernrohr. */
export const hipCrosshair = (id: string) => WEAPON_BY_ID[id]?.category !== 'sniper';

/** Waffen, die es nicht mehr gibt → wer ihren Platz einnimmt (alte Spielstände: Lackierung, Abschüsse, Ausrüstung) */
export const RETIRED_WEAPONS: Readonly<Record<string, string>> = { magnum: 'harrier', marksman: 'scout' };
export const currentWeapon = (id: string) => RETIRED_WEAPONS[id] ?? id;

/** Default-Loadouts je Team (Rundenstart / Training). */
export const DEFAULT_PISTOL: Record<1 | 2, string> = { 1: 'p9', 2: 'p9' };
