// Fenster mit echter Raumtiefe ("Interior Mapping").
// Hinter jedem Fenster wird im Shader ein Zimmer per Strahl berechnet: Rückwand, Seitenwände,
// Boden, Decke, dazu Möbel, Vorhänge und Jalousien. Das Zimmer verschiebt sich mit dem Blickwinkel
// wie ein echter Raum – ohne ein einziges zusätzliches Dreieck.
// Wo Glas ist, sagt die Rauheitskarte der Fassade (Glas = sehr glatt).
import * as THREE from 'three';

export type InteriorKind = 'home' | 'office' | 'shop';

export interface InteriorOptions {
  kind: InteriorKind;
  /** Meter pro Texturkachel */
  tileW: number;
  tileH: number;
  /** Fensterachsen × Geschosse pro Kachel */
  cols: number;
  rows: number;
  /** Fensteröffnung in der Zelle (0..1, y von unten): x0, y0, x1, y1 */
  win: [number, number, number, number];
  /** Zellen pro Raum (Großraumbüros sind breiter als ein Fenster) */
  group?: number;
  depth: number;
  /** Glasfarbe (getöntes Glas bei Bürotürmen) */
  tint?: THREE.ColorRepresentation;
  /** Tiefe der Fensterlaibung in Metern (0 = Glas bündig, z. B. Vorhangfassade) */
  reveal?: number;
  lite: boolean;
}

/** gemeinsame Werte für alle Fenster: Tageslicht, Nacht und Zeit (TV-Flimmern) */
export const INTERIOR_UNIFORMS = {
  imDay: { value: 0.5 },
  imNight: { value: 0 },
  imTime: { value: 0 },
};

const f = (n: number) => n.toFixed(4);

const COMMON = /* glsl */ `
uniform float imDay;
uniform float imNight;
uniform float imTime;
float imGlass = 0.0;
varying vec3 vIwPos;
varying vec3 vIwN;
float imHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float imBox(vec2 p, vec2 a, vec2 b) { return step(a.x, p.x) * step(p.x, b.x) * step(a.y, p.y) * step(p.y, b.y); }
vec3 imPick(float h, vec3 a, vec3 b, vec3 c, vec3 d) {
  return h < 0.25 ? a : h < 0.5 ? b : h < 0.75 ? c : d;
}
`;

