import { useState, type ReactNode } from 'react';
import type { LegalInfo } from '../../net/api';
import { legalInfo, wipeDevice } from '../../legal';
import { OFFLINE_ONLY } from '../../offline';
import { Button, Panel, Spinner, useAsync } from '../common';

export type LegalPage = 'imprint' | 'privacy' | 'rules';
export const LEGAL_TITLE: Record<LegalPage, string> = { imprint: 'Impressum', privacy: 'Datenschutz', rules: 'Spielregeln' };
const PAGES = Object.keys(LEGAL_TITLE) as LegalPage[];

/** Verweise auf die drei Seiten; `open` entscheidet, wie sie gezeigt werden (Menü oder Starthinweis) */
export function LegalLinks({ open }: { open: (p: LegalPage) => void }) {
  return (
    <nav className="legal-links" aria-label="Rechtliches">
      {PAGES.map((p) => (
        <button key={p} type="button" className="link" onClick={() => open(p)} data-testid={`legal-${p}`}>
          {LEGAL_TITLE[p]}
        </button>
      ))}
    </nav>
  );
}

export function LegalScreen({ page, onBack }: { page: LegalPage; onBack: () => void }) {
  const info = useAsync(legalInfo, []);
  return (
    <Panel title={LEGAL_TITLE[page]} onBack={onBack}>
      <div className="legal-text" data-testid={`page-${page}`}>
        {page === 'rules' ? (
          <Rules info={info.data} />
        ) : info.data ? (
          page === 'imprint' ? (
            <Imprint info={info.data} />
          ) : (
            <Privacy info={info.data} />
          )
        ) : info.error ? (
          <p className="error">Die Angaben des Betreibers konnten nicht geladen werden: {info.error}</p>
        ) : (
          <Spinner />
        )}
      </div>
    </Panel>
  );
}

function Operator({ info }: { info: LegalInfo }) {
  const o = info.operator;
  if (!o)
    return (
      <p className="warn" data-testid="no-operator">
        {OFFLINE_ONLY
          ? 'Für diese Testversion ist kein Betreiber eingetragen. Sie ist nur zum Ausprobieren gedacht.'
          : 'Der Betreiber dieses Servers hat seine Angaben noch nicht eingetragen.'}
      </p>
    );
  return (
    <address>
      <b>{o.name}</b>
      {o.address.map((l) => (
        <span key={l}>{l}</span>
      ))}
      <span>
        E-Mail: <a href={`mailto:${o.email}`}>{o.email}</a>
      </span>
      {o.phone && <span>Telefon: {o.phone}</span>}
    </address>
  );
}

function Imprint({ info }: { info: LegalInfo }) {
  return (
    <>
      <h3>Angaben gemäß § 5 DDG</h3>
      <Operator info={info} />
      {info.operator && <p>Verantwortlich für den Inhalt: {info.operator.name}, Anschrift wie oben.</p>}
      <h3>Fremde Inhalte</h3>
      <p>Modelle, Texturen und Geräusche anderer Autoren stehen mit Namen und Lizenz unter „Credits“ im Hauptmenü.</p>
    </>
  );
}

