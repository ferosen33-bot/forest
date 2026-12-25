/**
 * Zentrale Spielkonfiguration. Alle Werte, die Gameplay, Netcode oder Balancing beeinflussen,
 * stehen hier oder in den Content-Dateien (weapons.ts, maps/*). Server und Client lesen dieselben Werte.
 */
export const GAME = {
  /** Arbeitsname – überall im UI aus dieser Konstante gelesen. */
  name: 'PROJECT STRIKE',
  shortName: 'STRIKE',
  version: '0.1.0',
  /** Feste Simulationsrate (Server und Client-Prediction). */
  tickRate: 64,
  /** Snapshots pro Sekunde an die Clients (jeder 2. Tick). */
  snapshotEvery: 2,
  /** Maximale Rückspulzeit der Lag Compensation in Sekunden: deckt rund 150 ms Ping samt Puffer ab (test/netsim.ts). */
  maxRewind: 0.3,
  /**
   * Wie viele Eingaben ein Client nach einer Stockung auf einmal nachholen darf (250 ms). Auf Dauer gilt immer eine
   * Eingabe je Tick; wer schneller sendet, gewinnt nichts.
   */
  maxCmdBurst: 16,
  /** So viele Eingaben dürfen danach noch warten. Mehr würde die Verzögerung nach jeder Stockung dauerhaft erhöhen. */
  cmdBacklog: 2,
  /** Spieler pro Team in den 5v5-Modi. */
  teamSize: 5,
} as const;

export const TICK_DT = 1 / GAME.tickRate;

/**
 * Movement-Parameter (Einheiten: Meter, Sekunden). Eigene Abstimmung, angelehnt an
 * taktische Shooter: hohe Bodenreibung, schnelles Counter-Strafing, stark begrenzte Luftkontrolle.
 */
export const MOVEMENT = {
  gravity: 20.0,
  jumpVelocity: 6.35,
  /** Basisgeschwindigkeit ohne Waffe; Waffen skalieren sie über maxSpeed. */
  runSpeed: 6.2,
  walkFactor: 0.52,
  crouchFactor: 0.34,
  groundAccel: 5.5,
  airAccel: 12.0,
  /**
   * Maximale „Wunschgeschwindigkeit“ in der Luft (wie sv_air_max_wishspeed): Richtung lässt sich durch Strafen und
   * Mausbewegung ändern (Air-Strafing), Tempo nur wenig gewinnen.
   */
  airWishCap: 0.75,
  /** Absprung-Grenze gegen Bunnyhop-Ketten (wie sv_enablebunnyhopping 0): höchstens 1,1 × Laufgeschwindigkeit. */
  bhopCap: 1.1,
  friction: 5.2,
  /** Unterhalb dieser Geschwindigkeit greift die Reibung mit diesem Minimalwert (schnelles Stoppen). */
  stopSpeed: 1.9,
  /**
   * Ausdauer („Stamina“, 0..1): Sprung und Landung ermüden. Ermüdung bremst am Boden, senkt den nächsten Sprung
   * und macht Waffen nach der Landung kurz ungenau. Erholt sich mit `staminaRecovery` pro Sekunde.
   */
  staminaJumpCost: 0.25,
  staminaLandCost: 0.2,
  /** zusätzliche Ermüdung je m/s Aufprallgeschwindigkeit über 5 m/s (tiefe Stürze) */
  staminaLandPerMs: 0.03,
  staminaRecovery: 0.7,
  /** Höchstgeschwindigkeit am Boden × (1 − staminaSlow · Ermüdung) */
  staminaSlow: 1,
  /** Sprung bei voller Ermüdung um diesen Anteil niedriger */
  jumpFatigue: 0.28,
  /** Treffer verlangsamen („Tagging“): Mindestfaktor der Laufgeschwindigkeit, Erholung pro Sekunde */
  tagMin: 0.45,
  tagPerDamage: 0.012,
  tagRecovery: 0.6,
  /** Ducken: Geschwindigkeit sinkt mit jedem Druck (Duck-Spam), erholt sich pro Sekunde */
  duckSpamCost: 2,
  duckSpeedMin: 1.5,
  duckSpeedRecovery: 3,
  stepHeight: 0.46,
  hullRadius: 0.32,
  standHeight: 1.8,
  crouchHeight: 1.3,
  standEye: 1.64,
  crouchEye: 1.18,
  /** Zeit (s) für volles Ducken / Aufstehen. */
  duckTime: 0.12,
  maxFallSpeed: 40,
  /** Harte serverseitige Obergrenze der horizontalen Geschwindigkeit (Plausibilitätsprüfung). */
  hardSpeedCap: 9.5,
  /** Fallschaden ab dieser Aufprallgeschwindigkeit. */
  fallDamageSpeed: 11.5,
  fallDamagePerMs: 9,
} as const;

export type MovementParams = typeof MOVEMENT;

