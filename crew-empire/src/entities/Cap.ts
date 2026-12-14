// Modellierte Baseball-Cap: sechs Stoffbahnen mit Steppnähten und Belüftungslöchern, Stoffknopf oben,
// gestickter Schriftzug vorne, gebogener Schirm mit Steppreihen und dunkler Unterseite, hinten die
// Snapback-Öffnung mit Kunststoffband. Form und Nähte sind Geometrie bzw. Shader – keine Bildtextur
// außer dem Stick-Motiv.
import * as THREE from 'three';
import { atmosUniforms } from '../world/Atmosphere';

export interface CapParts { crown: THREE.BufferGeometry; brim: THREE.BufferGeometry; button: THREE.BufferGeometry; strap: THREE.BufferGeometry }

/**
 * Cap im eigenen Raum: Ursprung = Mitte der unteren Kante, vorne = +z, oben = +y.
 * `a`/`b` = Halbachsen der Kopfweite (x/z), `h` = Höhe der Krone.
 */
export function capGeometry(a: number, b: number, h: number): CapParts {
  // Krone: Azimut θ (0 = vorne), Höhe φ (0 = Kante, π/2 = Knopf)
  const NT = 72, NP = 20;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NP; j++) {
    const v = j / NP, phi = v * Math.PI * 0.5;
    for (let i = 0; i <= NT; i++) {
      const u = i / NT, th = u * Math.PI * 2;
      const c = Math.cos(th);
      // vorne steiler und höher (versteifte Frontbahnen), hinten flacher
      const front = Math.max(0, c);
      const k = Math.pow(Math.cos(phi), 0.78 - 0.18 * front);
      const y = h * Math.pow(Math.sin(phi), 0.9 + 0.25 * (1 - front)) * (1 + 0.06 * front);
      pos.push(a * Math.sin(th) * k, y, b * c * k * (1 + 0.04 * front));
      uv.push(u, v);
    }
  }
  const row = NT + 1;
  for (let j = 0; j < NP; j++) {
    for (let i = 0; i < NT; i++) {
      const p = j * row + i;
      idx.push(p, p + 1, p + row, p + 1, p + row + 1, p + row);
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setIndex(idx);
  crown.computeVertexNormals();
  // Naht vorne/hinten (u = 0 und 1) hat doppelte Punkte: Normalen dort angleichen
  const n = crown.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j <= NP; j++) {
    const p0 = j * row, p1 = j * row + NT;
    const x = (n.getX(p0) + n.getX(p1)) / 2, y = (n.getY(p0) + n.getY(p1)) / 2, z = (n.getZ(p0) + n.getZ(p1)) / 2;
    n.setXYZ(p0, x, y, z); n.setXYZ(p1, x, y, z);
  }

  // Schirm: Ring um die Front, außen tropfenförmig zulaufend, zu den Seiten heruntergebogen
  const NA = 40, NR = 8, T = 0.0042, depth = b * 0.66, th0 = 1.36;
  const bp: number[] = [], bu: number[] = [], bs: number[] = [], bi: number[] = [];
  const point = (s: number, r: number, top: number) => {
    const th = s * th0;
    const dd = depth * Math.pow(Math.cos(th * 0.98), 0.62) * r;
    const x = (a + dd * 0.82) * Math.sin(th), z = (b + dd) * Math.cos(th);
    const y = 0.006 - 0.14 * dd - 3.2 * x * x * (0.25 + 0.75 * r) + 0.0016 * 0 + (top ? T / 2 : -T / 2);
    return [x, y, z];
  };
  const ring = (top: number) => {
    const base = bp.length / 3;
    for (let r = 0; r <= NR; r++) {
      for (let i = 0; i <= NA; i++) {
        const s = (i / NA) * 2 - 1, rr = r / NR;
        bp.push(...point(s, rr, top));
        // u: Abstand zur Außenkante in Metern (für Steppreihen), v: quer
        const th = s * th0;
        const dd = depth * Math.pow(Math.cos(th * 0.98), 0.62);
        bu.push((1 - rr) * dd, s);
        bs.push(top);
      }
    }
    for (let r = 0; r < NR; r++) {
      for (let i = 0; i < NA; i++) {
        const p = base + r * (NA + 1) + i, q = p + NA + 1;
        if (top) bi.push(p, q, p + 1, p + 1, q, q + 1);
        else bi.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  };
  ring(1); ring(0);
  // Kante außen: Band zwischen Ober- und Unterseite
  const eBase = bp.length / 3;
  for (let i = 0; i <= NA; i++) {
    const s = (i / NA) * 2 - 1;
    bp.push(...point(s, 1, 1), ...point(s, 1, 0));
    bu.push(0, s, 0, s);
    bs.push(0.5, 0.5);
  }
  for (let i = 0; i < NA; i++) {
    const p = eBase + i * 2;
    bi.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
  }
  // Stirnseiten an beiden Enden schließen
  for (const s of [-1, 1]) {
    const b0 = bp.length / 3;
    for (let r = 0; r <= NR; r++) { bp.push(...point(s, r / NR, 1), ...point(s, r / NR, 0)); bu.push(0, s, 0, s); bs.push(0.5, 0.5); }
    for (let r = 0; r < NR; r++) {
      const p = b0 + r * 2;
      if (s > 0) bi.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      else bi.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  const brim = new THREE.BufferGeometry();
  brim.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  brim.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2));
  brim.setAttribute('side', new THREE.Float32BufferAttribute(bs, 1));
  brim.setIndex(bi);
  brim.computeVertexNormals();

  // Stoffknopf oben
  const button = new THREE.SphereGeometry(0.0075, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.55, 1).translate(0, h * 1.0 - 0.0015, 0);
  button.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((button.getAttribute('position').count) * 2).fill(0.99), 2));

  // Snapback-Band über der Öffnung hinten (Kunststoff mit Noppenreihe)
  const strap = new THREE.BoxGeometry(0.07, 0.011, 0.0025);
  const sp = strap.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    // der Kopfrundung folgen
    const th = Math.PI + x / a;
    const k = sp.getZ(i) > 0 ? -0.0013 : 0.0013;
    sp.setXYZ(i, a * Math.sin(th) * 1.002 + 0, sp.getY(i) + 0.0085, b * Math.cos(th) * 1.002 + k);
  }
  strap.computeVertexNormals();
  return { crown, brim, button, strap };
}

