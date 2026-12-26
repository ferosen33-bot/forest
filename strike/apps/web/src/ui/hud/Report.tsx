import { useState } from 'react';
import { REPORT_REASONS, type ReportReasonId } from '@strike/shared';
import type { Game } from '../../game/Game';

/** Spieler melden: erst „Melden“, dann der Grund. `sent` hält fest, wer schon gemeldet ist. */
export function ReportButton({ game, pid, sent, onSent }: { game: Game; pid: number; sent: boolean; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  if (sent) return <span className="muted small">gemeldet</span>;
  if (!open)
    return (
      <button className="btn ghost small" data-testid={`report-${pid}`} onClick={() => setOpen(true)} title="Spieler melden">
        Melden
      </button>
    );
  return (
    <span className="report-pick" data-testid="report-pick">
      {(Object.keys(REPORT_REASONS) as ReportReasonId[]).map((k) => (
        <button
          key={k}
          className="btn ghost small"
          onClick={() => {
            game.report(pid, k);
            onSent();
          }}
        >
          {REPORT_REASONS[k]}
        </button>
      ))}
      <button className="btn ghost small" onClick={() => setOpen(false)}>
        ✕
      </button>
    </span>
  );
}
