import { readBytes, type Cut } from './packCodec';
import * as THREE from 'three';
import type { ThemeDef } from './themes';
import { track } from './assets';
import { getImage, getJson } from './download';

/** Prozeduraler Himmel (Verlauf, Sonne/Mond, Sterne) + daraus erzeugte Umgebungs-Reflexionen (PMREM). */
export function createSky(theme: ThemeDef): THREE.Mesh {
  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(theme.skyTop) },
      horizon: { value: new THREE.Color(theme.skyHorizon) },
      ground: { value: new THREE.Color(theme.fog).multiplyScalar(0.9) },
      sunDir: { value: sunDir },
      sunColor: { value: new THREE.Color(theme.sunColor) },
      night: { value: theme.night ? 1 : 0 },
      stars: { value: theme.stars ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColor;
      uniform float night; uniform float stars;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(d, sunDir), 0.0);
        float disk = smoothstep(0.9993, 0.9997, s);
        col += sunColor * (pow(s, 64.0) * 0.6 + pow(s, 8.0) * 0.15) * (1.0 - night * 0.7);
        col += sunColor * disk * (night > 0.5 ? 0.8 : 6.0);
        if (stars > 0.5 && h > 0.05) {
          vec3 q = floor(d * 380.0);
          float st = step(0.9965, hash(q));
          col += vec3(st) * 0.9 * smoothstep(0.05, 0.3, h);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

export function createEnvironment(renderer: THREE.WebGLRenderer, theme: ThemeDef): THREE.Texture {
  const scene = new THREE.Scene();
  const sky = createSky(theme);
  sky.scale.setScalar(0.1);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as THREE.Material).dispose();
  return rt.texture;
}

// ------------------------------------------------------------------ HDRI-Himmel (Poly Haven, CC0)


/** Hintergrundbild (2048×1024, tonemapped) als Equirect-Textur. */
export function loadSkyBackground(themeId: string): Promise<THREE.Texture> {
  return track(
    getImage(`sky/${themeId}.jpg`).then((img) => {
      const t = new THREE.Texture(img);
      t.needsUpdate = true;
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }),
    `sky/${themeId}.jpg`,
  );
}

/** Umgebungslicht (PMREM) aus dem kleinen HDR-Bild des Himmels. */
/**
 * Lädt das Umgebungslicht (256×128, RGBE wie Radiance-HDR, als Text in JSON – siehe tools/assets/fetch_assets.py)
 * und filtert es per PMREM für PBR-Reflexionen/Ambientlicht.
 */
export function loadSkyEnvironment(renderer: THREE.WebGLRenderer, themeId: string): Promise<THREE.Texture> {
  const path = `sky/${themeId}_env.json`;
  return track(
    getJson<{ format: string; width: number; height: number; data: string; cut?: Cut }>(path)
      .then(async (j) => {
        if (j.format !== 'rgbe') throw new Error('unbekanntes Format');
        const bin = await readBytes(j.data, j.cut);
        const n = j.width * j.height;
        const px = new Uint16Array(n * 4);
        for (let i = 0; i < n; i++) {
          const e = bin[i * 4 + 3];
          const f = e > 0 ? Math.pow(2, e - 136) : 0;
          px[i * 4] = THREE.DataUtils.toHalfFloat(bin[i * 4] * f);
          px[i * 4 + 1] = THREE.DataUtils.toHalfFloat(bin[i * 4 + 1] * f);
          px[i * 4 + 2] = THREE.DataUtils.toHalfFloat(bin[i * 4 + 2] * f);
          px[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
        }
        const tex = new THREE.DataTexture(px, j.width, j.height, THREE.RGBAFormat, THREE.HalfFloatType);
        tex.colorSpace = THREE.LinearSRGBColorSpace;
        tex.minFilter = tex.magFilter = THREE.LinearFilter;
        tex.flipY = true;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.needsUpdate = true;
        const pmrem = new THREE.PMREMGenerator(renderer);
        const rt = pmrem.fromEquirectangular(tex);
        pmrem.dispose();
        tex.dispose();
        return rt.texture;
      }),
    path,
  );
}

/** Mittlere Farbe knapp über dem Horizont – damit der Nebel nahtlos in den Himmel übergeht. */
/**
 * Nacht-Maps: Das Himmelsfoto ist hell belichtet gespeichert (wirkt grau wie Dämmerung). Für eine dunkle,
 * blau-violette Stadtnacht wird es einmal beim Laden abgedunkelt und eingefärbt (Sterne bleiben sichtbar).
 */
export function nightSky(tex: THREE.Texture, tint: [number, number, number] = [0.3, 0.34, 0.56], cityGlow = true): THREE.Texture {
  const img = tex.image as HTMLImageElement | ImageBitmap | undefined;
  if (!img) return tex;
  try {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img as CanvasImageSource, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${Math.round(tint[0] * 255)},${Math.round(tint[1] * 255)},${Math.round(tint[2] * 255)})`;
    ctx.fillRect(0, 0, c.width, c.height);
    if (cityGlow) {
      // Lichtglocke der Stadt knapp über dem Horizont (violett)
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(0, c.height * 0.3, 0, c.height * 0.52);
      g.addColorStop(0, 'rgba(60,20,80,0)');
      g.addColorStop(1, 'rgba(60,22,78,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(0, c.height * 0.3, c.width, c.height * 0.22);
    }
    const t = new THREE.CanvasTexture(c);
    t.mapping = tex.mapping;
    t.colorSpace = tex.colorSpace;
    tex.dispose();
    return t;
  } catch {
    return tex;
  }
}

export function horizonColor(tex: THREE.Texture): THREE.Color | null {
  const img = tex.image as HTMLImageElement | ImageBitmap | undefined;
  if (!img) return null;
  try {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 32;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img as CanvasImageSource, 0, 0, 64, 32);
    const d = ctx.getImageData(0, 14, 64, 2).data; // Zeilen knapp über der Bildmitte (= Horizont)
    let r = 0,
      g = 0,
      b = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
    }
    const n = d.length / 4;
    return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch {
    return null;
  }
}
