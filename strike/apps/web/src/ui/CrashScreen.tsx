import { Component, useState, type ReactNode } from 'react';
import { reportError } from '../errors';
import { OFFLINE_ONLY } from '../offline';

export interface Crash {
  error: unknown;
  /** Der Fehler ging an den Server */
  sent: boolean;
  /** Der Browser hat der Seite die Grafikkarte entzogen */
  gpu?: boolean;
}

/** Statt eines eingefrorenen oder leeren Bildes: was passiert ist und wie es weitergeht */
export function CrashScreen({ crash, inMatch }: { crash: Crash; inMatch?: boolean }) {
  const [copied, setCopied] = useState(false);
  const e = crash.error instanceof Error ? crash.error : new Error(String(crash.error));
  const text = `PROJECT STRIKE – ${e.name}: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 12).join('\n')}`;
  return (
    <div className="fatal" data-testid="crash">
      <h2>{crash.gpu ? 'Die Grafikkarte hat das Spiel unterbrochen' : 'Das Spiel ist abgestürzt'}</h2>
      <p>{inMatch ? 'Lade die Seite neu – danach kommst du über das Menü zurück ins Match.' : 'Lade die Seite neu, dann geht es weiter.'}</p>
      {crash.gpu && <p className="hint">Passiert das öfter: Grafiktreiber aktualisieren, andere Spiele und Tabs schließen oder unter „Grafik“ ein niedrigeres Profil wählen.</p>}
      <div className="btn-row">
        <button className="btn primary" onClick={() => location.reload()} data-testid="crash-reload">
          Neu laden
        </button>
        <button className="btn ghost" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {})}>
          {copied ? 'Kopiert' : 'Fehlertext kopieren'}
        </button>
      </div>
      <p className="hint">
        {crash.sent ? 'Der Fehler wurde gemeldet, ohne deinen Namen und ohne dein Konto.' : OFFLINE_ONLY ? 'Diese Fassung meldet nichts von selbst. Mit dem kopierten Text lässt sich der Fehler finden.' : 'Der Fehler wurde nicht gemeldet.'}
      </p>
      <pre className="crash-text">
        {e.name}: {e.message}
      </pre>
    </div>
  );
}

/** Fängt Fehler der Oberfläche ab; ohne sie verschwände die ganze Seite */
export class ErrorBoundary extends Component<{ children: ReactNode }, { crash: Crash | null }> {
  override state = { crash: null as Crash | null };
  static getDerivedStateFromError(error: unknown) {
    return { crash: { error, sent: false } };
  }
  override componentDidCatch(error: unknown) {
    this.setState({ crash: { error, sent: reportError('anzeige', error) } });
  }
  override render() {
    return this.state.crash ? <CrashScreen crash={this.state.crash} /> : this.props.children;
  }
}
