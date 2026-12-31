import { useEffect, useRef, useState } from 'react';
import { loudest, openMic, type MicChain } from '../../net/voice';
import { ACTION_LABELS, DEFAULT_SETTINGS, PROFILE_PRESETS, codeToCrosshair, crosshairToCode, keyLabel, settings, useSettings, type Action, type CrosshairSettings, type GraphicsProfile } from '../../settings';
import { Button, Panel, Select, Slider, Toggle } from '../common';
import { Crosshair } from '../hud/Crosshair';
import { SoundOutput } from './SoundOutput';
import { desktop, desktopPrefs } from '../../desktop';
import { OFFLINE_ONLY } from '../../offline';

type Tab = 'controls' | 'keys' | 'video' | 'audio' | 'crosshair' | 'hud';

export function SettingsScreen({ onBack, inGame }: { onBack: () => void; inGame?: boolean }) {
  const win = desktopPrefs.use();
  const s = useSettings();
  const [tab, setTab] = useState<Tab>('controls');
  const set = settings.set.bind(settings);
  const tabs: [Tab, string][] = [
    ['controls', 'Maus'],
    ['keys', 'Tastenbelegung'],
    ['video', 'Grafik'],
    ['audio', 'Audio'],
    ['crosshair', 'Fadenkreuz'],
    ['hud', 'HUD & Debug'],
  ];
  return (
    <Panel
      title="Einstellungen"
      onBack={onBack}
      wide
      actions={
        <Button kind="ghost" onClick={() => confirm('Alle Einstellungen zurücksetzen?') && settings.reset()}>
          Zurücksetzen
        </Button>
      }
    >
      <div className="tabs">
        {tabs.map(([id, l]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)} data-testid={`settings-tab-${id}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="settings-body">
        {tab === 'controls' && (
          <>
            <label className="row">
              <span>Spielername (Offline-Modi)</span>
              <input value={s.playerName} maxLength={16} onChange={(e) => set({ playerName: e.target.value })} />
            </label>
            {!inGame && (
              <Select
                label="Nach dem Start"
                value={s.home}
                options={[
                  { value: 'hub', label: 'Basis (begehbare Insel)' },
                  { value: 'menu', label: 'Einfaches Menü (schwache Rechner)' },
                ]}
                onChange={(v: 'hub' | 'menu') => set({ home: v })}
              />
            )}
            <Slider label="Mausempfindlichkeit" value={s.sensitivity} min={0.1} max={10} step={0.01} onChange={(v) => set({ sensitivity: v })} numeric />
            <p className="hint">Skala wie in gängigen Taktik-Shootern: Grad pro Maus-Count = Empfindlichkeit × 0,022. Rohdaten (unadjustedMovement), sofern der Browser es unterstützt.</p>
            <Slider label="Zoom-Empfindlichkeit (Faktor)" value={s.zoomSensitivity} min={0.2} max={2} step={0.05} onChange={(v) => set({ zoomSensitivity: v })} numeric />
            <Toggle label="Y-Achse invertieren" value={s.invertY} onChange={(v) => set({ invertY: v })} />
          </>
        )}
        {tab === 'keys' && <KeyBinds keys={s.keys} />}
        {tab === 'video' && (
          <>
            <Select
              label="Grafikprofil"
              value={s.profile}
              options={[
                { value: 'competitive', label: 'Competitive (max. FPS, klare Sicht)' },
                { value: 'balanced', label: 'Balanced' },
                { value: 'ultra', label: 'Ultra' },
              ]}
              onChange={(v: GraphicsProfile) => set({ profile: v, ...PROFILE_PRESETS[v] })}
            />
            <Slider label="Renderauflösung" value={s.renderScale} min={0.5} max={1.5} step={0.05} onChange={(v) => set({ renderScale: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Toggle label="Dynamische Auflösung (weniger Schärfe statt Ruckeln)" value={s.dynamicResolution} onChange={(v) => set({ dynamicResolution: v })} />
            <Select
              label="Schatten"
              value={s.shadows}
              options={[
                { value: 'off', label: 'Aus' },
                { value: 'low', label: 'Niedrig' },
                { value: 'high', label: 'Hoch' },
              ]}
              onChange={(v) => set({ shadows: v })}
            />
            <Select
              label="Kantenglättung"
              value={s.aa}
              options={[
                { value: 'taa', label: 'Zeitlich (glatteste Kanten, kein Flimmern)' },
                { value: 'smaa', label: 'SMAA (nur Einzelbild)' },
              ]}
              onChange={(v) => set({ aa: v })}
            />
            <Select
              label="Effekte"
              value={s.effects}
              options={[
                { value: 'low', label: 'Niedrig' },
                { value: 'medium', label: 'Mittel' },
                { value: 'high', label: 'Hoch' },
              ]}
              onChange={(v) => set({ effects: v })}
            />
            <Toggle label="Umgebungsverdeckung (SSAO)" value={s.ssao} onChange={(v) => set({ ssao: v })} />
            <Toggle label="Bloom" value={s.bloom} onChange={(v) => set({ bloom: v })} />
            <Slider label="Sichtfeld (horizontal, 16:9)" value={s.fov} min={80} max={110} step={1} onChange={(v) => set({ fov: v })} fmt={(v) => `${v}°`} />
            <Slider label="Waffen-Sichtfeld" value={s.viewmodelFov} min={50} max={80} step={1} onChange={(v) => set({ viewmodelFov: v })} fmt={(v) => `${v}°`} />
            <Slider label="Waffe seitlich" value={s.viewmodelX} min={-6} max={6} step={0.5} onChange={(v) => set({ viewmodelX: v })} fmt={(v) => (v ? `${Math.abs(v)} cm ${v > 0 ? 'rechts' : 'links'}` : 'normal')} />
            <Slider label="Waffe hoch/tief" value={s.viewmodelY} min={-5} max={3} step={0.5} onChange={(v) => set({ viewmodelY: v })} fmt={(v) => (v ? `${Math.abs(v)} cm ${v > 0 ? 'höher' : 'tiefer'}` : 'normal')} />
            <Slider label="Waffe nah/fern" value={s.viewmodelZ} min={-4} max={8} step={0.5} onChange={(v) => set({ viewmodelZ: v })} fmt={(v) => (v ? `${Math.abs(v)} cm ${v > 0 ? 'weiter weg' : 'näher'}` : 'normal')} />
            <Toggle label="Waffe wippt beim Laufen" value={s.viewmodelBob} onChange={(v) => set({ viewmodelBob: v })} />
            <Toggle label="Waffe beim Rennen senken" value={s.viewmodelCarry} onChange={(v) => set({ viewmodelCarry: v })} />
            <Toggle label="Weicher Hintergrund beim Ansehen der Waffe" value={s.inspectBlur} onChange={(v) => set({ inspectBlur: v })} />
            <Slider label="Minimap: Ausschnitt" value={s.radarZoom} min={1} max={3} step={0.1} onChange={(v) => set({ radarZoom: v })} fmt={(v) => (v > 1.05 ? `${v.toFixed(1)}×` : 'ganze Map')} />
            {s.radarZoom > 1.05 && <Toggle label="Minimap dreht mit" value={s.radarRotate} onChange={(v) => set({ radarRotate: v })} />}
            <Toggle label="Erfahrung bei Abschüssen einblenden" value={s.xpPops} onChange={(v) => set({ xpPops: v })} />
            <Toggle label="Blut und Einschüsse zeigen" value={s.gore} onChange={(v) => set({ gore: v })} />
            <Toggle label="Killcam nach dem Tod (Unranked/offline, Leertaste überspringt)" value={s.killcam} onChange={(v) => set({ killcam: v })} />
            <Select
              label="FPS-Limit"
              value={String(s.fpsCap)}
              options={[
                { value: '0', label: win && !win.vsync ? 'Unbegrenzt' : 'Bildschirmfrequenz (VSync)' },
                { value: '30', label: '30' },
                { value: '60', label: '60' },
                { value: '120', label: '120' },
                { value: '144', label: '144' },
              ]}
              onChange={(v) => set({ fpsCap: +v })}
            />
            <Toggle
              label="Vollbild"
              value={win ? win.fullscreen : s.fullscreen}
              onChange={(v) => {
                if (win) return desktopPrefs.set('fullscreen', v);
                set({ fullscreen: v });
                if (v) void document.documentElement.requestFullscreen?.().catch(() => set({ fullscreen: false }));
                else if (document.fullscreenElement) void document.exitFullscreen();
              }}
            />
            {win && (
              <>
                <Toggle label="VSync (Bild an den Bildschirm koppeln)" value={win.vsync} onChange={(v) => desktopPrefs.set('vsync', v)} />
                {desktop?.steam && <Toggle label="Steam-Overlay (Umschalt+Tab)" value={win.overlay} onChange={(v) => desktopPrefs.set('overlay', v)} />}
                <p className="hint">
                  VSync{desktop?.steam ? ' und Overlay ändern' : ' ändert'} sich nach einem Neustart des Spiels. Vollbild geht auch mit F11 oder Alt+Eingabe.
                </p>
              </>
            )}
            {inGame && <p className="hint">Schatten- und Effektänderungen bauen die Map-Grafik neu auf (kurzes Ruckeln).</p>}
          </>
        )}
        {tab === 'audio' && (
          <>
            <Slider label="Gesamtlautstärke" value={s.masterVolume} min={0} max={1} step={0.01} onChange={(v) => set({ masterVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Spielgeräusche" value={s.sfxVolume} min={0} max={1} step={0.01} onChange={(v) => set({ sfxVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Umgebung" value={s.ambienceVolume} min={0} max={1} step={0.01} onChange={(v) => set({ ambienceVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Oberfläche" value={s.uiVolume} min={0} max={1} step={0.01} onChange={(v) => set({ uiVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Musik (Menü, Rundenende)" value={s.musicVolume} min={0} max={1} step={0.01} onChange={(v) => set({ musicVolume: v })} fmt={(v) => (v ? `${Math.round(v * 100)} %` : 'Aus')} />
            <Slider label="Funksprüche der Mitspieler" value={s.radioVolume} min={0} max={1} step={0.01} onChange={(v) => set({ radioVolume: v })} fmt={(v) => (v ? `${Math.round(v * 100)} %` : 'Aus')} />
            <Toggle label="Radiostimme RAUSCHEN" value={s.radioHost} onChange={(v) => set({ radioHost: v })} hint="Kommentiert Ladebildschirme, Ergebnisse und den Alltag auf der Insel" />
            <Toggle label="Funksprüche als Text zeigen" value={s.radioText} onChange={(v) => set({ radioText: v })} />
            <h3 className="settings-sub">Raumklang</h3>
            <SoundOutput s={s} set={set} />
            <h3 className="settings-sub">Team-Voice</h3>
            <Select
              label="Sprachchat"
              value={s.voiceMode}
              options={[
                { value: 'ptt', label: `Push-to-Talk (${keyLabel(s.keys.voice)} halten)` },
                { value: 'open', label: 'Sprachaktivierung (offenes Mikrofon)' },
                { value: 'off', label: 'Aus (weder sprechen noch hören)' },
              ]}
              onChange={(v) => set({ voiceMode: v })}
            />
            <Slider label="Lautstärke Mitspieler" value={s.voiceVolume} min={0} max={1} step={0.01} onChange={(v) => set({ voiceVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Mikrofonverstärkung" value={s.micGain} min={0.25} max={2} step={0.05} onChange={(v) => set({ micGain: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            {s.voiceMode === 'open' && (
              <Slider label="Aktivierungsschwelle" value={s.voiceThreshold} min={0.005} max={0.15} step={0.005} onChange={(v) => set({ voiceThreshold: v })} fmt={(v) => `${Math.round(v * 1000) / 10}`} />
            )}
            <MicTest device={s.micDevice} gain={s.micGain} threshold={s.voiceMode === 'open' ? s.voiceThreshold : null} onDevice={(d) => set({ micDevice: d })} />
            <p className="hint">
              Nur dein Team hört dich – der Server vermittelt die Verbindung ausschließlich zwischen Teammitgliedern. Echo- und Rauschunterdrückung des
              Browsers sind aktiv, dazu Filter gegen Brummen und Trittschall. Die Sprache läuft direkt zwischen den Browsern; hinter strengen Firewalls
              kann die Verbindung ohne TURN-Server des Betreibers scheitern. Im Offline- und Freunde-Spiel gibt es keinen Sprachchat.
            </p>
          </>
        )}
        {tab === 'crosshair' && <CrosshairEditor c={s.crosshair} />}
        {tab === 'hud' && (
          <>
            <Select
              label="Textchat"
              value={s.textChat}
              options={[
                { value: 'all', label: 'Alle Nachrichten' },
                { value: 'team', label: 'Nur vom eigenen Team' },
                { value: 'off', label: 'Aus (weder lesen noch schreiben)' },
              ]}
              onChange={(v) => set({ textChat: v })}
            />
            <p className="hint">Einzelne Spieler schaltest du im Match stumm: Esc drücken, dann „Stummschalten“ neben dem Namen. Das gilt für Text und Sprache, auch in späteren Matches.</p>
            <Toggle label="Leistungsanzeige (FPS, Frametime, Draw Calls)" value={s.perfOverlay} onChange={(v) => set({ perfOverlay: v })} />
            <Toggle label="Netzwerkanzeige (Ping, Jitter, Vorhersagefehler)" value={s.netOverlay} onChange={(v) => set({ netOverlay: v })} />
            <Toggle label="Hitboxen anzeigen" value={s.showHitboxes} onChange={(v) => set({ showHitboxes: v })} />
            {!OFFLINE_ONLY && (
              <>
                <Toggle label="Abstürze melden" value={s.errorReports} onChange={(v) => set({ errorReports: v })} />
                <p className="hint">Stürzt das Spiel ab, geht der technische Fehlertext an den Spielserver – ohne Namen, Konto oder Chat. So können wir den Fehler beheben.</p>
              </>
            )}
            <p className="hint">Debug-Overlay im Spiel: {keyLabel(s.keys.debug)} – zeigt Schussstrahlen (grün = Client, rot = Server), Rückstoßmuster, Streuung und Vorhersagefehler.</p>
          </>
        )}
      </div>
    </Panel>
  );
}

function KeyBinds({ keys }: { keys: Record<Action, string> }) {
  const [capture, setCapture] = useState<Action | null>(null);
  useEffect(() => {
    if (!capture) return;
    const assign = (code: string) => {
      const next = { ...keys };
      // doppelte Belegung auflösen: alte Aktion mit diesem Code bekommt die bisherige Taste
      for (const [a, k] of Object.entries(next)) if (k === code && a !== capture) next[a as Action] = keys[capture];
      next[capture] = code;
      settings.set({ keys: next });
      setCapture(null);
    };
    const kd = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') return setCapture(null);
      assign(e.code);
    };
    const md = (e: MouseEvent) => {
      e.preventDefault();
      assign(`Mouse${e.button}`);
    };
    const wh = (e: WheelEvent) => assign(e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
    window.addEventListener('keydown', kd, true);
    window.addEventListener('mousedown', md, true);
    window.addEventListener('wheel', wh, true);
    return () => {
      window.removeEventListener('keydown', kd, true);
      window.removeEventListener('mousedown', md, true);
      window.removeEventListener('wheel', wh, true);
    };
  }, [capture, keys]);
  return (
    <div className="keybinds">
      <p className="hint">Klicke eine Belegung und drücke die neue Taste (oder Maustaste/Mausrad). Esc bricht ab. Schießen = linke Maustaste, Zielen/Zoom = rechte Maustaste.</p>
      {(Object.keys(ACTION_LABELS) as Action[]).map((a) => (
        <div className="row" key={a}>
          <span>{ACTION_LABELS[a]}</span>
          <button className={`key ${capture === a ? 'capturing' : ''}`} onClick={() => setCapture(a)} data-testid={`key-${a}`}>
            {capture === a ? 'Taste drücken …' : keyLabel(keys[a])}
          </button>
          {keys[a] !== DEFAULT_SETTINGS.keys[a] && (
            <button className="link" onClick={() => settings.set({ keys: { ...keys, [a]: DEFAULT_SETTINGS.keys[a] } })}>
              Standard
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function CrosshairEditor({ c }: { c: CrosshairSettings }) {
  const set = (p: Partial<CrosshairSettings>) => settings.set({ crosshair: { ...c, ...p } });
  const [spread, setSpread] = useState(0);
  return (
    <div className="crosshair-editor">
      <div className="xh-preview" onMouseMove={(e) => setSpread(Math.min(30, Math.abs(e.nativeEvent.offsetX - 120) / 4))}>
        <Crosshair c={c} spread={c.dynamic ? spread : 0} />
      </div>
      <div>
        <Select
          label="Stil"
          value={c.style}
          options={[
            { value: 'cross', label: 'Kreuz' },
            { value: 'cross_dot', label: 'Kreuz mit Punkt' },
            { value: 'dot', label: 'Punkt' },
            { value: 'circle', label: 'Kreis' },
          ]}
          onChange={(v) => set({ style: v })}
        />
        <label className="row">
          <span>Farbe</span>
          <input type="color" value={c.color} onChange={(e) => set({ color: e.target.value })} />
        </label>
        <Slider label="Länge" value={c.size} min={1} max={20} step={0.5} onChange={(v) => set({ size: v })} />
        <Slider label="Abstand" value={c.gap} min={-2} max={12} step={0.5} onChange={(v) => set({ gap: v })} />
        <Slider label="Dicke" value={c.thickness} min={0.5} max={5} step={0.5} onChange={(v) => set({ thickness: v })} />
        <Slider label="Deckkraft" value={c.opacity} min={0.2} max={1} step={0.05} onChange={(v) => set({ opacity: v })} />
        <Toggle label="Umrandung" value={c.outline} onChange={(v) => set({ outline: v })} />
        <Toggle label="Dynamisch (zeigt aktuelle Streuung)" value={c.dynamic} onChange={(v) => set({ dynamic: v })} />
        <Toggle label="Folgt dem Rückstoß (zeigt, wohin Dauerfeuer trifft)" value={!!c.follow} onChange={(v) => set({ follow: v })} />
        <CrosshairCode c={c} />
      </div>
    </div>
  );
}

/** Fadenkreuz als Text-Code teilen bzw. einen Code übernehmen */
function CrosshairCode({ c }: { c: CrosshairSettings }) {
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState('');
  const code = crosshairToCode(c);
  return (
    <div className="xh-code">
      <label className="row">
        <span>Code</span>
        <input readOnly value={code} data-testid="xh-code" onFocus={(e) => e.target.select()} />
        <button
          className="btn ghost small"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(
              () => setMsg('kopiert'),
              () => setMsg('Kopieren nicht erlaubt – Code markieren und selbst kopieren'),
            );
          }}
        >
          Kopieren
        </button>
      </label>
      <label className="row">
        <span>Übernehmen</span>
        <input value={input} placeholder="XH1_…" onChange={(e) => setInput(e.target.value)} data-testid="xh-import" />
        <button
          className="btn ghost small"
          data-testid="xh-apply"
          onClick={() => {
            const x = codeToCrosshair(input);
            if (!x) return setMsg('Ungültiger Code');
            settings.set({ crosshair: x });
            setInput('');
            setMsg('übernommen');
          }}
        >
          Übernehmen
        </button>
      </label>
      {msg && <div className="muted small" data-testid="xh-msg">{msg}</div>}
    </div>
  );
}

/** Mikrofon auswählen und testen: Pegelanzeige mit derselben Aufbereitung wie im Spiel, optional eigene Stimme hören. */
function MicTest({ device, gain, threshold, onDevice }: { device: string; gain: number; threshold: number | null; onDevice: (d: string) => void }) {
  const [on, setOn] = useState(false);
  const [listen, setListen] = useState(false);
  const [err, setErr] = useState('');
  const [level, setLevel] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const ref = useRef<{ ctx: AudioContext; mic: MicChain; raf: number } | null>(null);
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const stop = () => {
    const r = ref.current;
    ref.current = null;
    if (!r) return;
    cancelAnimationFrame(r.raf);
    r.mic.stop();
    void r.ctx.close();
    setLevel(0);
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (ref.current) ref.current.mic.gain.gain.value = gain;
  }, [gain]);
  useEffect(() => {
    const r = ref.current;
    if (!r) return;
    // Mithören: Gate offen lassen und auf die Lautsprecher legen (Kopfhörer verwenden, sonst Rückkopplung)
    r.mic.gate.gain.value = 1;
    if (listen) r.mic.gate.connect(r.ctx.destination);
    else
      try {
        r.mic.gate.disconnect(r.ctx.destination);
      } catch {
        /* war nicht verbunden */
      }
  }, [listen, on]);

  const start = async () => {
    setErr('');
    try {
      const ctx = new AudioContext();
      const mic = await openMic(ctx, { deviceId: device || undefined, micGain: gain });
      mic.gate.gain.value = 1;
      const tick = () => {
        if (!ref.current) return;
        setLevel(loudest(mic.analyser, 0.05));
        ref.current.raf = requestAnimationFrame(tick);
      };
      ref.current = { ctx, mic, raf: requestAnimationFrame(tick) };
      setOn(true);
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'));
    } catch (e) {
      const n = (e as Error).name;
      setErr(n === 'NotAllowedError' ? 'Zugriff verweigert – in der Adressleiste erlauben.' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'Kein (ausgewähltes) Mikrofon gefunden.' : `Fehler: ${(e as Error).message}`);
      setOn(false);
    }
  };

  if (!supported) return <p className="hint warn">Dieser Browser bzw. diese Seite erlaubt keinen Mikrofonzugriff (HTTPS nötig).</p>;
  // Pegel in dB (−60 … 0 dBFS) – entspricht dem Höreindruck besser als die lineare Amplitude
  const db = (x: number) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(1e-6, x)) + 60) / 60));
  const pct = db(level);
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
      <span>Mikrofontest</span>
      {!on ? (
        <Button onClick={() => void start()} testId="mic-test">
          Mikrofon testen
        </Button>
      ) : (
        <>
          <div className="mic-meter" data-testid="mic-meter" data-level={level.toFixed(4)}>
            <i style={{ width: `${pct * 100}%` }} />
            {threshold !== null && <b style={{ left: `${db(threshold) * 100}%` }} title="Aktivierungsschwelle" />}
          </div>
          <Toggle label="Mithören (Kopfhörer!)" value={listen} onChange={setListen} />
          <Button onClick={() => (setListen(false), stop(), setOn(false))}>Test beenden</Button>
        </>
      )}
      {devices.length > 1 && (
        <Select
          label="Mikrofon"
          value={device}
          options={[{ value: '', label: 'Standard' }, ...devices.map((d, i) => ({ value: d.deviceId, label: d.label || `Mikrofon ${i + 1}` }))]}
          onChange={(v) => (onDevice(v), stop(), setOn(false))}
        />
      )}
      {err && <span className="warn small">{err}</span>}
    </div>
  );
}