function roomCode(o: InteriorOptions): string {
  const cellW = o.tileW / o.cols;
  const cellH = o.tileH / o.rows;
  const gx = o.group ?? 1;
  const W = cellW * gx;
  const H = cellH;
  const D = o.depth;
  const tint = new THREE.Color(o.tint ?? '#ffffff');
  const lite = o.lite ? 1 : 0;
  // Zimmerinhalt je Gebäudeart. Eingaben: hp (Trefferpunkt im Raum, Meter), face (0 Rückwand,
  // 1 Seitenwand, 2 Boden, 3 Decke), s1..s4 Zufall pro Raum. Ausgaben: alb (Farbe), glow (Eigenlicht).
  const content: Record<InteriorKind, string> = {
    home: /* glsl */ `
      vec3 wallC = imPick(s1, vec3(0.86, 0.82, 0.74), vec3(0.72, 0.80, 0.82), vec3(0.88, 0.74, 0.66), vec3(0.78, 0.78, 0.74));
      if (face == 0) {
        alb = wallC;
        // Tür in der Rückwand
        if (imBox(hp.xy, vec2(RW * 0.66, 0.0), vec2(RW * 0.66 + 0.85, 2.05)) > 0.5) alb = imPick(s2, vec3(0.45, 0.32, 0.22), vec3(0.9), vec3(0.32, 0.24, 0.18), vec3(0.8, 0.78, 0.72));
        // Bild mit Rahmen
        else if (s3 > 0.35 && imBox(hp.xy, vec2(RW * 0.18, 1.25), vec2(RW * 0.18 + 0.9, 1.9)) > 0.5) {
          alb = imBox(hp.xy, vec2(RW * 0.18 + 0.05, 1.3), vec2(RW * 0.18 + 0.85, 1.85)) > 0.5
            ? imPick(fract(s3 * 7.0), vec3(0.2, 0.45, 0.6), vec3(0.85, 0.55, 0.25), vec3(0.3, 0.5, 0.3), vec3(0.75, 0.3, 0.35))
            : vec3(0.12);
        }
        // Fußleiste
        if (hp.y < 0.09) alb = vec3(0.92);
      } else if (face == 1) {
        alb = wallC * 0.94;
        // Regal an einer Seitenwand
        if (s4 > 0.55 && hp.z > RD * 0.3 && hp.z < RD * 0.75 && hp.y < 1.9) {
          alb = vec3(0.35, 0.26, 0.2);
          float shelf = fract(hp.y / 0.38);
          if (shelf > 0.12 && hp.y > 0.1) alb = imPick(imHash(floor(hp.zy * vec2(8.0, 2.6))), vec3(0.6, 0.2, 0.15), vec3(0.15, 0.3, 0.5), vec3(0.8, 0.75, 0.6), vec3(0.2, 0.4, 0.25)) * 0.8;
        }
        if (hp.y < 0.09) alb = vec3(0.92);
      } else if (face == 2) {
        // Holzdielen oder Fliesen, dazu ein Teppich
        float plank = imHash(vec2(floor(hp.x * 5.0), floor(hp.z * 0.7 + fract(hp.x * 5.0 * 0.37) * 3.0)));
        alb = s2 < 0.6 ? vec3(0.42, 0.28, 0.18) * (0.8 + 0.35 * plank) : vec3(0.78, 0.76, 0.72) * (0.9 + 0.1 * step(0.04, fract(hp.x / 0.6)) * step(0.04, fract(hp.z / 0.6)));
        if (s3 < 0.6 && imBox(hp.xz, vec2(RW * 0.2, RD * 0.25), vec2(RW * 0.8, RD * 0.75)) > 0.5) alb = imPick(fract(s3 * 13.0), vec3(0.55, 0.15, 0.12), vec3(0.2, 0.25, 0.4), vec3(0.7, 0.65, 0.55), vec3(0.3, 0.3, 0.32));
      } else {
        alb = vec3(0.9, 0.89, 0.86);
      }
    `,
    office: /* glsl */ `
      if (face == 0) {
        alb = vec3(0.82, 0.83, 0.84);
        // Glaswand zum Flur / Whiteboard
        if (imBox(hp.xy, vec2(RW * 0.15, 1.0), vec2(RW * 0.15 + 1.8, 2.0)) > 0.5) alb = vec3(0.97);
        if (fract(hp.x / 3.0) < 0.05) alb = vec3(0.5);
      } else if (face == 1) {
        alb = vec3(0.78, 0.79, 0.8);
      } else if (face == 2) {
        alb = vec3(0.30, 0.32, 0.36) * (0.85 + 0.25 * imHash(floor(hp.xz * 6.0)));
      } else {
        // Rasterdecke mit Leuchtpaneelen
        vec2 g = fract(hp.xz / 0.6);
        alb = vec3(0.88) * (0.85 + 0.15 * step(0.05, g.x) * step(0.05, g.y));
        vec2 pg = fract(hp.xz / vec2(2.4, 1.8));
        if (pg.x < 0.25 && pg.y < 0.33) { alb = vec3(1.0); glow = vec3(1.0, 0.98, 0.92) * 3.2 * lit; }
      }
    `,
    shop: /* glsl */ `
      vec3 brand = imPick(s1, vec3(0.95, 0.55, 0.2), vec3(0.2, 0.55, 0.85), vec3(0.9, 0.3, 0.55), vec3(0.25, 0.7, 0.5));
      if (face == 0 || face == 1) {
        float along = face == 0 ? hp.x : hp.z;
        alb = imPick(fract(s2 * 3.3), vec3(0.78, 0.74, 0.68), vec3(0.62, 0.66, 0.7), vec3(0.8, 0.78, 0.74), vec3(0.55, 0.45, 0.38));
        if (hp.y > 2.4) alb = face == 0 ? brand * 0.85 : alb;
        else if (hp.y > 0.12 && hp.y < 2.2) {
          // Regalwand: Holzrahmen alle 1,2 m, Böden alle 45 cm, Waren in verschiedenen Größen
          float bay = fract(along / 1.2);
          float row = floor(hp.y / 0.45);
          float shelfY = fract(hp.y / 0.45);
          float slot = floor(along / 0.24);
          float item = imHash(vec2(slot + s2 * 50.0, row + s3 * 20.0));
          float itemH = 0.45 + 0.45 * fract(item * 7.3);
          float gap = fract(along / 0.24);
          vec3 prod = imPick(item, brand, vec3(0.92, 0.9, 0.85), vec3(0.8, 0.22, 0.2), vec3(0.22, 0.32, 0.6)) * (0.7 + 0.35 * fract(item * 3.1));
          // Etikett unten am Produkt, Glanzstreifen oben
          if (shelfY > 0.1 && shelfY < 0.18) prod *= 1.25;
          alb = vec3(0.12, 0.1, 0.09);
          if (shelfY > 0.08 && shelfY < 0.1 + itemH * 0.85 && gap > 0.1 && gap < 0.92 && fract(item * 13.0) > 0.12) alb = prod;
          if (shelfY < 0.07) alb = vec3(0.55, 0.42, 0.3);
          if (bay < 0.03) alb = vec3(0.45, 0.34, 0.24);
        }
        if (hp.y < 0.12) alb = vec3(0.2);
      } else if (face == 2) {
        vec2 t = fract(hp.xz / 0.6);
        float chk = mod(floor(hp.x / 0.6) + floor(hp.z / 0.6), 2.0);
        alb = mix(vec3(0.82, 0.8, 0.77), vec3(0.62, 0.6, 0.58), chk * step(0.5, s4)) * (0.92 + 0.08 * step(0.03, t.x) * step(0.03, t.y));
      } else {
        alb = vec3(0.92);
        if (fract(hp.z / 1.6) < 0.1 && hp.x > 0.4 && hp.x < RW - 0.4) { alb = vec3(1.0); glow = vec3(1.0, 0.97, 0.9) * 2.2; }
      }
    `,
  };

  // Möbel auf einer Ebene mitten im Raum (verdecken den Raum dahinter)
  const furniture: Record<InteriorKind, string> = {
    home: /* glsl */ `
      float zf = RD * (0.32 + 0.3 * s4);
      float tf = zf / rd.z;
      if (tf < t) {
        vec3 pf = ro + rd * tf;
        float a0 = RW * (0.08 + 0.3 * fract(s4 * 5.7));
        vec3 fab = imPick(fract(s2 * 9.1), vec3(0.32, 0.36, 0.42), vec3(0.55, 0.45, 0.35), vec3(0.22, 0.32, 0.26), vec3(0.6, 0.58, 0.55));
        float hitF = 0.0; vec3 fc = vec3(0.0);
        if (s4 < 0.35) {
          // Sofa mit Lehne und Armlehnen
          if (imBox(pf.xy, vec2(a0, 0.05), vec2(a0 + 1.9, 0.45)) > 0.5) { hitF = 1.0; fc = fab * (0.85 + 0.15 * step(0.5, fract((pf.x - a0) / 0.63))); }
          if (imBox(pf.xy, vec2(a0, 0.45), vec2(a0 + 1.9, 0.85)) > 0.5) { hitF = 1.0; fc = fab * 0.8; }
          if (imBox(pf.xy, vec2(a0 - 0.15, 0.05), vec2(a0, 0.62)) + imBox(pf.xy, vec2(a0 + 1.9, 0.05), vec2(a0 + 2.05, 0.62)) > 0.5) { hitF = 1.0; fc = fab * 0.7; }
        } else if (s4 < 0.6) {
          // Tisch mit Stehlampe daneben
          if (imBox(pf.xy, vec2(a0, 0.72), vec2(a0 + 1.4, 0.78)) > 0.5) { hitF = 1.0; fc = vec3(0.38, 0.27, 0.18); }
          if (imBox(pf.xy, vec2(a0 + 0.05, 0.0), vec2(a0 + 0.1, 0.72)) + imBox(pf.xy, vec2(a0 + 1.3, 0.0), vec2(a0 + 1.35, 0.72)) > 0.5) { hitF = 1.0; fc = vec3(0.3, 0.22, 0.15); }
          float lx = a0 + 1.75;
          if (imBox(pf.xy, vec2(lx - 0.02, 0.0), vec2(lx + 0.02, 1.45)) > 0.5) { hitF = 1.0; fc = vec3(0.15); }
          if (imBox(pf.xy, vec2(lx - 0.2, 1.4), vec2(lx + 0.2, 1.7)) > 0.5) { hitF = 1.0; fc = vec3(0.95, 0.9, 0.8); fglow = vec3(1.0, 0.75, 0.45) * 3.0 * lit; }
        } else if (s4 < 0.8) {
          // Zimmerpflanze im Topf
          vec2 c = vec2(a0 + 0.3, 0.95);
          float r = length((pf.xy - c) * vec2(1.0, 0.8)) + 0.08 * sin(atan(pf.y - c.y, pf.x - c.x) * 9.0);
          if (r < 0.42) { hitF = 1.0; fc = vec3(0.16, 0.34, 0.14) * (0.7 + 0.5 * imHash(floor(pf.xy * 18.0))); }
          if (imBox(pf.xy, vec2(a0 + 0.12, 0.0), vec2(a0 + 0.48, 0.42)) > 0.5) { hitF = 1.0; fc = vec3(0.7, 0.45, 0.3); }
        }
        if (hitF > 0.5) { alb = fc; hp = pf; face = 4; ao = 0.85; }
      }
    `,
    office: /* glsl */ `
      float zf = RD * 0.38;
      float tf = zf / rd.z;
      if (tf < t) {
        vec3 pf = ro + rd * tf;
        float hitF = 0.0; vec3 fc = vec3(0.0);
        float seg = fract(pf.x / 1.6);
        // Schreibtischreihe mit Trennwänden und Bildschirmen
        if (pf.y < 1.15 && pf.y > 0.76) { if (seg < 0.04 || seg > 0.96) { hitF = 1.0; fc = vec3(0.5, 0.52, 0.55); } }
        if (imBox(pf.xy, vec2(-1.0, 0.72), vec2(99.0, 0.76)) > 0.5) { hitF = 1.0; fc = vec3(0.85, 0.84, 0.82); }
        if (pf.y < 0.72 && (seg < 0.03 || seg > 0.97)) { hitF = 1.0; fc = vec3(0.3); }
        if (seg > 0.3 && seg < 0.62 && pf.y > 0.8 && pf.y < 1.12) {
          hitF = 1.0; fc = vec3(0.04);
          if (seg > 0.32 && seg < 0.6 && pf.y > 0.83 && pf.y < 1.1) fglow = vec3(0.45, 0.65, 1.0) * 1.6 * lit * step(0.3, imHash(vec2(floor(pf.x / 1.6), s2)));
        }
        if (hitF > 0.5) { alb = fc; hp = pf; face = 4; ao = 0.9; }
      }
    `,
    shop: /* glsl */ `
      float zf = RD * 0.36;
      float tf = zf / rd.z;
      if (tf < t) {
        vec3 pf = ro + rd * tf;
        float hitF = 0.0; vec3 fc = vec3(0.0);
        // Ladentheke mit Kasse
        float cx0 = RW * (s4 < 0.5 ? 0.05 : 0.5);
        if (imBox(pf.xy, vec2(cx0, 0.0), vec2(cx0 + RW * 0.45, 1.0)) > 0.5) { hitF = 1.0; fc = pf.y > 0.94 ? vec3(0.85) : brand * 0.7; }
        if (imBox(pf.xy, vec2(cx0 + 0.25, 1.0), vec2(cx0 + 0.6, 1.3)) > 0.5) { hitF = 1.0; fc = vec3(0.08); fglow = vec3(0.4, 0.8, 1.0) * 0.8; }
        // Warenständer in der Raummitte
        float rx0 = RW * (s4 < 0.5 ? 0.62 : 0.1);
        if (imBox(pf.xy, vec2(rx0, 0.0), vec2(rx0 + 1.1, 1.35)) > 0.5) {
          hitF = 1.0;
          float sy = fract(pf.y / 0.45);
          float item = imHash(vec2(floor(pf.x / 0.14), floor(pf.y / 0.45) + s3 * 9.0));
          fc = sy < 0.1 ? vec3(0.7) : imPick(item, brand, vec3(0.9), vec3(0.85, 0.25, 0.2), vec3(0.25, 0.35, 0.6)) * 0.85;
        }
        if (hitF > 0.5) { alb = fc; hp = pf; face = 4; ao = 0.95; }
      }
    `,
  };

  // Vorhänge, Jalousien oder Rollos direkt hinter der Scheibe
  const treatment: Record<InteriorKind, string> = {
    home: /* glsl */ `
      float tsel = fract(s3 * 3.7 + s1);
      vec3 cloth = imPick(fract(s2 * 5.3), vec3(0.88, 0.86, 0.8), vec3(0.75, 0.62, 0.5), vec3(0.55, 0.6, 0.66), vec3(0.85, 0.8, 0.7));
      if (tsel < 0.4) {
        // zwei Vorhänge mit Falten
        float wl = 0.14 + 0.2 * fract(s4 * 7.1);
        float wr = 0.14 + 0.2 * fract(s4 * 3.3);
        if (wc.x < wl || wc.x > 1.0 - wr) { cover = 1.0; cov = cloth * (0.72 + 0.28 * sin(wc.x * 70.0)); }
      } else if (tsel < 0.7) {
        // Jalousie halb heruntergelassen
        float lvl = 0.25 + 0.6 * fract(s4 * 11.3);
        if (wc.y > 1.0 - lvl) { cover = 1.0; cov = vec3(0.86, 0.85, 0.82) * (0.78 + 0.22 * step(0.35, fract(wc.y * 26.0))); }
      } else if (tsel < 0.8) {
        // Rollo mit Zugschnur
        float lvl = 0.15 + 0.5 * fract(s4 * 4.1);
        if (wc.y > 1.0 - lvl) { cover = 1.0; cov = cloth * (wc.y > 1.0 - lvl + 0.02 ? 0.95 : 0.6); }
      }
    `,
    office: /* glsl */ `
      if (fract(s3 * 2.9) < 0.3) {
        float lvl = 0.2 + 0.5 * fract(s4 * 6.1);
        if (wc.y > 1.0 - lvl) { cover = 1.0; cov = vec3(0.8, 0.8, 0.78) * (0.82 + 0.18 * step(0.3, fract(wc.y * 34.0))); }
      }
    `,
    shop: ``,
  };

  const litFrac = o.kind === 'office' ? 0.62 : o.kind === 'shop' ? 1.0 : 0.45;
  const lamp = o.kind === 'home'
    ? 'imPick(fract(s1 * 17.0), vec3(1.0, 0.72, 0.42), vec3(1.0, 0.8, 0.55), vec3(1.0, 0.9, 0.75), vec3(0.85, 0.9, 1.0))'
    : 'vec3(1.0, 0.97, 0.9)';

  return /* glsl */ `
  {
    float imR = texture2D(roughnessMap, vRoughnessMapUv).g;
    float imMask = 1.0 - smoothstep(0.07, 0.13, imR);
    if (imMask > 0.002) {
      const float RW = ${f(W)};
      const float RH = ${f(H)};
      const float RD = ${f(D)};
      vec2 imG = vMapUv * vec2(${f(o.cols)}, ${f(o.rows)});
      vec2 cellId = floor(imG);
      vec2 imC = fract(imG);
      vec3 imN = normalize(vIwN);
      vec3 imT = vec3(imN.z, 0.0, -imN.x); // Richtung, in der u wächst
      vec3 imO = vIwPos - imT * (lbOrigU * ${f(o.tileW)});
      vec2 wallKey = floor(imO.xz * 0.5 + 0.37) * 0.173 + imN.xz * 7.1;
      vec2 roomId = vec2(floor(imG.x / ${f(gx)}), cellId.y);
      float s1 = imHash(roomId + wallKey);
      float s2 = imHash(roomId * 1.7 + wallKey + 3.1);
      float s3 = imHash(cellId * 2.3 + wallKey + 7.7);
      float s4 = imHash(roomId * 0.9 + wallKey + 11.3);
      float sLit = imHash(roomId * 3.1 + wallKey + 5.5);
      float lit = step(sLit, ${f(litFrac)});

      vec3 imV = normalize(vIwPos - cameraPosition);
      vec3 rd = vec3(dot(imV, imT), imV.y, -dot(imV, imN));
      rd.z = max(rd.z, 0.03);
      rd.x = abs(rd.x) < 1e-4 ? 1e-4 : rd.x;
      rd.y = abs(rd.y) < 1e-4 ? 1e-4 : rd.y;
      vec3 RS = vec3(RW, RH, RD);
      vec3 ro = vec3(fract(imG.x / ${f(gx)}) * RW, imC.y * RH, 0.0);
      vec3 tv = (step(0.0, rd) * RS - ro) / rd;
      float t = min(min(tv.x, tv.y), tv.z);
      vec3 hp = ro + rd * t;
      int face = tv.z <= min(tv.x, tv.y) ? 0 : (tv.x <= tv.y ? 1 : (rd.y < 0.0 ? 2 : 3));
      // weiche Schatten in den Raumecken
      float ao;
      if (face == 0) ao = min(min(hp.x, RW - hp.x), min(hp.y, RH - hp.y));
      else if (face == 1) ao = min(min(hp.z, RD - hp.z), min(hp.y, RH - hp.y));
      else ao = min(min(hp.x, RW - hp.x), RD - hp.z);
      ao = 0.5 + 0.5 * smoothstep(0.0, 0.7, ao);
      vec3 alb = vec3(0.8);
      vec3 glow = vec3(0.0);
      vec3 fglow = vec3(0.0);
      ${content[o.kind]}
      #if ${lite} == 0
      ${furniture[o.kind]}
      #endif

      // Licht im Raum: tagsüber vom Fenster her (nach hinten dunkler), nachts Lampen
      float depthK = exp(-hp.z * ${o.kind === 'shop' ? '0.05' : '0.28'});
      float floorK = face == 3 ? 0.55 : 1.0;
      vec3 dayL = vec3(1.0, 0.98, 0.95) * imDay * (0.35 + 0.65 * depthK) * floorK;
      vec3 lampPos = vec3(RW * 0.5, RH - 0.2, RD * 0.5);
      float ld = length(hp - lampPos);
      vec3 lampC = ${lamp};
      float nightK = ${o.kind === 'shop' ? '1.0' : 'imNight'};
      vec3 lampL = lampC * lit * nightK * (${o.kind === 'shop' ? '1.05' : '1.2'} / (1.0 + 0.18 * ld * ld)) * (face == 3 ? 0.7 : 1.0);
      // Fernseher in manchen dunklen Wohnungen
      vec3 tvL = vec3(0.0);
      ${o.kind === 'home' ? `
      if (lit < 0.5 && fract(s2 * 13.7) < 0.22) {
        float fl = 0.55 + 0.25 * sin(imTime * 9.0 + s1 * 40.0) + 0.2 * sin(imTime * 23.0 + s3 * 17.0);
        tvL = vec3(0.35, 0.5, 1.0) * fl * imNight * 0.9 * exp(-0.35 * (RD - hp.z));
      }` : ''}
      vec3 rad = alb * ao * (dayL + lampL + tvL) + glow + fglow;
      rad *= vec3(${f(tint.r)}, ${f(tint.g)}, ${f(tint.b)});

      // Vorhänge / Jalousien an der Scheibe (von außen beleuchtet, nachts von innen durchscheinend)
      vec2 wc = (imC - vec2(${f(o.win[0])}, ${f(o.win[1])})) / vec2(${f(o.win[2] - o.win[0])}, ${f(o.win[3] - o.win[1])});
      float cover = 0.0;
      vec3 cov = vec3(0.0);
      ${treatment[o.kind]}
      vec3 covGlow = cov * (lampC * lit * imNight * 0.55 + tvL * 0.3);
      vec3 inner = mix(rad, covGlow, cover);
      imGlass = imMask * (1.0 - cover);
      totalEmissiveRadiance = mix(totalEmissiveRadiance, inner, imMask);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.0), cov * 0.85, cover), imMask);
      roughnessFactor = mix(roughnessFactor, mix(0.04, 0.85, cover), imMask);
      metalnessFactor = mix(metalnessFactor, 0.0, imMask);
    }
  }
  `;
}

