import { useEffect, useState } from 'react';
import { ACTION_LABELS, DEFAULT_SETTINGS, PROFILE_PRESETS, keyLabel, settings, type Action, type CrosshairSettings, type GraphicsProfile } from '../../settings';
import { Button, Panel, Select, Slider, Toggle } from '../common';
import { Crosshair } from '../hud/Crosshair';
import { useSettings } from './LoadoutScreen';

type Tab = 'controls' | 'keys' | 'video' | 'audio' | 'crosshair' | 'hud';

export function SettingsScreen({ onBack, inGame }: { onBack: () => void; inGame?: boolean }) {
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
            <Toggle label="Dynamische Auflösung (hält ~60 FPS)" value={s.dynamicResolution} onChange={(v) => set({ dynamicResolution: v })} />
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
            <Toggle label="Waffe wippt beim Laufen" value={s.viewmodelBob} onChange={(v) => set({ viewmodelBob: v })} />
            <Select
              label="FPS-Limit"
              value={String(s.fpsCap)}
              options={[
                { value: '0', label: 'Bildschirmfrequenz (VSync)' },
                { value: '30', label: '30' },
                { value: '60', label: '60' },
                { value: '120', label: '120' },
                { value: '144', label: '144' },
              ]}
              onChange={(v) => set({ fpsCap: +v })}
            />
            <Toggle
              label="Vollbild"
              value={s.fullscreen}
              onChange={(v) => {
                set({ fullscreen: v });
                if (v) void document.documentElement.requestFullscreen?.().catch(() => set({ fullscreen: false }));
                else if (document.fullscreenElement) void document.exitFullscreen();
              }}
            />
            {inGame && <p className="hint">Schatten- und Effektänderungen bauen die Map-Grafik neu auf (kurzes Ruckeln).</p>}
          </>
        )}
        {tab === 'audio' && (
          <>
            <Slider label="Gesamtlautstärke" value={s.masterVolume} min={0} max={1} step={0.01} onChange={(v) => set({ masterVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Spielgeräusche" value={s.sfxVolume} min={0} max={1} step={0.01} onChange={(v) => set({ sfxVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Umgebung" value={s.ambienceVolume} min={0} max={1} step={0.01} onChange={(v) => set({ ambienceVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <Slider label="Oberfläche" value={s.uiVolume} min={0} max={1} step={0.01} onChange={(v) => set({ uiVolume: v })} fmt={(v) => `${Math.round(v * 100)} %`} />
            <p className="hint">Räumlicher Klang per HRTF. Kopfhörer empfohlen.</p>
          </>
        )}
        {tab === 'crosshair' && <CrosshairEditor c={s.crosshair} />}
        {tab === 'hud' && (
          <>
            <Toggle label="Leistungsanzeige (FPS, Frametime, Draw Calls)" value={s.perfOverlay} onChange={(v) => set({ perfOverlay: v })} />
            <Toggle label="Netzwerkanzeige (Ping, Jitter, Vorhersagefehler)" value={s.netOverlay} onChange={(v) => set({ netOverlay: v })} />
            <Toggle label="Hitboxen anzeigen" value={s.showHitboxes} onChange={(v) => set({ showHitboxes: v })} />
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
      </div>
    </div>
  );
}