let logoTex: THREE.CanvasTexture | null = null;
/** Stick-Motiv (Alpha = Stickfläche) */
function logoTexture(): THREE.CanvasTexture {
  if (logoTex) return logoTex;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 92px Georgia, serif';
  g.fillText('SB', 128, 60);
  g.fillRect(52, 108, 152, 7);
  logoTex = new THREE.CanvasTexture(cv);
  logoTex.anisotropy = 4;
  return logoTex;
}

const capMats = new Map<string, { cloth: THREE.MeshStandardMaterial; brim: THREE.MeshStandardMaterial; strap: THREE.MeshStandardMaterial }>();

const BUMP = /* glsl */ `
  #include <normal_fragment_maps>
  {
    vec3 sp = -vViewPosition;
    vec3 dpx = dFdx(sp), dpy = dFdy(sp);
    vec2 dH = vec2(dFdx(cH) / max(length(dpx), 1e-6), dFdy(cH) / max(length(dpy), 1e-6));
    vec3 sx = normalize(dpx), sy = normalize(dpy);
    vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
    float det = dot(sx, R1) * faceDirection;
    vec3 grad = sign(det) * (dH.x * R1 + dH.y * R2);
    normal = normalize(abs(det) * normal - grad);
  }
`;

/** Stoff der Krone (Köper, Nähte, Ösen, Stick), Schirm (Steppreihen, Unterseite) und Snapback-Band */
export function capMaterials(color: string, a: number, h: number) {
  const key = `${color}|${a.toFixed(3)}|${h.toFixed(3)}`;
  let m = capMats.get(key);
  if (m) return m;
  const c = new THREE.Color(color);
  const light = c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
  const thread = light ? new THREE.Color('#2b2f3a') : new THREE.Color('#f1ede4');
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide });
  cloth.userData.wet = 'skin';
  cloth.onBeforeCompile = (sh) => {
    atmosUniforms(sh, cloth);
    sh.uniforms.uLogo = { value: logoTexture() };
    sh.uniforms.uThread = { value: thread };
    sh.uniforms.uDim = { value: new THREE.Vector2(a, h) };
    sh.vertexShader = 'varying vec2 vCU;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCU = uv;');
    sh.fragmentShader = `varying vec2 vCU;
uniform sampler2D uLogo;
uniform vec3 uThread;
uniform vec2 uDim;
float cH = 0.0;
float cRough = 0.9;
` + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float u = vCU.x, v = vCU.y;
    vec3 col = diffuseColor.rgb;
    if (v > 0.985) {
      // Knopf: etwas dunkler, kein Muster
      col *= 0.9;
    } else {
      float hr = uDim.x * cos(v * 1.5708);          // Radius an dieser Höhe
      float circ = 6.2832 * hr;
      float xm = (u < 0.5 ? u : u - 1.0) * circ;     // Bogenmaß ab vorne Mitte, in Metern
      float ym = v * uDim.y * 1.25;
      // Snapback-Öffnung hinten: Bogen ausschneiden
      float bx = (u - 0.5) * circ;
      float arch = length(vec2(bx / 0.034, ym / 0.042));
      if (arch < 1.0) discard;
      // Köperbindung (schräge Rippen)
      float tw = (xm + ym) * 1500.0;
      cH = 0.00005 * sin(tw) * clamp(1.5 - fwidth(tw) * 0.5, 0.0, 1.0);
      // sechs Bahnen: Nähte bei u = k/6
      float f = fract(u * 6.0 + 0.5) - 0.5;
      float d = abs(f) / 6.0 * circ;
      float seam = 1.0 - smoothstep(0.0005, 0.0013, d);
      cH -= seam * 0.0005;
      col *= 1.0 - seam * 0.3;
      // zwei Steppreihen links und rechts der Naht (gestrichelt)
      float dash = step(0.38, fract(ym * 260.0));
      float st = (1.0 - smoothstep(0.0003, 0.0007, abs(d - 0.0032))) * dash * step(ym, uDim.y * 1.18);
      col = mix(col, uThread, st * 0.55);
      cH += st * 0.00012;
      // Belüftungsösen oben in jeder Bahn (gestickter Ring mit Loch)
      float pc = (fract(u * 6.0) - 0.5) / 6.0 * circ;
      float er = length(vec2(pc, ym - uDim.y * 0.86));
      float hole = 1.0 - smoothstep(0.0016, 0.0021, er);
      float ringE = (1.0 - smoothstep(0.0021, 0.0032, er)) - hole;
      col = mix(col, col * 0.75, ringE);
      cH += ringE * 0.00025;
      col *= 1.0 - hole * 0.85;
      // Schweißband-Kante unten: doppelte Steppnaht, Schatten zur Kante
      float hem = (1.0 - smoothstep(0.0003, 0.0008, abs(ym - 0.006))) * step(0.4, fract(xm * 240.0));
      col = mix(col, uThread, hem * 0.4);
      col *= 0.78 + 0.22 * smoothstep(0.0, 0.012, ym);
      // Stick vorne: erhaben, Satinstich (feine Fäden schräg), leicht glänzend
      vec2 lp = vec2(xm / 0.078 + 0.5, (ym - uDim.y * 0.34) / 0.039 + 0.5);
      if (lp.x > 0.0 && lp.x < 1.0 && lp.y > 0.0 && lp.y < 1.0) {
        float al = texture2D(uLogo, lp).a;
        float sat = sin((xm * 0.7 - ym) * 5200.0);
        col = mix(col, uThread * (0.9 + 0.1 * sat), al);
        cH += al * (0.0005 + 0.00005 * sat);
        cRough = mix(cRough, 0.55, al);
      }
    }
    // Innenseite dunkel (Futter im Schatten)
    if (!gl_FrontFacing) col *= 0.35;
    diffuseColor.rgb = col;
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = cRough;')
      .replace('#include <normal_fragment_maps>', BUMP);
  };
  cloth.customProgramCacheKey = () => 'cap-crown-1';

  const brim = new THREE.MeshStandardMaterial({ color, roughness: 0.86 });
  brim.userData.wet = 'skin';
  brim.onBeforeCompile = (sh) => {
    atmosUniforms(sh, brim);
    sh.uniforms.uThread = { value: thread };
    sh.vertexShader = 'attribute float side;\nvarying vec2 vCU;\nvarying float vSide;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCU = uv; vSide = side;');
    sh.fragmentShader = `varying vec2 vCU;
varying float vSide;
uniform vec3 uThread;
float cH = 0.0;
` + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec3 col = diffuseColor.rgb;
    float e = vCU.x;            // Abstand zur Außenkante (m)
    float tw = (e + vCU.y * 0.09) * 1500.0;
    cH = 0.00004 * sin(tw) * clamp(1.5 - fwidth(tw) * 0.5, 0.0, 1.0);
    if (vSide > 0.75) {
      // Oberseite: acht Steppreihen parallel zur Kante, der Schirm wölbt sich zwischen den Reihen leicht
      float k = e / 0.0058;
      float rowD = abs(fract(k) - 0.5) * 0.0058;
      float rows = step(k, 8.0) * (1.0 - smoothstep(0.00025, 0.0006, 0.0029 - rowD));
      float dash = step(0.36, fract(vCU.y * 190.0));
      col = mix(col, uThread, rows * dash * 0.45);
      cH += step(k, 8.0) * 0.00012 * sin(fract(k) * 3.1416);
      col *= 0.92 + 0.08 * smoothstep(0.0, 0.004, e);
    } else if (vSide < 0.25) {
      // Unterseite: dunkelgrauer Stoff
      col = vec3(0.045, 0.05, 0.048);
    } else {
      col *= 0.7;
    }
    diffuseColor.rgb = col;
  }`)
      .replace('#include <normal_fragment_maps>', BUMP);
  };
  brim.customProgramCacheKey = () => 'cap-brim-1';

  const strap = new THREE.MeshStandardMaterial({ color: '#111214', roughness: 0.45 });
  m = { cloth, brim, strap };
  capMats.set(key, m);
  return m;
}