function Rules({ info }: { info?: LegalInfo }) {
  return (
    <>
      <p>Damit das Spiel für alle fair bleibt, gilt online:</p>
      <ol>
        <li>
          <b>Keine Schummelprogramme.</b> Verboten sind Zielhilfen, Durch-die-Wand-Sehen, automatische Eingaben und das Ausnutzen von Fehlern, um sich einen
          Vorteil zu verschaffen.
        </li>
        <li>
          <b>Respekt.</b> Keine Beleidigungen, Drohungen, Hetze oder sexuellen Belästigungen – weder im Text- noch im Sprachchat noch im Spielernamen.
        </li>
        <li>
          <b>Niemanden nachahmen.</b> Gib dich nicht als andere Person oder als Betreiber aus. Namen, die wie Bots aussehen, sind gesperrt; echte Bots tragen immer
          „BOT“ im Namen.
        </li>
        <li>
          <b>Spielt zusammen.</b> Eigene Leute absichtlich verletzen, blockieren oder untätig herumstehen ist nicht erlaubt.
        </li>
        <li>
          <b>Bleib bis zum Ende.</b> Wer ein Ranked-Match verlässt, wird für Ranked gesperrt: beim ersten Mal 10 Minuten, danach 30 Minuten, 2 Stunden, 1 Tag und 7
          Tage. Auch wer gefundene Matches ablehnt, muss warten.
        </li>
        <li>
          <b>Keine privaten Daten.</b> Veröffentliche keine Adressen, Nummern oder Bilder anderer Leute. Gib dein Passwort und deinen Wiederherstellungscode niemandem.
        </li>
      </ol>
      <h3>Was bei Verstößen passiert</h3>
      <p>
        Beleidigende Wörter im Textchat werden automatisch durch „***“ ersetzt; beim dritten Mal ist dein Chat für dieses Match aus. In Online-Matches kannst du andere
        stummschalten oder melden: Esc drücken und den Namen suchen, nach dem Match auch in der Ergebnistabelle. Meldungen prüft ein Mensch. Er kann Text- und Sprachchat
        oder Ranked sperren, einen Namen ersetzen oder in schweren Fällen das Konto löschen. Eine Auswertung des Zielverhaltens legt auffällige Spieler automatisch zur Prüfung vor, sperrt aber niemanden selbst. Mitspieler können eine
        Person auch per Abstimmung aus dem Match entfernen.
      </p>
      <p className="hint">Kein Browserspiel kann Schummeln vollständig verhindern. Der Server prüft Bewegung, Schüsse und Treffer selbst; Meldungen helfen beim Rest.</p>
      {info?.operator && (
        <p>
          Fragen oder Einspruch gegen eine Sperre: <a href={`mailto:${info.operator.email}`}>{info.operator.email}</a>
        </p>
      )}
    </>
  );
}

function Wipe() {
  const [sure, setSure] = useState(false);
  return sure ? (
    <>
      <p>
        Einstellungen, Belohnungen und Kisten aus Offline-Spielen und Aufzeichnungen gehen verloren.
        {!OFFLINE_ONLY && ' Du wirst abgemeldet; ein Gastkonto ist danach nicht mehr erreichbar. Ein registriertes Konto bleibt auf dem Server (löschen im Profil).'}
      </p>
      <div className="btn-row">
        <Button kind="danger" onClick={() => void wipeDevice()} testId="wipe-confirm">
          Ja, alles auf diesem Gerät löschen
        </Button>
        <Button kind="ghost" onClick={() => setSure(false)}>
          Abbrechen
        </Button>
      </div>
    </>
  ) : (
    <Button kind="ghost" onClick={() => setSure(true)} testId="wipe">
      Daten auf diesem Gerät löschen …
    </Button>
  );
}

const Device = ({ children }: { children?: ReactNode }) => (
  <>
    <h3>Was auf deinem Gerät liegt</h3>
    <p>
      Das Spiel benutzt keine Cookies, keine Werbung und keine Besucherzählung. Es speichert in deinem Browser nur, was es zum Funktionieren braucht: Einstellungen und
      Spielername, Tastenbelegung, freigespielte Belohnungen und Kisten aus Offline-Spielen, eigene Wurfstellen, das letzte Ergebnis des Leistungstests, die Bestätigung des
      Starthinweises und höchstens 8 Aufzeichnungen deiner letzten Offline-Matches{children}. Diese Daten verlassen dein Gerät nicht von selbst.
    </p>
    <Wipe />
  </>
);

