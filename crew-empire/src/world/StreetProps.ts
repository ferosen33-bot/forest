// Kleinteile im Straßenraum: Kanaldeckel, Gullys mit Einlauf im Bordstein, Bushaltestellen
// (Glas, beleuchtete Werbetafel, Bank, Haltestellenschild) und Parkuhren.
// Alles instanziert – wenige Draw Calls, egal wie viele Teile.
import * as THREE from 'three';
import { canvasTexture, instanced, mergeTinted } from './MeshKit';

const flatOffset = { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };

export class StreetProps {
  readonly manholes: THREE.Matrix4[] = [];
  readonly drains: THREE.Matrix4[] = [];
  readonly busStops: THREE.Matrix4[] = [];
  readonly busSigns: THREE.Matrix4[] = [];
  readonly meters: THREE.Matrix4[] = [];
  private adMats: THREE.MeshStandardMaterial[] = [];

  build(group: THREE.Object3D, lite: boolean): void {
    if (this.manholes.length) {
      const m = new THREE.MeshStandardMaterial({ map: manholeTexture(), roughness: 0.55, metalness: 0.65, ...flatOffset });
      instanced(group, new THREE.CircleGeometry(0.46, lite ? 16 : 28).rotateX(-Math.PI / 2), m, this.manholes, false, true, 'manholes');
    }
    if (this.drains.length) {
      const m = new THREE.MeshStandardMaterial({ map: grateTexture(), roughness: 0.6, metalness: 0.6, ...flatOffset });
      // Gitterrost auf der Fahrbahn (lokal: lang entlang x, Bordstein bei +z)
      instanced(group, new THREE.PlaneGeometry(1.0, 0.42).rotateX(-Math.PI / 2).translate(0, 0, -0.21), m, this.drains, false, true, 'drains');
      // Einlauföffnung in der Bordsteinkante
      instanced(group, new THREE.BoxGeometry(1.1, 0.075, 0.02).translate(0, 0.07, 0.004), new THREE.MeshBasicMaterial({ color: '#050505' }), this.drains, false, false, 'drain-inlets');
    }
    if (this.busStops.length) this.buildBusStops(group, lite);
    if (this.meters.length) {
      const seg = lite ? 6 : 10;
      const g = mergeTinted([
        [new THREE.CylinderGeometry(0.09, 0.1, 0.03, seg).translate(0, 0.015, 0), '#3c4045'],
        [new THREE.CylinderGeometry(0.034, 0.038, 1.06, seg).translate(0, 0.55, 0), '#454a50'],
        [new THREE.BoxGeometry(0.11, 0.06, 0.11).translate(0, 1.08, 0), '#3c4045'],
        [new THREE.BoxGeometry(0.2, 0.32, 0.15).translate(0, 1.27, 0), '#5d7187'],
        [new THREE.CylinderGeometry(0.1, 0.1, 0.15, seg).rotateX(Math.PI / 2).translate(0, 1.4, 0), '#5d7187'],
        // Anzeige, Münz-/Kartenschlitz, Hinweisstreifen (nur die Vorderseite)
        [new THREE.PlaneGeometry(0.13, 0.09).translate(0, 1.33, 0.0755), '#0a0c0d'],
        [new THREE.PlaneGeometry(0.1, 0.035).translate(0, 1.22, 0.0755), '#c9ccd0'],
        [new THREE.PlaneGeometry(0.16, 0.05).translate(0, 1.15, 0.0755), '#e1b52a'],
      ]);
      instanced(group, g, new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.55, roughness: 0.45 }), this.meters, !lite, false, 'parking-meters');
    }
  }

  setNight(n: number): void {
    for (const m of this.adMats) m.emissiveIntensity = 0.35 + n * 1.4;
  }

  private buildBusStops(group: THREE.Object3D, lite: boolean): void {
    // lokal: Rückwand bei z = -0,7, offene Seite (+z) zur Straße, Breite 3,6 m entlang x
    const seg = lite ? 6 : 10;
    const frame: [THREE.BufferGeometry, string][] = [];
    for (const x of [-1.75, 1.75]) for (const z of [-0.7, 0.62]) frame.push([new THREE.CylinderGeometry(0.045, 0.045, 2.36, seg).translate(x, 1.18, z), '#6b7178']);
    frame.push(
      [new THREE.BoxGeometry(3.9, 0.06, 1.75).rotateX(0.05).translate(0, 2.42, -0.02), '#e9ecef'], // Dach
      [new THREE.BoxGeometry(3.9, 0.17, 0.05).translate(0, 2.36, 0.86), '#1e4f8a'], // Blende vorne
      [new THREE.BoxGeometry(3.6, 0.05, 0.05).translate(0, 0.22, -0.7), '#6b7178'], // Rahmen unten
      [new THREE.BoxGeometry(3.6, 0.05, 0.05).translate(0, 2.18, -0.7), '#6b7178'], // Rahmen oben
      [new THREE.BoxGeometry(2.3, 0.05, 0.36).translate(-0.35, 0.47, -0.47), '#a9adb2'], // Sitzfläche
      [new THREE.BoxGeometry(0.05, 0.45, 0.3).translate(-1.35, 0.23, -0.48), '#55595e'],
      [new THREE.BoxGeometry(0.05, 0.45, 0.3).translate(0.65, 0.23, -0.48), '#55595e'],
      [new THREE.BoxGeometry(0.14, 1.95, 1.2).translate(1.75, 1.2, -0.08), '#30343a'], // Werbevitrine
      [new THREE.BoxGeometry(0.05, 0.6, 0.05).translate(-0.8, 1.55, -0.66), '#30343a'], // Fahrplan-Halter
      [new THREE.BoxGeometry(0.52, 0.7, 0.02).translate(-0.8, 1.55, -0.68), '#f4f2ea'], // Fahrplan
    );
    instanced(group, mergeTinted(frame), new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.45, roughness: 0.5 }), this.busStops, true, true, 'bus-shelters');
    const glass = new THREE.MeshStandardMaterial({ color: '#cfe6ee', transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
    const gl = mergeTinted([
      [new THREE.PlaneGeometry(3.45, 1.92).translate(0, 1.2, -0.7), '#ffffff'],
      [new THREE.PlaneGeometry(1.25, 1.92).rotateY(Math.PI / 2).translate(-1.75, 1.2, -0.06), '#ffffff'],
    ]);
    gl.deleteAttribute('color');
    instanced(group, gl, glass, this.busStops, false, false, 'bus-glass');
    // Werbeplakat auf beiden Seiten der Vitrine (drei Motive im Wechsel)
    const posters = adTextures();
    posters.forEach((tex, p) => {
      const mats = this.busStops.filter((_, i) => i % posters.length === p);
      if (!mats.length) return;
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1, roughness: 0.25 });
      this.adMats.push(mat);
      const a = new THREE.PlaneGeometry(1.08, 1.8).rotateY(Math.PI / 2).translate(1.822, 1.2, -0.08);
      const b = new THREE.PlaneGeometry(1.08, 1.8).rotateY(-Math.PI / 2).translate(1.678, 1.2, -0.08);
      const g = new THREE.BufferGeometry();
      const merged = [a, b];
      const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
      let off = 0;
      for (const q of merged) {
        pos.push(...(q.getAttribute('position').array as Float32Array));
        nor.push(...(q.getAttribute('normal').array as Float32Array));
        uv.push(...(q.getAttribute('uv').array as Float32Array));
        for (const v of q.index!.array) idx.push(v + off);
        off += q.getAttribute('position').count;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      instanced(group, g, mat, mats, false, false, 'bus-ads');
    });
    // Haltestellenschild an der Bordsteinkante
    const pole = mergeTinted([
      [new THREE.CylinderGeometry(0.04, 0.045, 2.9, seg).translate(0, 1.45, 0), '#8a9096'],
      [new THREE.BoxGeometry(0.5, 0.64, 0.03).translate(0, 2.55, 0), '#e9ecef'],
    ]);
    instanced(group, pole, new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.5, roughness: 0.45 }), this.busSigns, true, false, 'bus-sign-poles');
    const signTex = busSignTexture();
    const face = new THREE.PlaneGeometry(0.46, 0.6).translate(0, 2.55, 0.017);
    const back = new THREE.PlaneGeometry(0.46, 0.6).rotateY(Math.PI).translate(0, 2.55, -0.017);
    const sg = new THREE.BufferGeometry();
    const parts = [face, back];
    sg.setAttribute('position', new THREE.Float32BufferAttribute(parts.flatMap((q) => [...(q.getAttribute('position').array as Float32Array)]), 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(parts.flatMap((q) => [...(q.getAttribute('normal').array as Float32Array)]), 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(parts.flatMap((q) => [...(q.getAttribute('uv').array as Float32Array)]), 2));
    sg.setIndex([...face.index!.array, ...[...back.index!.array].map((v) => v + 4)]);
    instanced(group, sg, new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 }), this.busSigns, false, false, 'bus-signs');
  }
}

function manholeTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (c) => {
    const C = 128;
    c.fillStyle = '#7d7a74'; // Betonring
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#26292b';
    c.beginPath();
    c.arc(C, C, 112, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#3a3d40';
    c.lineWidth = 5;
    for (const r of [104, 70]) { c.beginPath(); c.arc(C, C, r, 0, Math.PI * 2); c.stroke(); }
    // Rautenmuster als Rutschschutz
    c.save();
    c.beginPath();
    c.arc(C, C, 66, 0, Math.PI * 2);
    c.clip();
    c.strokeStyle = '#41454a';
    c.lineWidth = 3;
    for (let i = -256; i < 256; i += 14) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.stroke();
      c.beginPath(); c.moveTo(i + 256, 0); c.lineTo(i, 256); c.stroke();
    }
    c.restore();
    // Schrift im Ring
    c.fillStyle = '#4a4e52';
    c.font = 'bold 22px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = 'SOLARA BAY  ·  KANAL  ·  ';
    const step = (Math.PI * 2) / text.length;
    for (let i = 0; i < text.length; i++) {
      const a = i * step - Math.PI / 2;
      c.save();
      c.translate(C + Math.cos(a) * 87, C + Math.sin(a) * 87);
      c.rotate(a + Math.PI / 2);
      c.fillText(text[i], 0, 0);
      c.restore();
    }
    // Rost und Abnutzung
    for (let i = 0; i < 260; i++) {
      c.fillStyle = Math.random() < 0.5 ? 'rgba(120,70,40,0.18)' : 'rgba(200,200,200,0.08)';
      c.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 5, 2 + Math.random() * 5);
    }
  });
}

function grateTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 128, (c) => {
    c.fillStyle = '#6f6c66';
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#2b2d2f';
    c.fillRect(8, 8, 240, 112);
    c.fillStyle = '#060606';
    for (let x = 18; x < 240; x += 16) c.fillRect(x, 16, 9, 96);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = 'rgba(110,70,40,0.2)';
      c.fillRect(Math.random() * 256, Math.random() * 128, 3, 3);
    }
  });
}

function busSignTexture(): THREE.CanvasTexture {
  return canvasTexture(184, 240, (c) => {
    c.fillStyle = '#f2f2ee';
    c.fillRect(0, 0, 184, 240);
    c.fillStyle = '#1e4f8a';
    c.fillRect(8, 8, 168, 120);
    c.fillStyle = '#ffffff';
    c.font = 'bold 72px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('BUS', 92, 70);
    c.fillStyle = '#1b1b1b';
    c.font = 'bold 28px system-ui, sans-serif';
    c.fillText('Linie 4 · 12', 92, 160);
    c.font = '22px system-ui, sans-serif';
    c.fillText('Solara Transit', 92, 200);
  });
}

/** Drei erfundene Werbeplakate für die Vitrinen */
function adTextures(): THREE.CanvasTexture[] {
  const W = 240, H = 400;
  const make = (draw: (c: CanvasRenderingContext2D) => void) => canvasTexture(W, H, draw);
  const title = (c: CanvasRenderingContext2D, text: string, y: number, size: number, color: string) => {
    c.fillStyle = color;
    c.font = `900 ${size}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, W / 2, y);
  };
  return [
    make((c) => {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#ff3d6e'); g.addColorStop(1, '#ffb347');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      // Flasche
      c.fillStyle = 'rgba(255,255,255,0.92)';
      c.beginPath(); c.roundRect(92, 120, 56, 200, 20); c.fill();
      c.fillRect(108, 90, 24, 40);
      c.fillStyle = '#ff3d6e';
      c.fillRect(92, 200, 56, 40);
      title(c, 'SOLARA', 46, 42, '#ffffff');
      title(c, 'COLA', 84, 34, '#fff4c2');
      title(c, 'eiskalt am Strand', 360, 22, '#ffffff');
    }),
    make((c) => {
      c.fillStyle = '#16123a'; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 9; i++) {
        c.strokeStyle = `hsla(${190 + i * 14}, 90%, 60%, ${0.9 - i * 0.08})`;
        c.lineWidth = 4;
        c.beginPath();
        for (let x = 0; x <= W; x += 6) c.lineTo(x, 200 + Math.sin(x * 0.05 + i) * (20 + i * 6) - i * 4);
        c.stroke();
      }
      title(c, 'WAVE', 70, 64, '#38e8ff');
      title(c, '101.7 FM', 128, 30, '#ffffff');
      title(c, 'Bay Beats', 320, 30, '#ff74c8');
      title(c, 'rund um die Uhr', 358, 20, '#cfd3ff');
    }),
    make((c) => {
      c.fillStyle = '#eef1f4'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#121418';
      c.beginPath(); c.roundRect(70, 110, 100, 190, 18); c.fill();
      const g = c.createLinearGradient(78, 120, 162, 290);
      g.addColorStop(0, '#7b5cff'); g.addColorStop(1, '#ff5ab4');
      c.fillStyle = g;
      c.beginPath(); c.roundRect(77, 118, 86, 174, 12); c.fill();
      title(c, 'LUNA X', 56, 46, '#121418');
      title(c, 'Das neue Phone.', 336, 20, '#121418');
      title(c, 'Jetzt im Laden', 366, 18, '#7b5cff');
    }),
  ];
}
