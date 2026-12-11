// Rechnungen zwischen Spielern: Sanitäter, Mechaniker, Taxifahrer – oder wer sonst etwas verkauft.
// Im Netz ist eine Rechnung eine Zahl (Betrag × 16 + Grund), offene Rechnungen liegen im Handy.

export const BILL_REASONS = ['Reparatur', 'Behandlung', 'Taxifahrt', 'Abschleppen', 'Service', 'Miete', 'Schulden', 'Ware'] as const;
export const BILL_AMOUNTS = [25, 50, 100, 250, 500, 1000, 2500] as const;
export const MAX_BILL = 5000;
export const MAX_OPEN_BILLS = 10;

export interface Bill {
  /** Peer-ID und Name des Ausstellers */
  from: string;
  name: string;
  amount: number;
  reason: string;
  at: number;
}

export function encodeBill(amount: number, reason: number): number {
  return Math.round(amount) * 16 + (reason & 15);
}

export function decodeBill(n: number): { amount: number; reason: string } | null {
  if (!Number.isInteger(n) || n < 16) return null;
  const amount = Math.floor(n / 16);
  const reason = BILL_REASONS[n % 16];
  if (!reason || amount < 1 || amount > MAX_BILL) return null;
  return { amount, reason };
}
