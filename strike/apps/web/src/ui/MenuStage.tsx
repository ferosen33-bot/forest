import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TEAM_LOOKS, TEAM_NAMES, WEAPON_BY_ID, type LookSide } from '@strike/shared';
import { settings } from '../settings';
import { CharacterModel } from '../game/render/characters';
import { preloadCharacters, TEAM_FIGURES, type Figure } from '../game/render/rig';
import { preloadWeaponModels } from '../game/render/weaponModels';
import { useSettings } from './screens/LoadoutScreen';
import { WeaponIcon } from './icons';

const TEAM_KEY = 'strike.menu.team';
const KINDS = { 1: 'raven', 2: 'aegis', 3: 'survivor' } as const;
const SIDES: Record<LookSide, string> = { ...TEAM_NAMES.bomb, 3: TEAM_NAMES.zombie[1] };
/** Licht auf der Figur (warmes Licht färbt das Blau von AEGIS grau) und Schimmer auf dem Boden */
const KEY_LIGHT = { 1: 0xfff1e2, 2: 0xcfe2ff, 3: 0xf4f2ea };
const GLOW = { 1: 0xff6a1a, 2: 0x19d3ff, 3: 0x4fe39a };
const readTeam = (): LookSide => {
  try {
    const t = Number(localStorage.getItem(TEAM_KEY));
    return t === 2 || t === 3 ? t : 1;
  } catch {
    return 1;
  }
};

/** Läuft WebGL nur auf dem Prozessor? Dann bleibt es bei einem Standbild. */
function softwareGl(r: THREE.WebGLRenderer): boolean {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}

interface Stage {
  model: CharacterModel | null;
  team: LookSide;
  look: number;
  weapon: string;
  dirty: boolean;
  turn: number;
  rebuild: () => void;
}

/** Bei „Auto“ zeigt das Menü bei jedem Start ein anderes Aussehen */
const AUTO = Math.floor(Math.random() * TEAM_LOOKS);
const figureOf = (team: LookSide, look: number) => `${KINDS[team]}${look ? look + 1 : ''}` as Figure;

