/**
 * Gemeinsame Bausteine der Asset-Konverter (Waffen, Props). Werkzeuge werden vom Aufrufer übergeben, weil sie
 * nicht Teil der Projekt-Abhängigkeiten sind (siehe Kopf der Konverter).
 */

/** Liefert atlas(doc, id) mit dem übergebenen sharp-Modul. */
export function makeAtlas(sharp) {
  return atlas;

  /**
   * Fasst alle Materialien eines Modells zu einem zusammen: Texturen je Kanal (Grundfarbe, Normalen,
   * Rauheit/Metall) werden in ein Raster-Atlas gepackt, UVs entsprechend umgerechnet, Faktoren eingebacken.
   * Ergebnis: höchstens 3 Bilddateien und ein Draw Call je Waffe. Unsichtbare (Alpha 0) Teile entfallen.
   */
  async function atlas(doc, id, opts = {}) {
    const root = doc.getRoot();
    const prims = [];
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prims.push(prim);
    for (const prim of prims) {
      const m = prim.getMaterial();
      if (m && m.getAlphaMode() === 'BLEND' && m.getBaseColorFactor()[3] < 0.05) prim.dispose();
    }
    const live = prims.filter((p) => !p.isDisposed());
    const mats = [...new Set(live.map((p) => p.getMaterial()).filter(Boolean))].filter((m) => m.getAlphaMode() !== 'BLEND');
    if (mats.length < 2 && !mats.some((m) => m.getOcclusionTexture())) return;
    const g = Math.ceil(Math.sqrt(mats.length));
    // opts.px: feste Kantenlänge (große Modelle, die im Atlas sonst verwaschen wären)
    // opts.detail: Ego-Ansicht (Waffen) – mehr Auflösung je Material, damit der Atlas die Quelltexturen nicht verkleinert
    const S = opts.px ?? (opts.detail ? (g === 1 ? 1024 : 2048) : g <= 2 ? 1024 : g === 3 ? 1536 : 2048);
    const hasN = mats.some((m) => m.getNormalTexture());
    const lin2s = (c) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, c)), 1 / 2.2));
    async function build(size, cellImg, bg = { r: 128, g: 128, b: 128 }) {
      const c = Math.floor(size / g);
      const pad = Math.max(2, Math.round(c * 0.012));
      const parts = [];
      for (let i = 0; i < mats.length; i++) {
        const inner = c - 2 * pad;
        const img = await cellImg(mats[i], inner);
        const buf = await img.resize(inner, inner, { fit: 'fill' }).extend({ top: pad, bottom: pad, left: pad, right: pad, extendWith: 'copy' }).removeAlpha().png().toBuffer();
        parts.push({ input: buf, left: (i % g) * c, top: Math.floor(i / g) * c });
      }
      return sharp({ create: { width: size, height: size, channels: 3, background: bg } }).composite(parts).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
    }
    // Bild als 3-kanaliges RGB (auch Graustufen-Quellen), damit linear() je Kanal wirkt
    async function rgb(img, n) {
      const { data, info } = await sharp(img).resize(n, n, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let d = data;
      if (info.channels === 1) {
        d = Buffer.alloc(n * n * 3);
        for (let i = 0; i < n * n; i++) d[i * 3] = d[i * 3 + 1] = d[i * 3 + 2] = data[i];
      }
      return sharp(d, { raw: { width: n, height: n, channels: 3 } });
    }
    const solid = (r, gg, b) => sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: gg, b } } });
    const base = await build(S, async (m, n) => {
      const f = m.getBaseColorFactor();
      const t = m.getBaseColorTexture();
      if (!t) return solid(lin2s(f[0]), lin2s(f[1]), lin2s(f[2]));
      const k = [0, 1, 2].map((i) => Math.pow(f[i], 1 / 2.2));
      return sharp(await (await rgb(t.getImage(), n)).linear(k, [0, 0, 0]).png().toBuffer());
    });
    const mr = await build(S / 2, async (m, n) => {
      const t = m.getMetallicRoughnessTexture();
      const r = m.getRoughnessFactor(), me = m.getMetallicFactor();
      if (!t) return solid(255, Math.round(255 * r), Math.round(255 * me));
      return sharp(await (await rgb(t.getImage(), n)).linear([1, r, me], [0, 0, 0]).png().toBuffer());
    });
    const nrm = hasN
      ? await build(S / 2, async (m, n) => {
          const t = m.getNormalTexture();
          return t ? sharp(await (await rgb(t.getImage(), n)).png().toBuffer()) : solid(128, 128, 255);
        }, { r: 128, g: 128, b: 255 }) // leere Zellen: flache Normale (Grau wäre der Nullvektor → NaN im Shader)
      : null;
    // opts.glow: Leuchtflächen (Laternen, Bildschirme) als eigene Textur
    const glow =
      opts.glow && mats.some((m) => m.getEmissiveTexture() || Math.max(...m.getEmissiveFactor()) > 0)
        ? await build(S / 2, async (m, n) => {
            const f = m.getEmissiveFactor();
            const t = m.getEmissiveTexture();
            if (!t) return solid(lin2s(f[0]), lin2s(f[1]), lin2s(f[2]));
            const k = f.map((x) => Math.pow(x, 1 / 2.2));
            return sharp(await (await rgb(t.getImage(), n)).linear(k, [0, 0, 0]).png().toBuffer());
          }, { r: 0, g: 0, b: 0 })
        : null;
    // UVs in die Zellen umrechnen
    const c = 1 / g;
    const padF = Math.max(2, Math.round((S / g) * 0.012)) / S;
    let clamped = 0;
    for (const prim of live) {
      const i = mats.indexOf(prim.getMaterial());
      if (i < 0) continue;
      const pos = prim.getAttribute('POSITION');
      const src = prim.getAttribute('TEXCOORD_0');
      const out = new Float32Array(pos.getCount() * 2);
      const cx = (i % g) * c + padF, cy = Math.floor(i / g) * c + padF, w = c - 2 * padF;
      let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
      const uv = [0.5, 0.5];
      if (src) for (let k = 0; k < src.getCount(); k++) { src.getElement(k, uv); uMin = Math.min(uMin, uv[0]); uMax = Math.max(uMax, uv[0]); vMin = Math.min(vMin, uv[1]); vMax = Math.max(vMax, uv[1]); }
      const offU = src && Math.floor(uMin) === Math.floor(uMax - 1e-6) ? Math.floor(uMin) : 0;
      const offV = src && Math.floor(vMin) === Math.floor(vMax - 1e-6) ? Math.floor(vMin) : 0;
      for (let k = 0; k < pos.getCount(); k++) {
        if (src) src.getElement(k, uv);
        let u = uv[0] - offU, v = uv[1] - offV;
        if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) clamped++;
        u = Math.min(1, Math.max(0, u)); v = Math.min(1, Math.max(0, v));
        out[k * 2] = cx + u * w;
        out[k * 2 + 1] = cy + v * w;
      }
      prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(out).setBuffer(root.listBuffers()[0]));
    }
    const tex = (buf, name) => doc.createTexture(name).setImage(buf).setMimeType('image/jpeg');
    const mat = doc.createMaterial('atlas').setBaseColorTexture(tex(base, 'base')).setMetallicRoughnessTexture(tex(mr, 'mr')).setRoughnessFactor(1).setMetallicFactor(1).setDoubleSided(mats.some((m) => m.getDoubleSided()));
    if (nrm) mat.setNormalTexture(tex(nrm, 'normal'));
    if (glow) mat.setEmissiveTexture(tex(glow, 'glow')).setEmissiveFactor([1, 1, 1]);
    for (const ti of [mat.getBaseColorTextureInfo(), mat.getMetallicRoughnessTextureInfo(), mat.getNormalTextureInfo(), mat.getEmissiveTextureInfo()]) ti?.setWrapS(33071).setWrapT(33071);
    for (const prim of live) if (mats.includes(prim.getMaterial())) prim.setMaterial(mat);
    for (const m of mats) m.dispose();
    console.log(id, `Atlas ${mats.length} Materialien → ${S}px (${g}×${g})`, clamped ? `${clamped} UVs geklemmt` : '');
  }
}
