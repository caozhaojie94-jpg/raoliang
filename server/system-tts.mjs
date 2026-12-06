import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SAPI_VOICE = 'Microsoft Huihui Desktop';

export function isSapiAvailable() {
  return process.platform === 'win32' && existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
}

export function listSapiVoices() {
  return [
    { name: 'zh-CN-huihui', label: '慧慧（系统）', locale: 'zh-CN', gender: 'Female' },
  ];
}

export async function synthesizeSapi({ text, rate }) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'raoliang-sapi-'));
  const inFile = path.join(dir, 'in.txt');
  const outFile = path.join(dir, 'out.wav');

  const sapiRate = Math.max(-10, Math.min(10, Math.round((Number(rate) || 0) / 10)));

  try {
    await writeFile(inFile, text, 'utf8');

    const script = [
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      `try { $s.SelectVoice('${SAPI_VOICE}') } catch {};`,
      `$s.Rate = ${sapiRate};`,
      `$s.SetOutputToWaveFile('${outFile}');`,
      `$s.Speak([IO.File]::ReadAllText('${inFile}', [Text.Encoding]::UTF8));`,
      '$s.Dispose();',
    ].join(' ');

    await new Promise((resolve, reject) => {
      const child = spawn(
        'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { windowsHide: true },
      );

      let stderr = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('系统语音合成超时'));
      }, 90000);

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(null);
        else reject(new Error(stderr.trim() || `系统语音退出码 ${code}`));
      });
    });

    const audio = await readFile(outFile);
    if (!audio.length) throw new Error('系统语音返回空音频');
    return { audio, mime: 'audio/wav', chunks: 1 };
  } finally {
    void rm(dir, { recursive: true, force: true });
  }
}