/** Eigene Figur mit der Hauptwaffe aus dem Loadout und dem gewählten Skin; mit der Maus drehbar. */
export function MenuStage() {
  const ref = useRef<HTMLDivElement>(null);
  const s = useSettings();
  const [team, setTeam] = useState<LookSide>(readTeam);
  const [ready, setReady] = useState(false);
  const weapon = s.loadout.primary[team === 2 ? 2 : 1];
  const skin = s.skins[weapon];
  const wish = s.looks[team];
  const look = wish < 0 ? AUTO : wish;
  const st = useRef<Stage>({ model: null, team, look, weapon, dirty: true, turn: 0, rebuild: () => undefined });

  useEffect(() => {
    // Zeichenfläche hier anlegen: Beim Verlassen wird ihr Kontext freigegeben und wäre danach nicht mehr nutzbar
    const canvas = document.createElement('canvas');
    ref.current!.append(canvas);
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      canvas.remove();
      return; // ohne WebGL bleibt das Menü ohne Figur benutzbar
    }
    const still = softwareGl(r);
    r.setPixelRatio(still ? 1 : Math.min(2, window.devicePixelRatio));
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.25;
    r.shadowMap.enabled = !still;
    r.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    const room = new RoomEnvironment();
    scene.environment = pm.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.2;
    room.dispose();
    pm.dispose();
    // Hauptlicht von vorn rechts; Kantenlichter wie die Leuchtreklamen im Hintergrundbild: links blau, rechts orange
    const key = new THREE.DirectionalLight(0xfff1e2, 2.9);
    key.position.set(2.6, 3.2, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.2, bottom: -0.6, near: 0.5, far: 9 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    const rimA = new THREE.DirectionalLight(0xff5a2a, 9);
    rimA.position.set(2.6, 1.6, -2.2);
    const rimB = new THREE.DirectionalLight(0x19c8ff, 8);
    rimB.position.set(-3.2, 1.8, -1.1);
    scene.add(key, rimA, rimB);
    // weicher Kontaktschatten; auf dem nassen Boden schimmert die Teamfarbe
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new THREE.Color() } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 tint; varying vec2 vUv;
          void main() {
            float r = length(vUv);
            float shade = 0.85 * exp(-r * r * 9.0);
            float ring = exp(-pow((r - 0.5) * 34.0, 2.0)) * 0.6 + exp(-pow((r - 0.5) * 8.0, 2.0)) * 0.14;
            float a = shade + ring * (1.0 - shade);
            gl_FragColor = vec4(tint * ring / max(a, 1e-3), a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.004;
    scene.add(floor);
    const cam = new THREE.PerspectiveCamera(25, 1, 0.1, 20);
    cam.position.set(0, 1.25, 4.9);
    cam.lookAt(0, 0.86, 0);

    const me = st.current;
    me.rebuild = () => {
      if (me.model) {
        scene.remove(me.model.root);
        me.model.dispose();
      }
      floor.material.uniforms.tint.value.set(GLOW[me.team]);
      key.color.set(KEY_LIGHT[me.team]);
      me.model = new CharacterModel(KINDS[me.team], 1, 3, me.look);
      me.model.skinOf = (w) => settings.get().skins[w];
      me.model.setWear(settings.get().wear, true);
      scene.add(me.model.root);
      me.dirty = true;
    };
    me.rebuild();

    let raf = 0,
      last = performance.now(),
      t = 0,
      turn = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (still && !me.dirty) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += still ? 0 : dt;
      me.dirty = false;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (w < 2 || h < 2) return;
      const pr = r.getPixelRatio();
      if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) {
        r.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      turn += (me.turn - turn) * (still ? 1 : Math.min(1, dt * 9));
      me.model?.update(
        { x: 0, y: 0, z: 0, yaw: Math.PI + 1.02 + turn + Math.sin(t * 0.35) * 0.06, pitch: -0.12 + Math.sin(t * 0.5) * 0.03, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: WEAPON_BY_ID[me.weapon] ?? null },
        dt,
        t,
      );
      r.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);

    let alive = true;
    void Promise.all([preloadCharacters([figureOf(me.team, me.look)]), preloadWeaponModels()]).then(async () => {
      if (!alive) return;
      me.rebuild();
      setReady(true);
      // Texturen kommen nach dem Modell an: im Standbild-Betrieb noch ein paar Mal zeichnen
      if (still) for (const ms of [150, 600, 1500]) setTimeout(() => (me.dirty = true), ms);
      // die übrigen nacheinander, dann steht beim Durchblättern und im Match alles bereit
      for (const f of TEAM_FIGURES) {
        await new Promise((x) => setTimeout(x, 400));
        if (!alive) return;
        await preloadCharacters([f]);
      }
    });
    const resize = new ResizeObserver(() => (me.dirty = true));
    resize.observe(canvas);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      resize.disconnect();
      me.model?.dispose();
      me.model = null;
      scene.environment?.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      r.dispose();
      // Ein Browser erlaubt nur wenige WebGL-Kontexte; das Spiel braucht gleich seinen eigenen
      r.forceContextLoss();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    const me = st.current;
    me.weapon = weapon;
    if (!ready) return void Object.assign(me, { team, look });
    // Die bisherige Figur bleibt stehen, bis die neue geladen ist
    let alive = true;
    void preloadCharacters([figureOf(team, look)]).then(() => {
      if (!alive) return;
      Object.assign(me, { team, look });
      me.rebuild();
    });
    return () => void (alive = false);
  }, [team, look, weapon, skin, s.wear, ready]);

  const pick = (t: LookSide) => {
    setTeam(t);
    try {
      localStorage.setItem(TEAM_KEY, String(t));
    } catch {
      /* nur Komfort */
    }
  };
  const drag = useRef<{ x: number; turn: number } | null>(null);
  return (
    <div className={`stage t${team} ${ready ? 'ready' : ''}`} data-testid="menu-stage">
      <div
        ref={ref}
        className="stage-pic"
        role="img"
        aria-label={`Figur ${SIDES[team]} mit ${WEAPON_BY_ID[weapon]?.name ?? ''}`}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, turn: st.current.turn };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          st.current.turn = drag.current.turn + (e.clientX - drag.current.x) * 0.011;
          st.current.dirty = true;
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <div className="stage-bar">
        <div className="stage-teams" role="group" aria-label="Team der Figur">
          {([1, 2, 3] as const).map((t) => (
            <button key={t} className={`t${t} ${team === t ? 'on' : ''}`} aria-pressed={team === t} onClick={() => pick(t)} data-testid={`stage-team-${t}`}>
              {SIDES[t]}
            </button>
          ))}
        </div>
        <div className="stage-looks" role="group" aria-label="Aussehen der Figur">
          {[-1, ...Array.from({ length: TEAM_LOOKS }, (_, i) => i)].map((n) => (
            <button
              key={n}
              className={wish === n ? 'on' : ''}
              aria-pressed={wish === n}
              title={n < 0 ? 'Das Spiel verteilt die Figuren im Team' : `Figur ${n + 1}`}
              onClick={() => settings.set({ looks: { ...s.looks, [team]: n } })}
              data-testid={`stage-look-${n < 0 ? 'auto' : n + 1}`}
            >
              {n < 0 ? 'Auto' : n + 1}
            </button>
          ))}
        </div>
        <div className="stage-gun">
          <WeaponIcon id={weapon} h={24} />
          <span>{WEAPON_BY_ID[weapon]?.name}</span>
        </div>
      </div>
    </div>
  );
}
