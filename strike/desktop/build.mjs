/**
 * Baut das Windows-Programm (auch unter Linux möglich): node build.mjs [--platform=win32|linux] [--server=https://…] [--appid=123] [--zip]
 * Vorher: npm run build -w @strike/web. Ergebnis: desktop/dist/<Ordner>, bereit für SteamPipe (steam/*.vdf) oder als ZIP.
 */
import { packager } from '@electron/packager';
import { FuseV1Options, FuseVersion, flipFuses } from '@electron/fuses';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = import.meta.dirname;
const { readConfig } = createRequire(import.meta.url)('./app/config.cjs');
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const platform = arg('platform') ?? 'win32';
const pkg = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8'));
const web = path.join(here, '../apps/web/dist');
if (!existsSync(path.join(web, 'index.html'))) throw new Error('Erst die Oberfläche bauen: npm run build -w @strike/web');

// Angaben aus strike.json, auf der Befehlszeile überschreibbar
const raw = JSON.parse(readFileSync(path.join(here, 'strike.json'), 'utf8'));
const wanted = { steamAppId: Number(arg('appid') ?? raw.steamAppId) || 0, server: arg('server') ?? raw.server ?? '' };
const config = readConfig(JSON.stringify(wanted));
if (wanted.server && !config.server) throw new Error(`Server-Adresse ungültig (https nötig): ${wanted.server}`);

const work = path.join(here, 'dist/.vorbereitet');
rmSync(work, { recursive: true, force: true });
const game = path.join(work, 'game');
mkdirSync(game, { recursive: true });
// Quellzuordnungen bleiben zu Hause: Sie enthalten den Quelltext
cpSync(web, game, { recursive: true, filter: (f) => !f.endsWith('.map') });
writeFileSync(path.join(work, 'strike.json'), JSON.stringify(config, null, 2));

const native = platform === 'win32' ? 'win64' : 'linux64';
// Zur Laufzeit gebraucht wird nur steamworks.js, davon nur die Dateien für dieses Betriebssystem
const steamBin = '/node_modules/steamworks.js/dist/';
const skip = (f) => /^\/(dist|test|steam|build\.mjs|strike\.json)($|\/)|package-lock\.json$/.test(f) || f.endsWith('.lib') || (f.startsWith('/node_modules/') && !`${f}/`.startsWith('/node_modules/steamworks.js/')) || (f.startsWith(steamBin) && !f.startsWith(steamBin + native));
const [out] = await packager({
  dir: here,
  out: path.join(here, 'dist'),
  overwrite: true,
  platform,
  arch: 'x64',
  name: pkg.productName,
  executableName: platform === 'win32' ? 'PROJECT STRIKE' : 'project-strike',
  appVersion: pkg.version,
  appCopyright: `PROJECT STRIKE ${pkg.version}`,
  icon: path.join(here, 'app/icon.ico'),
  win32metadata: { CompanyName: pkg.author, FileDescription: pkg.productName, ProductName: pkg.productName, InternalName: 'project-strike', OriginalFilename: 'PROJECT STRIKE.exe' },
  asar: { unpack: '**/*.{node,dll,so}' },
  prune: true,
  extraResource: [game, path.join(work, 'strike.json')],
  ignore: skip,
});

// Das Programm soll sich nicht als allgemeines Node benutzen lassen und nur das eigene Paket starten
const exe = path.join(out, platform === 'win32' ? 'PROJECT STRIKE.exe' : 'project-strike');
await flipFuses(exe, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.EnableCookieEncryption]: true,
});
// Nur Deutsch und Englisch: Die übrigen Sprachdateien von Chromium (Menüs, die es hier nicht gibt) entfallen
const locales = path.join(out, 'locales');
for (const f of readdirSync(locales)) if (!/^(de|en-US)\.pak$/.test(f)) rmSync(path.join(locales, f));
cpSync(path.join(here, 'node_modules/steamworks.js/LICENSE'), path.join(out, 'LICENSE.steamworks.js.txt'));
rmSync(work, { recursive: true, force: true });

const size = (d) => readdirSync(d, { withFileTypes: true, recursive: true }).reduce((n, f) => n + (f.isFile() ? statSync(path.join(f.parentPath, f.name)).size : 0), 0);
console.log(`${out}\n${(size(out) / 1e6).toFixed(0)} MB · Steam-App ${config.steamAppId || 'keine'} · Server ${config.server || 'keiner (nur Offline-Modi)'}`);

// Bauanleitung für SteamPipe: Depot = App-Nummer + 1 (so legt Steam es von selbst an), sonst --depot=…
if (config.steamAppId && platform === 'win32') {
  const dir = path.join(here, 'dist/steam');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, 'ausgabe'), { recursive: true });
  const depot = Number(arg('depot')) || config.steamAppId + 1;
  const file = path.join(dir, `app_build_${config.steamAppId}.vdf`);
  // Pfade relativ zu dieser Datei. SetLive bleibt weg: Freigeben ist ein bewusster Schritt im Partnerportal
  writeFileSync(
    file,
    `"AppBuild"
{
\t"AppID" "${config.steamAppId}"
\t"Desc" "PROJECT STRIKE ${pkg.version}"
\t"ContentRoot" "..\\${path.basename(out)}\\"
\t"BuildOutput" "ausgabe\\"
\t"Depots"
\t{
\t\t"${depot}"
\t\t{
\t\t\t"FileMapping"
\t\t\t{
\t\t\t\t"LocalPath" "*"
\t\t\t\t"DepotPath" "."
\t\t\t\t"recursive" "1"
\t\t\t}
\t\t}
\t}
}
`,
  );
  console.log(`Für SteamPipe: ${file} (Depot ${depot})`);
}
if (process.argv.includes('--zip')) {
  const zip = path.join(here, 'dist', `project-strike-${pkg.version}-${platform === 'win32' ? 'windows' : platform}.zip`);
  rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', '-1', zip, path.basename(out)], { cwd: path.dirname(out) });
  console.log(`${zip}  ${(statSync(zip).size / 1e6).toFixed(0)} MB`);
}
