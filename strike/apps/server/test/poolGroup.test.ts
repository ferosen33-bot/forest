/** Alle Tests aus group.test.ts noch einmal, diesmal laufen die Matches in zwei Arbeitsprozessen. */
(globalThis as { STRIKE_WORKERS?: number }).STRIKE_WORKERS = 2;
await import('./group.test');
export {};
