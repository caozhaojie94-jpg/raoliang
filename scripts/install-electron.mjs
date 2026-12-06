/**
 * Fetch the Electron binary without @electron/get (which can stall behind a slow
 * mirror). Downloads the official win32-x64 zip, unpacks it into
 * node_modules/electron/dist and writes path.txt.
 *
 * Usage: node scripts/install-electron.mjs
 */
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import path from 'node:path';

const run = promisify(execFile);
const ROOT = process.cwd();
const ELECTRON_DIR = path.join(ROOT, 'node_modules', 'electron');
const DIST = path.join(ELECTRON_DIR, 'dist');
const ZIP = path.join(ROOT, '.electron-download.zip');

const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );

const version = JSON.parse(await readFile(path.join(ELECTRON_DIR, 'package.json'), 'utf8')).version;

if (await exists(path.join(DIST, 'electron.exe'))) {
  console.log(`electron ${version} 已就绪：${DIST}`);
  process.exit(0);
}

const file = `electron-v${version}-win32-x64.zip`;
const mirrors = [
  process.env.ELECTRON_MIRROR,
  'https://npmmirror.com/mirrors/electron/',
  'https://github.com/electron/electron/releases/download/v',
].filter(Boolean);

let lastError = null;
for (const mirror of mirrors) {
  const base = mirror.endsWith('/') ? mirror : `${mirror}/`;
  const url = base.includes('github.com') ? `${base}${version}/${file}` : `${base}${version}/${file}`;
  console.log(`下载 ${url}`);
  const started = Date.now();
  try {
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(ZIP));
    const size = (await import('node:fs')).statSync(ZIP).size;
    console.log(`完成 ${(size / 1024 / 1024).toFixed(1)} MB / ${((Date.now() - started) / 1000).toFixed(1)} s`);

    await rm(DIST, { recursive: true, force: true });
    await mkdir(DIST, { recursive: true });
    await run('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${ZIP}' -DestinationPath '${DIST}' -Force`,
    ]);
    await writeFile(path.join(ELECTRON_DIR, 'path.txt'), 'electron.exe', 'utf8');
    await rm(ZIP, { force: true });
    console.log(`electron ${version} 安装完成：${path.join(DIST, 'electron.exe')}`);
    process.exit(0);
  } catch (error) {
    lastError = error;
    console.error(`失败：${error.message}`);
    await rm(ZIP, { force: true });
  }
}

console.error('全部镜像都失败了：', lastError?.message);
process.exit(1);
