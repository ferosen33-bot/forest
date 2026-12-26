/** Alle Tests aus server.test.ts noch einmal, diesmal laufen die Matches in zwei Arbeitsprozessen. */
(globalThis as { STRIKE_WORKERS?: number }).STRIKE_WORKERS = 2;
await import('./server.test');
export {};
