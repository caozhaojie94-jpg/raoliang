/**
 * Download ffmpeg (gyan.dev essentials build) into vendor/ffmpeg/ffmpeg.exe.
 * Only ffmpeg.exe is kept: it renders the subtitle MP4 export (libass + x264 + aac).
 *
 * Usage: node scripts/fetch-ffmpeg.mjs   (or: pnpm ffmpeg)
 * Set HTTPS_PROXY if GitHub / gyan.dev needs a proxy.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'vendor', 'ffmpeg');
const OUT_EXE = path.join(OUT_DIR, 'ffmpeg.exe');
const URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';

if (existsSync(OUT_EXE)) {
  console.log('ffmpeg already present:', OUT_EXE);
  process.exit(0);
}

console.log('downloading', URL);
const response = await fetch(URL);
if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`);
const zip = Buffer.from(await response.arrayBuffer());
console.log('downloaded', (zip.length / 1048576).toFixed(1), 'MB');

const tmp = await mkdtemp(path.join(os.tmpdir(), 'raoliang-ffmpeg-'));
try {
  const zipPath = path.join(tmp, 'ffmpeg.zip');
  await writeFile(zipPath, zip);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${tmp}' -Force`], { stdio: 'inherit' });
  const { readdir } = await import('node:fs/promises');
  const [buildDir] = (await readdir(tmp)).filter((name) => name !== 'ffmpeg.zip');
  const exe = path.join(tmp, buildDir, 'bin', 'ffmpeg.exe');
  await mkdir(OUT_DIR, { recursive: true });
  await copyFile(exe, OUT_EXE);
  console.log('ffmpeg ready:', OUT_EXE);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
