import { useState } from 'react';
import { account, useAccount } from './account';
import { Button } from './common';

/** Zeigt einen neuen Wiederherstellungscode. Er ist nur jetzt zu sehen, deshalb schließt nur der Knopf das Fenster. */
export function RecoveryDialog() {
  const { recovery } = useAccount();
  const [copied, setCopied] = useState(false);
  if (!recovery) return null;
  const copy = () =>
    navigator.clipboard.writeText(recovery.code).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <div className="dialog-back">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="recovery-title" data-testid="recovery-dialog">
        <h2 id="recovery-title">Dein Wiederherstellungscode</h2>
        <p>
          Schreib dir diesen Code auf. Wenn du dein Passwort vergisst, kannst du damit für „{recovery.name}“ ein neues setzen. Er wird <b>nur jetzt</b> angezeigt.
        </p>
        <code className="recovery-code" data-testid="recovery-code">
          {recovery.code}
        </code>
        <p className="hint">Wir speichern keine E-Mail-Adresse. Ohne Passwort und ohne Code ist das Konto verloren. Gib den Code niemandem.</p>
        <div className="btn-row">
          <Button onClick={() => void copy()}>{copied ? 'Kopiert' : 'Kopieren'}</Button>
          <Button
            kind="primary"
            testId="recovery-done"
            onClick={() => {
              setCopied(false);
              account.recoverySeen();
            }}
          >
            Ich habe ihn aufgeschrieben
          </Button>
        </div>
      </div>
    </div>
  );
}
