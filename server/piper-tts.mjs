import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PIPER_DIR = path.resolve(HERE, '..', 'vendor', 'piper');
const PIPER_EXE = path.join(PIPER_DIR, 'piper.exe');

const VOICES = [
  {
    name: 'zh-CN-huayan',
    label: '花颜',
    file: 'zh_CN-huayan-medium.onnx',
    locale: 'zh-CN',
    gender: 'Female',
  },
];

const isAscii = (value) => /^[\x00-\x7F]*$/.test(value);

/**
 * Piper is a Rust binary with two quirks on Windows:
 *  1. it crashes (0xC0000409) when its own path or the model path has non-ASCII chars;
 *  2. its stdout is opened in text mode, so writing WAV to '-' mangles every 0x0A byte.
 * So we mirror the engine to an ASCII folder and write the WAV to a real file.
 */
function cacheCandidates() {
  return [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'RaoLiang', 'engine'),
    process.env.PUBLIC && path.join(process.env.PUBLIC, 'RaoLiang', 'engine'),
    'C:\\RaoLiangEngine',
  ].filter((item) => item && isAscii(item));
}

function scratchCandidates() {
  return [
    path.join(os.homedir(), '.raoliang', 'tts'),
    path.join(os.tmpdir(), 'raoliang-tts'),
    'C:\\RaoLiangWork',
  ].filter((item) => item && isAscii(item));
}

let resolvedDir;
let scratchDir;

export async function resolvePiperDir() {
  if (resolvedDir !== undefined) return resolvedDir;

  if (isAscii(PIPER_DIR) && existsSync(PIPER_EXE)) {
    resolvedDir = PIPER_DIR;
    return resolvedDir;
  }

  for (const candidate of cacheCandidates()) {
    try {
      const model = path.join(candidate, 'voices', VOICES[0].file);
      const existing = await stat(model).catch(() => null);
      if (!existing || existing.size < 1024 * 1024) {
        await mkdir(candidate, { recursive: true });
        await cp(PIPER_DIR, candidate, { recursive: true, force: true });
      }
      if (existsSync(path.join(candidate, 'piper.exe'))) {
        resolvedDir = candidate;
        return resolvedDir;
      }
    } catch {
      /* try the next candidate */
    }
  }

  resolvedDir = null;
  return resolvedDir;
}

async function resolveScratchDir() {
  if (scratchDir !== undefined) return scratchDir;
  for (const candidate of scratchCandidates()) {
    try {
      await mkdir(candidate, { recursive: true });
      const probe = path.join(candidate, `.probe-${process.pid}`);
      await writeFile(probe, 'ok');
      await rm(probe, { force: true });
      scratchDir = candidate;
      return scratchDir;
    } catch {
      /* try the next candidate */
    }
  }
  scratchDir = null;
  return scratchDir;
}

export async function isPiperAvailable() {
  const dir = await resolvePiperDir();
  if (!dir) return false;
  return VOICES.some((voice) => existsSync(path.join(dir, 'voices', voice.file)));
}

export function listPiperVoices() {
  return VOICES.map((voice) => ({
    name: voice.name,
    label: voice.label,
    locale: voice.locale,
    gender: voice.gender,
  }));
}

/** Repair the CRLF inserted by piper's text-mode stdout (fallback path only). */
function repairTextMode(buffer) {
  const out = Buffer.allocUnsafe(buffer.length);
  let offset = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] === 0x0d && buffer[i + 1] === 0x0a) continue;
    out[offset++] = buffer[i];
  }
  return out.subarray(0, offset);
}

function runPiper({ dir, modelFile, text, rate, outFile }) {
  const modelPath = path.join(dir, 'voices', modelFile);
  const lengthScale = Math.min(2, Math.max(0.5, 1 / (1 + (Number(rate) || 0) / 100)));
  const target = outFile ?? '-';

  return new Promise((resolve, reject) => {
    const child = spawn(
      path.join(dir, 'piper.exe'),
      ['-m', modelPath, '-f', target, '-q', '--length_scale', lengthScale.toFixed(3)],
      { cwd: dir, windowsHide: true },
    );

    const chunks = [];
    let stderr = '';

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('离线合成超时'));
    }, 120000);

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `piper 退出码 ${code}`));
        return;
      }
      resolve({ stdout: Buffer.concat(chunks), stderr });
    });

    child.stdin.on('error', () => {
      /* piper may close stdin early */
    });
    child.stdin.write(`${text}\n`);
    child.stdin.end();
  });
}

export async function synthesizeOffline({ text, voice, rate }) {
  const dir = await resolvePiperDir();
  if (!dir) throw new Error('离线语音引擎不可用');

  const voiceDef = VOICES.find((item) => item.name === voice) ?? VOICES[0];

  // Preferred: real file output, byte-exact.
  const scratch = await resolveScratchDir();
  if (scratch) {
    const outFile = path.join(scratch, `tts-${Date.now()}-${Math.random().toString(16).slice(2, 8)}.wav`);
    try {
      await runPiper({ dir, modelFile: voiceDef.file, text, rate, outFile });
      const audio = await readFile(outFile);
      if (audio.length > 44 && audio.subarray(0, 4).toString('latin1') === 'RIFF') {
        return { audio, mime: 'audio/wav', chunks: 1 };
      }
    } catch {
      // Some environments block piper's file writes; fall through to stdout capture.
    } finally {
      void rm(outFile, { force: true });
    }
  }

  // Fallback: stdout capture, repairing the CRLF translation.
  const { stdout } = await runPiper({ dir, modelFile: voiceDef.file, text, rate });
  const audio = repairTextMode(stdout);
  if (audio.length <= 44) throw new Error('离线合成返回空音频');
  return { audio, mime: 'audio/wav', chunks: 1 };
}
