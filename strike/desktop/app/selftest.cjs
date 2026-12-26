/**
 * Selbsttest des fertigen Programms: „PROJECT STRIKE.exe“ --selbsttest=<Ordner>
 * Startet das Spiel, geht auf die Insel, legt Bilder und einen Bericht in den Ordner und beendet sich.
 * Exitcode 0 = die Insel wurde dargestellt und keine Datei hat gefehlt.
 */
const fs = require('node:fs');
const path = require('node:path');

async function run({ app, win, dir, log }) {
  const wc = win.webContents;
  const report = { version: app.getVersion(), plattform: `${process.platform} ${process.arch}`, chromium: process.versions.chrome, ok: false, schritte: [], fehler: [] };
  const t0 = Date.now();
  const step = (name) => report.schritte.push({ name, nach: Math.round((Date.now() - t0) / 100) / 10 });
  wc.on('console-message', (d) => (d.level === 'error' || d.level === 'warning') && report.fehler.length < 50 && report.fehler.push(String(d.message).slice(0, 300)));
  const js = (code) => wc.executeJavaScript(code, true);
  const until = async (code, sec) => {
    for (const end = Date.now() + sec * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) if (await js(code).catch(() => false)) return true;
    throw new Error(`Zeit abgelaufen: ${code.slice(0, 90)}`);
  };
  /** Speichert das Bild und gibt zurück, wie unterschiedlich hell es ist: Ein leeres oder ein Ladebild bleibt unter 20 */
  const shot = async (name) => {
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
    const b = img.toBitmap();
    let n = 0,
      sum = 0,
      sq = 0;
    for (let i = 0; i < b.length; i += 4 * 97) {
      const l = (b[i] + 2 * b[i + 1] + b[i + 2]) / 4;
      n++;
      sum += l;
      sq += l * l;
    }
    return Math.round(Math.sqrt(sq / n - (sum / n) ** 2) * 10) / 10;
  };
  const frames = (count) => js(`new Promise((ok) => { let n = 0; const t = performance.now(); const f = () => (++n > ${count} ? ok((performance.now() - t) / ${count}) : requestAnimationFrame(f)); requestAnimationFrame(f); })`);
  const has = (id) => `!!document.querySelector('[data-testid="${id}"]')`;
  const click = (id) => js(`document.querySelector('[data-testid="${id}"]')?.click()`);
  try {
    report.grafik = await app.getGPUInfo('basic').then((g) => g.gpuDevice?.map((d) => d.deviceString || `${d.vendorId}:${d.deviceId}`)).catch(() => []);
    await until(`${has('title')} || ${has('notice-ok')}`, 60);
    if (await js(has('notice-ok'))) await click('notice-ok');
    await until(has('title'), 30);
    step('Titelbild');
    await new Promise((r) => setTimeout(r, 1500));
    await shot('titel');
    // Mit eingetragenem Server als Gast anmelden, sonst direkt los
    if (await js(has('login-form'))) {
      await js(`(() => { const i = document.querySelector('[data-testid="login-name"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Selbsttest'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await new Promise((r) => setTimeout(r, 300));
      await click('login-submit');
      step('als Gast angemeldet');
    } else await click('enter-hub');
    await until(`${has('hub-people')} && !${has('loading')}`, 420);
    step('Insel');
    report.leute = await js(`document.querySelector('[data-testid="hub-people"]').textContent`);
    report.millisekundenJeBild = Math.round(await frames(12));
    report.kontrast = await shot('insel');
    report.bild = await js(`(() => { const c = document.querySelector('canvas'); const g = document.createElement('canvas').getContext('webgl2'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return { breite: c?.width, hoehe: c?.height, treiber: x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '' }; })()`);
    if (report.kontrast < 20) throw new Error('Das Bild der Insel ist leer');
    const lost = report.fehler.find((f) => /HTTP \d|nicht geladen|konnte.* nicht|Refused|Content Security|violates/i.test(f));
    if (lost) throw new Error(`Es fehlt etwas: ${lost}`);
    report.ok = true;
  } catch (e) {
    report.abbruch = e.message;
    await shot('abbruch').catch(() => undefined);
  }
  fs.writeFileSync(path.join(dir, 'bericht.json'), JSON.stringify(report, null, 2));
  log('Selbsttest:', report.ok ? 'bestanden' : `fehlgeschlagen (${report.abbruch})`);
  app.exit(report.ok ? 0 : 1);
}

module.exports = { run };