/** Wirtschaft des Bombenmodus (alle Werte serverseitig). */
export const ECONOMY = {
  startMoney: 800,
  maxMoney: 16000,
  winReward: 3250,
  bombWinReward: 3500,
  /** Niederlagen-Staffel: 1. Niederlage, 2., 3., 4., 5+. */
  lossStreak: [1400, 1900, 2400, 2900, 3400],
  plantReward: 300,
  defuseReward: 300,
  /** Bonus für das Team, wenn die Bombe gelegt wurde, die Runde aber verloren ging. */
  plantedLossBonus: 600,
  teamKillPenalty: 300,
  /** Für jeden ausgeschalteten Angreifer bekommt jeder Verteidiger so viel: ihr Gewehr kostet mehr und bei verlorener Runde ist meist alles weg */
  defenderKillBonus: 50,
} as const;

export const ROUND = {
  warmupTime: 20,
  freezeTime: 12,
  buyTime: 20,
  roundTime: 115,
  bombTimer: 40,
  plantTime: 3.2,
  defuseTime: 10,
  defuseTimeKit: 5,
  roundEndTime: 6,
  halftimeTime: 10,
  /** Gewinnrunden (MR12 → 13 Runden zum Sieg, Halbzeit nach 12). */
  roundsPerHalf: 12,
  roundsToWin: 13,
  /** Verlängerung bei Gleichstand (nur Ranked): je 2 × overtimeRounds Runden, Startgeld overtimeMoney. */
  overtime: false,
  overtimeRounds: 3,
  overtimeMoney: 12500,
  /** Taktische Auszeiten je Team (nur Ranked) und ihre Dauer in Sekunden */
  timeouts: 2,
  timeoutTime: 30,
  /** Höchstens so viele Verlängerungen – danach endet das Match unentschieden. */
  overtimeMax: 2,
} as const;

export type RoundConfig = { -readonly [K in keyof typeof ROUND]: (typeof ROUND)[K] extends boolean ? boolean : number };

export const ZOMBIE = {
  infectCountdown: 20,
  roundTime: 420,
  motherZombieRatio: 0.14,
  humanHealth: 100,
  /** Spielerzombies (Infizierte) – Lebenspunkte skalieren mit Anzahl Menschen. */
  playerZombieHealth: 2000,
  playerZombieSpeedFactor: 1.08,
  /** Rückstoß von Treffern auf Spielerzombies – die wichtigste Verteidigung der Überlebenden */
  knockbackScale: 5,
  /** Verlangsamung getroffener Spielerzombies: je Schadenspunkt, Untergrenze */
  slowPerDamage: 0.004,
  slowMin: 0.45,
  maxNpc: 64,
  /** Schaden der NPC-Horde (Faktor auf ZOMBIE_TYPES.damage) */
  npcDamageScale: 0.7,
  /** Sprung der Spielerzombies (E): horizontale/vertikale Geschwindigkeit, Abklingzeit (Mutterzombie kürzer) */
  leapSpeed: 8.5,
  leapUp: 4.6,
  leapCooldown: 7,
  leapCooldownMother: 5,
  /** Letztes Gefecht: ab so vielen Überlebenden zu Rundenbeginn, Schadens-/Tempobonus, Lebenspunkte */
  lastStandMinHumans: 3,
  lastStandDamage: 1.4,
  lastStandSpeed: 1.1,
  lastStandHealth: 150,
  /** Starre der Mutterzombies nach dem Erwachen am Zombie-Spawn (s) */
  motherAwaken: 4,
  /** Verwandlungsstarre frisch Infizierter (s) */
  turnSeconds: 3.5,
  /** Westen-Konter: Rückstoß und Taumeln des Zombies, wenn die Weste eine Infektion abfängt */
  vestPush: 7,
  vestStagger: 0.6,
  /** Respawn-Verzögerung getöteter Zombie-Spieler (s) */
  respawnDelay: 4,
  /** Atempause nach gehaltenem Abschnitt: so lange keine neuen Horden-Zombies (s) */
  calmAfterHold: 10,
  /** Kleine Gruppen: feste Horde-Anteile × clamp(Startgröße / smallGroupFull, smallGroupMin, 1) */
  smallGroupFull: 8,
  smallGroupMin: 0.4,
  /** Checkpoint-Nachschub: Heilung */
  checkpointHeal: 30,
} as const;

/** Zufällige Runden-Mutationen im Zombie Escape (Runde 1 immer Standard). */
export const ZE_MUTATIONS = {
  none: { label: 'Standard', desc: 'Normale Horde' },
  sprinter: { label: 'Sprinter-Welle', desc: 'Die Horde besteht vor allem aus schnellen Sprintern' },
  giants: { label: 'Kolosse', desc: 'Weniger, aber deutlich zähere Zombies' },
  supply: { label: 'Nachschub', desc: 'Doppelte Munition und eine Blendgranate extra' },
  frenzy: { label: 'Raserei', desc: 'Infizierte sind schneller, halten aber weniger aus' },
  blackout: { label: 'Stromausfall', desc: 'Dichter Nebel – die Horde kommt aus dem Nichts' },
} as const;
export type ZeMutationId = keyof typeof ZE_MUTATIONS;
