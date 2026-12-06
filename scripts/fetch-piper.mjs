/**
 * Download the Piper binary + a Chinese voice for the offline engine.
 * Tries GitHub / HuggingFace and their China mirrors.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, rm, stat, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import path from 'node:path';

const run = promisify(execFile);
const ROOT = process.cwd();
const VENDOR = path.join(ROOT, 'vendor', 'piper');
const VOICES = path.join(VENDOR, 'voices');
const TMP = path.join(ROOT, 'out', 'piper-dl');

const BINARIES = [
  'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip',
  'https://ghproxy.net/https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip',
];

const VOICE_BASES = [
  'https://huggingface.co/rhasspy/piper-voices/resolve/main/zh/zh_CN/huayan/medium/',
  'https://hf-mirror.com/rhasspy/piper-voices/resolve/main/zh/zh_CN/huayan/medium/',
];

const VOICE_FILES = ['zh_CN-huayan-medium.onnx', 'zh_CN-huayan-medium.onnx.json'];

async function download(url, dest) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(dest));
  const size = (await stat(dest)).size;
  if (size < 1024) throw new Error(`文件太小 (${size} bytes)`);
  return size;
}

async function firstOk(urls, dest, label) {
  for (const url of urls) {
    try {
      console.log(`下载 ${label}: ${url}`);
      const started = Date.now();
      const size = await download(url, dest);
      console.log(`  ok ${(size / 1024 / 1024).toFixed(1)} MB / ${((Date.now() - started) / 1000).toFixed(0)} s`);
      return;
    } catch (error) {
      console.warn(`  失败: ${error.message}`);
      await rm(dest, { force: true });
    }
  }
  throw new Error(`${label} 全部镜像都失败`);
}

await mkdir(VENDOR, { recursive: true });
await mkdir(VOICES, { recursive: true });
await mkdir(TMP, { recursive: true });

if (!(await readdir(VENDOR)).includes('piper')) {
  const zip = path.join(TMP, 'piper.zip');
  await firstOk(BINARIES, zip, 'piper.exe');
  await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${TMP}' -Force`]);
  const entries = await readdir(TMP);
  const dir = entries.find((name) => name.toLowerCase().startsWith('piper') && !name.endsWith('.zip'));
  if (!dir) throw new Error('解压后找不到 piper 目录');
  await rm(VENDOR, { recursive: true, force: true });
  await run('powershell', ['-NoProfile', '-Command', `Move-Item -LiteralPath '${path.join(TMP, dir)}' -Destination '${VENDOR}' -Force`]);
  console.log('piper ->', VENDOR);
}

for (const file of VOICE_FILES) {
  await mkdir(VOICES, { recursive: true });
  const dest = path.join(VOICES, file);
  const exists = await stat(dest).catch(() => null);
  if (exists && exists.size > 1024) {
    console.log(`已存在 ${file} (${(exists.size / 1024 / 1024).toFixed(1)} MB)`);
    continue;
  }
  await firstOk(VOICE_BASES.map((base) => base + file), dest, file);
}

console.log('完成。piper.exe:', path.join(VENDOR, 'piper.exe'));