/**
 * Fensterlaibung per Parallaxe: Das Fenster sitzt `reveal` Meter tief in der Wand. Für jeden Punkt der
 * Öffnung wird der Blickstrahl verfolgt: trifft er die zurückgesetzte Fensterebene, wird dort die Textur
 * (Rahmen, Glas, Raum) gelesen; trifft er vorher eine Seite, den Sturz oder die Fensterbank, wird die Wand
 * mit passender Normale und Eckverschattung gezeichnet. Alle Textur-Koordinaten werden dafür verschoben.
 */
function revealCode(o: InteriorOptions): string {
  const R = o.reveal ?? 0;
  const cw = o.tileW / o.cols, ch = o.tileH / o.rows;
  const E = 0.04; // gemalter Rahmen um das Glas gehört mit in die Öffnung
  const h0x = o.win[0] * cw - E, h0y = o.win[1] * ch - E, h1x = o.win[2] * cw + E, h1y = o.win[3] * ch + E;
  const uvs = [['USE_MAP', 'vMapUv'], ['USE_NORMALMAP', 'vNormalMapUv'], ['USE_ROUGHNESSMAP', 'vRoughnessMapUv'], ['USE_EMISSIVEMAP', 'vEmissiveMapUv']];
  return /* glsl */ `
float lbSide = -1.0;   // -1 Wand oder Fensterebene, 0 Seite, 1 Sturz, 2 Fensterbank
float lbDepth = 0.0;   // Tiefe des Treffpunkts in der Laibung (m)
float lbEdge = 1.0;    // Abstand des Treffpunkts auf der Fensterebene zum Rand (m)
vec3 lbN = vec3(0.0);  // Weltnormale der Laibungsfläche
float lbOrigU = 0.0;
${uvs.map(([d, v]) => `#ifdef ${d}
vec2 lb_${v};
#endif`).join('\n')}
void lbCompute() {
  vec2 d = vec2(0.0);
  #ifdef USE_MAP
  lbOrigU = vMapUv.x;
  #if ${R > 0 ? 1 : 0} == 1
  const vec2 CS = vec2(${f(cw)}, ${f(ch)});
  const vec2 H0 = vec2(${f(h0x)}, ${f(h0y)});
  const vec2 H1 = vec2(${f(h1x)}, ${f(h1y)});
  const float R = ${f(R)};
  vec2 c = fract(vMapUv * vec2(${f(o.cols)}, ${f(o.rows)})) * CS;
  if (c.x > H0.x && c.x < H1.x && c.y > H0.y && c.y < H1.y) {
    vec3 N = normalize(vIwN);
    vec3 T = vec3(N.z, 0.0, -N.x);
    vec3 V = normalize(vIwPos - cameraPosition);
    vec3 rd = vec3(dot(V, T), V.y, -dot(V, N));
    if (rd.z > 0.02) {
      float tz = R / rd.z;
      float tx = abs(rd.x) < 1e-5 ? 1e9 : ((rd.x > 0.0 ? H1.x : H0.x) - c.x) / rd.x;
      float ty = abs(rd.y) < 1e-5 ? 1e9 : ((rd.y > 0.0 ? H1.y : H0.y) - c.y) / rd.y;
      float tm = min(tz, min(tx, ty));
      vec2 hit = c + rd.xy * tm;
      vec2 target = hit;
      lbDepth = tm * rd.z;
      if (tm >= tz) {
        lbEdge = min(min(hit.x - H0.x, H1.x - hit.x), min(hit.y - H0.y, H1.y - hit.y));
      } else if (tx <= ty) {
        lbSide = 0.0;
        lbN = rd.x > 0.0 ? -T : T;
        target = vec2(rd.x > 0.0 ? H1.x + 0.07 : H0.x - 0.07, hit.y);
      } else {
        lbSide = rd.y > 0.0 ? 1.0 : 2.0;
        lbN = vec3(0.0, rd.y > 0.0 ? -1.0 : 1.0, 0.0);
        target = vec2(hit.x, rd.y > 0.0 ? H1.y + 0.07 : H0.y - 0.07);
      }
      d = (target - c) / vec2(${f(o.tileW)}, ${f(o.tileH)});
    }
  }
  #endif
  #endif
${uvs.map(([dd, v]) => `  #ifdef ${dd}
  lb_${v} = ${v} + d;
  #endif`).join('\n')}
}
${uvs.map(([d, v]) => `#ifdef ${d}
#define ${v} lb_${v}
#endif`).join('\n')}
`;
}

/** Fügt einem Fassaden-Material Räume hinter den Fenstern hinzu. */
export function addInteriors(mat: THREE.MeshStandardMaterial, o: InteriorOptions): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, INTERIOR_UNIFORMS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIwPos;\nvarying vec3 vIwN;')
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        vIwPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vIwN = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <uv_pars_fragment>', `#include <uv_pars_fragment>\n${revealCode(o)}`)
      .replace('void main() {', 'void main() {\n  lbCompute();')
      // Laibung: eigene Normale (Seite, Sturz, Bank) und Verschattung zur Scheibe hin
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (lbSide >= 0.0) normal = normalize((viewMatrix * vec4(lbN, 0.0)).xyz);`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (lbSide >= 0.0) diffuseColor.rgb *= mix(0.95, 0.55, clamp(lbDepth / ${f(Math.max(0.01, o.reveal ?? 0))}, 0.0, 1.0)) * (lbSide > 1.5 ? 1.08 : 1.0);
        else if (lbDepth > 0.0) diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.22, lbEdge));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${roomCode(o)}`)
      // Spiegelungen in der Scheibe etwas schwächer, damit man in die Räume sieht
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 1.0 - imGlass * 0.3;');
  };
  mat.customProgramCacheKey = () => `${prevKey()}|im-${o.kind}-${o.tileW}-${o.cols}-${o.win.join(',')}-${o.lite}-${o.reveal ?? 0}`;
  mat.needsUpdate = true;
}