function Privacy({ info }: { info: LegalInfo }) {
  if (OFFLINE_ONLY)
    return (
      <>
        <h3>Verantwortlich</h3>
        <Operator info={info} />
        <h3>Kurz gesagt</h3>
        <p>Diese Fassung läuft vollständig in deinem Browser. Es gibt keine Konten, und das Spiel schickt nichts über dich an einen Spielserver.</p>
        <h3>Aufruf der Seite</h3>
        <p>
          Beim Laden überträgt dein Browser wie bei jeder Internetseite seine IP-Adresse an den Anbieter, bei dem die Seite liegt
          {info.hosting ? ` (${info.hosting})` : ''}. Dafür gilt dessen Datenschutzerklärung.
        </p>
        <h3>Mit Freunden spielen</h3>
        <p>
          Nur wenn du „Mit Freunden“ benutzt, gehen Spielername, Eingaben und Chatnachrichten über den Anbieter dieser Seite an die Mitspieler im selben Raum. Das Spiel
          speichert davon nur die Aufzeichnung des Matches auf dem Gerät des Gastgebers.
        </p>
        <Device />
      </>
    );
  const days = (n: number) => (n === 1 ? '1 Tag' : `${n} Tage`);
  return (
    <>
      <h3>Verantwortlich</h3>
      <Operator info={info} />
      <h3>Kurz gesagt</h3>
      <p>Wir speichern nur, was das Spiel braucht: einen selbst gewählten Namen, Matches und Wertung. Keine E-Mail-Adresse, kein echter Name, keine Weitergabe zu Werbezwecken.</p>

      <h3>Aufruf der Seite</h3>
      <p>
        Dein Browser überträgt seine IP-Adresse an den Server, sonst könnte er nicht antworten. Zum Schutz vor Missbrauch (zu viele Anfragen) behält das Spiel sie höchstens
        etwa 11 Minuten nach der letzten Anfrage im Arbeitsspeicher. Es führt keine Zugriffsliste; bei einem technischen Fehler kann eine Adresse im Fehlerprotokoll stehen.
        {info.hosting && ` Der Server steht bei ${info.hosting}; dieser Anbieter verarbeitet die Daten in unserem Auftrag.`}
      </p>

      <h3>Konto</h3>
      <ul>
        <li>Spielername, Zeitpunkt der Erstellung, Wertung, Zahl der Ranked- und der abgebrochenen Matches</li>
        <li>Passwort und Wiederherstellungscode nur als nicht umkehrbare Prüfsumme – lesen können wir beide nicht</li>
        <li>Anmeldungen: Prüfsumme des Sitzungsschlüssels, gültig {days(info.sessionDays)}, bei Gästen {days(info.guestDays)}</li>
        <li>Gastkonten werden nach Ablauf ihrer Sitzung automatisch gelöscht</li>
        <li>
          Wer sich in der Steam-Fassung über Steam anmeldet: die Steam-ID und beim ersten Mal der Steam-Name als Vorschlag für den Spielnamen. Unser Server lässt die
          Anmeldung dafür von Steam (Valve) bestätigen. Ein Passwort gibt es dann nicht
        </li>
      </ul>

      <h3>Matches</h3>
      <ul>
        <li>Ergebnis, Karte, Zeitpunkt und deine Werte (Abschüsse, Treffer, Schaden …), dazu Endränge vergangener Saisons</li>
        <li>Nach den Platzierungsspielen stehen dein Name, Rang und deine Siege in der öffentlichen Rangliste</li>
        <li>
          Aufzeichnung des Matches mit Bewegungen, Namen und öffentlichem Chat, abrufbar nur für Beteiligte, gelöscht nach {days(info.replayDays)} (bei wenig Platz früher).
          Der Team-Chat steht nicht darin
        </li>
      </ul>

      <h3>Freundesliste</h3>
      <p>
        Mit einem Konto kannst du andere Konten zu deiner Freundesliste hinzufügen. Wir speichern, wer mit wem befreundet ist, offene Anfragen und welche Konten du blockiert hast, jeweils
        mit Zeitpunkt. Bestätigte Freunde sehen deinen Rang, ob du online bist und welchen Modus du spielst; alle anderen sehen das nicht. Ob du online bist, speichern wir nicht. Wen du
        blockierst, erfährt der andere nicht. Einträge verschwinden, wenn einer von beiden sie entfernt oder sein Konto löscht.
      </p>

      <h3>Kisten und Ausrüstung</h3>
      <p>
        Wir speichern deinen Nachschub, deine Marken und Splitter, die Gegenstände, die dir gehören, und jede geöffnete Kiste mit Ergebnis und Zeitpunkt. Was du trägst, sehen deine
        Mitspieler. Kisten gibt es nur durchs Spielen; Zahlungsdaten fallen nicht an.
      </p>

      <h3>Meldungen und Sperren</h3>
      <p>
        Meldest du jemanden, speichern wir, wer wen aus welchem Grund und in welchem Match gemeldet hat. Dazu kommen Messwerte zum Zielverhalten, etwa die Reaktionszeit.
        Dieselbe Auswertung kann auffällige Spieler automatisch zur Prüfung vorlegen; darüber entscheidet immer ein Mensch. Automatisch sind nur die Ranked-Sperren, wenn
        man ein Match verlässt oder ablehnt, und das Abschalten des Textchats für ein Match nach drei Beleidigungen. Mitspieler erfahren nicht, wer sie gemeldet hat.
      </p>

      <h3>Textchat</h3>
      <p>
        Ein Wortfilter auf dem Server ersetzt Beleidigungen. Von der Aufzeichnung des Matches abgesehen bleiben Chatnachrichten nur bis zum Ende
        des Matches im Arbeitsspeicher. Wird jemand wegen Beleidigung gemeldet,
        speichern wir zur Prüfung die letzten höchstens 12 Nachrichten dieser Person aus dem Match, auch aus dem Team-Chat, für 90 Tage. Eine Chatsperre speichern wir mit ihrem Ende.
      </p>

      <h3>Sprachchat</h3>
      <p>
        In Online-Matches verbindet sich dein Browser mit den Mitspielern deines Teams, damit du sie hören kannst. Dein Mikrofon geht erst an, wenn du zum ersten Mal
        sprichst und es im Browser erlaubst. Der Ton wird verschlüsselt übertragen und nicht aufgenommen. Bei einer direkten Verbindung können diese Mitspieler technisch
        deine IP-Adresse sehen.
        {info.voiceHosts.length > 0 && ` Zum Aufbau fragt dein Browser ${info.voiceHosts.join(' und ')} und überträgt dabei deine IP-Adresse.`} Wenn du das nicht möchtest,
        schalte Team-Voice unter „Einstellungen“, „Audio“ aus; dann entsteht keine Verbindung.
      </p>

      <h3>Abstürze</h3>
      <p>
        Stürzt das Spiel ab, schickt dein Browser dem Server den technischen Fehlertext, die Stelle im Programm, die Karte und die Fassung des Spiels. Dazu notieren wir Browser und
        Betriebssystem (etwa „Firefox · Windows“) und bei Grafikfehlern den Hersteller der Grafikkarte. Name, Konto und IP-Adresse speichern wir dabei nicht; gleiche Fehler zählen wir nur zusammen.
        {info.errorDays > 0 && ` ${days(info.errorDays)} nach dem letzten Auftreten wird der Eintrag gelöscht.`} Abschalten kannst du das unter „Einstellungen“, „HUD & Debug“.
      </p>
      {info.backupDays > 0 && (
        <>
          <h3>Sicherungskopien</h3>
          <p>
            Damit bei einem Ausfall nichts verloren geht, sichern wir die Datenbank jede Nacht. Nach {days(info.backupDays)} wird eine Kopie auf dem Server gelöscht; so lange kann dort auch ein
            schon gelöschtes Konto noch enthalten sein. Spielen wir eine Kopie ein, löschen wir inzwischen gelöschte Konten sofort wieder. Dafür merken wir uns nur ihre zufällige Kennung.
          </p>
        </>
      )}

      <Device>, die Liste der Spieler, die du stummgeschaltet hast, außerdem der Schlüssel deiner Anmeldung und der Code deiner Gruppe</Device>

      <h3>Rechtsgrundlage und Dauer</h3>
      <p>
        Konto, Matches, Ausrüstung und Sprachchat: damit du das Spiel nutzen kannst (Art. 6 Abs. 1 Buchst. b DSGVO). Schutz vor Missbrauch, Wortfilter, Meldungen und
        Sperren, Absturzberichte und Sicherungskopien: berechtigtes Interesse an einem fairen, sicheren und stabilen Spiel (Buchst. f). Kontodaten bleiben, bis du das Konto löschst.
      </p>

      <h3>Deine Rechte</h3>
      <p>
        Im Profil kannst du deine Daten herunterladen und dein Konto löschen. Beim Löschen verschwinden Name, Wertung, Ausrüstung, Sperren, Meldungen über dich und die Aufzeichnungen deiner
        Matches sofort; in den Ergebnissen deiner Mitspieler steht dann nur noch „Gelöscht“. Du hast außerdem das Recht auf Auskunft, Berichtigung, Einschränkung,
        Übertragung und Widerspruch und kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren.
        {info.operator && (
          <>
            {' '}
            Schreib dafür an <a href={`mailto:${info.operator.email}`}>{info.operator.email}</a>.
          </>
        )}
      </p>
    </>
  );
}
