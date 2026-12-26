import { useCallback, useEffect, useMemo, useState } from 'react';
import { REPORT_REASONS } from '@strike/shared';
import { adminApi, type AdminReport, type CalibrationRow, type ReportStatus, type SeasonInfo } from '../../net/api';
import { Button, Panel, Spinner } from '../common';
import { AdminOps } from './AdminOps';
import type { Nav } from '../App';
import { OFFLINE_ONLY } from '../../offline';

const KEY = 'strike.admin.v1';
const REASON: Record<AdminReport['reason'], string> = { ...REPORT_REASONS, auto_aim: 'Automatik: Aim-Analyse' };
const STATUS: Record<ReportStatus, string> = { open: 'offen', confirmed: 'bestätigt', dismissed: 'verworfen' };
const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)} %`);
const when = (t: number) => new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

type Penalty = { until: number; reason: string; count: number } | null;

/**
 * Prüf-Oberfläche für Meldungen (Spieler-Meldungen und automatische Meldungen der Aim-Analyse).
 * Erreichbar über …/#admin, funktioniert nur mit gesetztem ADMIN_TOKEN am Server.
 * Es wird niemand automatisch gesperrt – Sperren setzt hier ein Mensch nach Prüfung.
 */
export function AdminScreen({ nav }: { nav: Nav }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY) ?? '');
  const [input, setInput] = useState('');
  const [tab, setTab] = useState<ReportStatus | 'all' | 'calibration' | 'season' | 'accounts' | 'ops'>('open');
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [penalties, setPenalties] = useState<Record<string, Penalty>>({});
  const [chatBans, setChatBans] = useState<Record<string, number>>({});
  const [flagScore, setFlagScore] = useState(60);
  const [cal, setCal] = useState<{ confirmed: number; dismissed: number; table: CalibrationRow[] } | null>(null);
  const [season, setSeason] = useState<{ season: SeasonInfo; activeRanked: number; keep: number } | null>(null);
  const [seasonName, setSeasonName] = useState('');
  const [confirmRoll, setConfirmRoll] = useState(false);
  const [rollMsg, setRollMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      if (tab === 'calibration') setCal(await adminApi.calibration(token));
      else if (tab === 'season') setSeason(await adminApi.season(token));
      else if (tab !== 'accounts' && tab !== 'ops') {
        const r = await adminApi.reports(token, tab === 'all' ? undefined : tab);
        setReports(r.reports);
        setPenalties(r.penalties);
        setChatBans(r.chatBans);
        setFlagScore(r.flagScore);
      }
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      if (/berechtigt/.test(msg)) {
        sessionStorage.removeItem(KEY);
        setToken('');
      }
    } finally {
      setBusy(false);
    }
  }, [token, tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const m = new Map<string, AdminReport[]>();
    for (const r of reports ?? []) {
      const k = r.targetId ?? `name:${r.targetName}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push(r);
    }
    return [...m.entries()]
      .map(([k, rs]) => ({ key: k, targetId: rs[0].targetId, name: rs[0].targetName, rs, maxScore: Math.max(-1, ...rs.map((r) => r.metrics?.score ?? -1)) }))
      .sort((a, b) => b.maxScore - a.maxScore || b.rs.length - a.rs.length);
  }, [reports]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNotes({});
      await load();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (OFFLINE_ONLY)
    return (
      <Panel title="Meldungen prüfen" onBack={() => nav.go('menu')}>
        <p className="muted">Die Prüf-Oberfläche braucht einen Gameserver mit gesetztem ADMIN_TOKEN – in der Offline-Testversion gibt es keine Meldungen.</p>
      </Panel>
    );

  if (!token)
    return (
      <Panel title="Meldungen prüfen" onBack={() => nav.go('menu')}>
        <form
          className="admin-login"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim().length < 24) return setError('Das Betreiber-Token hat mindestens 24 Zeichen.');
            sessionStorage.setItem(KEY, input.trim());
            setToken(input.trim());
            setInput('');
          }}
        >
          <p className="muted">Nur für Betreiber. Das Token ist der Wert von ADMIN_TOKEN am Server; es wird nur in diesem Browser-Tab gehalten.</p>
          <input type="password" autoComplete="off" placeholder="Betreiber-Token" value={input} onChange={(e) => setInput(e.target.value)} data-testid="admin-token" />
          <Button kind="primary" type="submit" testId="admin-login">
            Anmelden
          </Button>
          {error && <p className="error">{error}</p>}
        </form>
      </Panel>
    );

  return (
    <Panel
      title="Meldungen prüfen"
      onBack={() => nav.go('menu')}
      wide
      actions={
        <Button
          kind="ghost"
          onClick={() => {
            sessionStorage.removeItem(KEY);
            setToken('');
            setReports(null);
          }}
        >
          Abmelden
        </Button>
      }
    >
      <div className="tabs admin-tabs">
        {(['open', 'confirmed', 'dismissed', 'all', 'calibration', 'season', 'accounts', 'ops'] as const).map((t) => (
          <button
            key={t}
            className={tab === t ? 'active' : ''}
            onClick={() => {
              setTab(t);
              setOpen(null);
            }}
            data-testid={`admin-tab-${t}`}
          >
            {t === 'all' ? 'alle' : t === 'calibration' ? 'Kalibrierung' : t === 'season' ? 'Saison' : t === 'accounts' ? 'Konten' : t === 'ops' ? 'Betrieb' : STATUS[t]}
          </button>
        ))}
        <Button kind="ghost" onClick={() => void load()} disabled={busy}>
          Aktualisieren
        </Button>
      </div>
      {error && <p className="error">{error}</p>}
      {busy && !reports && !cal && !season && <Spinner />}

      {tab === 'accounts' && <Accounts token={token} />}
      {tab === 'ops' && <AdminOps token={token} />}
      {tab === 'season' && season && (
        <div className="admin-season" data-testid="admin-season">
          <p>
            Aktuell: <b data-testid="admin-season-name">{season.season.name}</b> (Nr. {season.season.id}, seit {new Date(season.season.startedAt).toLocaleString('de-DE')})
          </p>
          <p className="muted">
            Der Saisonwechsel archiviert für jedes registrierte Konto mit Ranked-Matches den Endrang, setzt die Wertung auf 1000 + (Wertung − 1000) × {season.keep} zurück und
            verlangt wieder Platzierungsspiele. Er lässt sich nicht rückgängig machen.
          </p>
          {season.activeRanked > 0 && <p className="warn">{season.activeRanked} Spieler sind gerade in Ranked-Matches. Deren Ergebnis würde schon in die neue Saison gebucht.</p>}
          <div className="row">
            <input placeholder={`Saison ${season.season.id + 1}`} value={seasonName} maxLength={40} onChange={(e) => setSeasonName(e.target.value)} data-testid="admin-season-input" />
            {!confirmRoll ? (
              <Button kind="ghost" onClick={() => setConfirmRoll(true)} testId="admin-season-rollover">
                Saison beenden …
              </Button>
            ) : (
              <>
                <Button
                  kind="danger"
                  disabled={busy}
                  testId="admin-season-confirm"
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const r = await adminApi.rollover(token, seasonName.trim() || undefined, season.activeRanked > 0);
                      setRollMsg(`${r.from.name} beendet, ${r.archived} Endränge archiviert. Neu: ${r.to.name}.`);
                      setSeasonName('');
                      setConfirmRoll(false);
                      setSeason(await adminApi.season(token));
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Wirklich beenden
                </Button>
                <Button kind="ghost" onClick={() => setConfirmRoll(false)}>
                  Abbrechen
                </Button>
              </>
            )}
          </div>
          {rollMsg && <p data-testid="admin-season-msg">{rollMsg}</p>}
        </div>
      )}

      {tab === 'calibration' && cal && (
        <div className="admin-cal" data-testid="admin-calibration">
          <p className="muted">
            Grundlage: {cal.confirmed} bestätigte und {cal.dismissed} verworfene Aim-Meldungen mit Verdachtswert. Die Tabelle zeigt für jede Schwelle, wie viele davon gemeldet worden wären. Aktuelle
            Meldeschwelle: {flagScore}. Erst mit vielen geprüften Fällen beider Art aussagekräftig – die Schwelle wird im Servercode (AIM.flagScore) geändert.
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Schwelle</th>
                <th>erkannt</th>
                <th>Fehlalarme</th>
                <th>übersehen</th>
                <th>Genauigkeit</th>
                <th>Erkennungsrate</th>
              </tr>
            </thead>
            <tbody>
              {cal.table.map((r) => (
                <tr key={r.threshold} className={r.threshold === flagScore ? 'current' : ''}>
                  <td>{r.threshold}</td>
                  <td>{r.hits}</td>
                  <td>{r.falseAlarms}</td>
                  <td>{r.missed}</td>
                  <td>{pct(r.precision)}</td>
                  <td>{pct(r.recall)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab !== 'calibration' && tab !== 'season' && tab !== 'accounts' && tab !== 'ops' && reports && (
        <div className="admin-list" data-testid="admin-reports">
          {groups.length === 0 && <p className="empty">Keine Meldungen in dieser Ansicht.</p>}
          {groups.map((g) => {
            const pen = g.targetId ? penalties[g.targetId] : null;
            const active = pen && pen.until > Date.now();
            const silent = g.targetId ? (chatBans[g.targetId] ?? 0) : 0;
            const latest = g.rs.find((r) => r.metrics?.score !== undefined)?.metrics;
            return (
              <div key={g.key} className="admin-group" data-testid="admin-group">
                <div className="admin-head" onClick={() => setOpen(open === g.key ? null : g.key)}>
                  <strong>{g.name}</strong>
                  <span>{g.rs.length} Meldung{g.rs.length === 1 ? '' : 'en'}</span>
                  <span className={g.maxScore >= flagScore ? 'warn' : ''}>{g.maxScore >= 0 ? `Verdachtswert max. ${g.maxScore}` : 'ohne Aim-Daten'}</span>
                  {latest && (
                    <span className="muted">
                      Kills {latest.kills ?? '–'} · Kopf {pct(latest.hsRate)} · Reaktion {latest.reactionMedianMs ?? '–'} ms · Snap {pct(latest.snapRate)} · blind {pct(latest.blindRate)}
                    </span>
                  )}
                  {active && <span className="warn">Ranked gesperrt bis {when(pen!.until)}</span>}
                  {silent > 0 && <span className="warn">Chat gesperrt bis {when(silent)}</span>}
                </div>
                {open === g.key && (
                  <div className="admin-body">
                    {g.targetId ? (
                      <>
                        <div className="admin-actions">
                          <span>Ranked-Sperre:</span>
                          <Button kind="danger" disabled={busy} onClick={() => void act(() => adminApi.penalty(token, g.targetId!, 24, 'Nach Prüfung einer Meldung gesperrt (24 h)'))}>
                            24 h
                          </Button>
                          <Button kind="danger" disabled={busy} onClick={() => void act(() => adminApi.penalty(token, g.targetId!, 24 * 7, 'Nach Prüfung einer Meldung gesperrt (7 Tage)'))}>
                            7 Tage
                          </Button>
                          {active && (
                            <Button kind="ghost" disabled={busy} onClick={() => void act(() => adminApi.penalty(token, g.targetId!, 0, 'Sperre aufgehoben'))}>
                              Aufheben
                            </Button>
                          )}
                        </div>
                        <div className="admin-actions">
                          <span>Chat und Name:</span>
                          <Button kind="danger" disabled={busy} testId="admin-chat-24" onClick={() => void act(() => adminApi.chatBan(token, g.targetId!, 24))}>
                            Chat 24 h sperren
                          </Button>
                          <Button kind="danger" disabled={busy} onClick={() => void act(() => adminApi.chatBan(token, g.targetId!, 24 * 30))}>
                            30 Tage
                          </Button>
                          {silent > 0 && (
                            <Button kind="ghost" disabled={busy} testId="admin-chat-free" onClick={() => void act(() => adminApi.chatBan(token, g.targetId!, 0))}>
                              Chat freigeben
                            </Button>
                          )}
                          <Button
                            kind="danger"
                            disabled={busy}
                            testId="admin-rename"
                            onClick={() => confirm(`Namen „${g.name}“ durch „Spieler…“ mit Zufallszahl ersetzen? Anmelden kann sich die Person auch mit dem alten Namen.`) && void act(() => adminApi.rename(token, g.targetId!))}
                          >
                            Namen ersetzen
                          </Button>
                        </div>
                      </>
                    ) : (
                      <p className="muted">Konto nicht mehr vorhanden – keine Sperre möglich.</p>
                    )}
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Zeit</th>
                          <th>Grund</th>
                          <th>von</th>
                          <th>Wert / Chat</th>
                          <th>Status</th>
                          <th>Notiz / Prüfung</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.rs.map((r) => (
                          <tr key={r.id}>
                            <td title={r.matchId}>{when(r.at)}</td>
                            <td>{REASON[r.reason] ?? r.reason}</td>
                            <td>{r.auto ? 'Automatik' : r.reporterId ? 'Spieler' : '–'}</td>
                            <td>
                              {r.metrics?.chat?.map((c, i) => (
                                <div key={i} className="admin-chat" title={when(c.at)}>
                                  {c.team && <span className="muted">(Team) </span>}
                                  {c.text}
                                </div>
                              )) ??
                                r.metrics?.score ??
                                '–'}
                            </td>
                            <td>{STATUS[r.status]}</td>
                            <td className="admin-review">
                              <input placeholder={r.note ?? 'Notiz'} value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} maxLength={500} />
                              {r.status !== 'confirmed' && (
                                <Button kind="danger" disabled={busy} testId="admin-confirm" onClick={() => void act(() => adminApi.review(token, r.id, 'confirmed', notes[r.id] || r.note))}>
                                  Bestätigen
                                </Button>
                              )}
                              {r.status !== 'dismissed' && (
                                <Button kind="ghost" disabled={busy} testId="admin-dismiss" onClick={() => void act(() => adminApi.review(token, r.id, 'dismissed', notes[r.id] || r.note))}>
                                  Verwerfen
                                </Button>
                              )}
                              {r.status !== 'open' && (
                                <Button kind="ghost" disabled={busy} onClick={() => void act(() => adminApi.review(token, r.id, 'open', null))}>
                                  Wieder öffnen
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

/** Hilfe für Spieler, die sich beim Betreiber melden: neuer Wiederherstellungscode oder Konto löschen */
function Accounts({ token }: { token: string }) {
  const [name, setName] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    setSure(false);
    try {
      setMsg({ text: await f() });
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };
  const ready = !busy && name.trim().length > 0;
  return (
    <div className="admin-season" data-testid="admin-accounts">
      <p className="muted">
        Für Spieler, die sich bei dir melden. Prüfe zuerst, ob das Konto wirklich dieser Person gehört, zum Beispiel über Einzelheiten aus dem Match-Verlauf: Mit dem Code kann
        man ein neues Passwort setzen.
      </p>
      <input
        placeholder="Spielername"
        value={name}
        maxLength={16}
        onChange={(e) => {
          setName(e.target.value);
          setSure(false);
        }}
        data-testid="admin-account-name"
      />
      <div className="btn-row">
        <Button disabled={!ready} testId="admin-account-recovery" onClick={() => void run(async () => adminApi.newRecovery(token, name).then((r) => `Neuer Wiederherstellungscode für ${r.name}: ${r.recovery}`))}>
          Neuen Wiederherstellungscode erzeugen
        </Button>
        <Button
          kind="danger"
          disabled={!ready}
          testId="admin-account-delete"
          onClick={() => (sure ? void run(async () => adminApi.deleteAccount(token, name).then((r) => `Konto ${r.name} gelöscht.`)) : setSure(true))}
        >
          {sure ? `„${name.trim()}“ wirklich endgültig löschen` : 'Konto löschen …'}
        </Button>
      </div>
      {msg && (
        <p className={msg.error ? 'error' : ''} data-testid="admin-account-msg">
          {msg.text}
        </p>
      )}
    </div>
  );
}
