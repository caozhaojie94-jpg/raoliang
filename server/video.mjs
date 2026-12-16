import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAss } from './timeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(HERE, '..');
const FFMPEG_DIR = path.join(APP_DIR, 'vendor', 'ffmpeg');
const FFMPEG_EXE = path.join(FFMPEG_DIR, 'ffmpeg.exe');

export const VIDEO_WIDTH = 720;
export const VIDEO_HEIGHT = 1280;
export const VIDEO_FPS = 12;

export function isVideoAvailable() {
  return existsSync(FFMPEG_EXE);
}

/**
 * Where ffmpeg may create its scratch files. Some locked-down Windows setups
 * deny child processes writing under the user profile, so we also try the
 * app's own folder (writable in the portable distribution).
 */
function scratchRoots() {
  return [
    path.join(APP_DIR, '.video-tmp'),
    path.join(os.homedir(), '.raoliang', 'video'),
    path.join(os.tmpdir(), 'raoliang-video'),
  ];
}

function runFfmpeg(args, cwd, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_EXE, args, { cwd, windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('视频生成超时'));
    }, timeoutMs);

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 20000) stderr = stderr.slice(-20000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(null);
      else {
        const err = new Error(`ffmpeg 退出码 ${code}: ${stderr.trim().split('\n').slice(-3).join(' | ')}`);
        err.isWriteFailure = /Permission denied|Access is denied|Error opening output/i.test(stderr);
        reject(err);
      }
    });
  });
}

/** Convert a WAV buffer to MP3 (needed so lyrics can be embedded in ID3 tags). */
export async function transcodeToMp3(wav) {
  if (!isVideoAvailable()) throw new Error('缺少 ffmpeg，无法转换离线音频');
  let lastError = null;
  for (const root of scratchRoots()) {
    let workDir;
    try {
      await mkdir(root, { recursive: true });
      workDir = await mkdtemp(path.join(root, 'job-'));
    } catch (error) {
      lastError = error;
      continue;
    }
    try {
      await writeFile(path.join(workDir, 'in.wav'), wav);
      await runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-i', 'in.wav', '-codec:a', 'libmp3lame', '-b:a', '128k', 'out.mp3'], workDir);
      const mp3 = await readFile(path.join(workDir, 'out.mp3'));
      if (!mp3.length) throw new Error('ffmpeg 输出为空');
      return mp3;
    } catch (error) {
      lastError = error;
      if (!error?.isWriteFailure) throw error;
    } finally {
      void rm(workDir, { recursive: true, force: true });
    }
  }
  throw lastError ?? new Error('音频转换失败');
}

/**
 * Render an audio buffer into an MP4 with burned-in subtitles.
 * @returns {Promise<Buffer>} mp4 bytes
 */
export async function renderSubtitleVideo({ audio, mime, cues, durationMs, header, headerMs }) {
  if (!isVideoAvailable()) throw new Error('视频组件未安装（缺少 vendor/ffmpeg/ffmpeg.exe）');
  if (!cues?.length) throw new Error('没有可用的字幕时间轴');
  if (!audio?.length) throw new Error('缺少音频数据');

  const isWav = /wav|wave/i.test(mime || '') || audio.subarray(0, 4).toString('latin1') === 'RIFF';
  const audioName = isWav ? 'audio.wav' : 'audio.mp3';
  const ass = buildAss(cues, { width: VIDEO_WIDTH, height: VIDEO_HEIGHT, header, headerMs });
  const seconds = Math.max(0.5, (durationMs || cues[cues.length - 1].end) / 1000);

  let lastError = null;
  for (const root of scratchRoots()) {
    let workDir;
    try {
      await mkdir(root, { recursive: true });
      workDir = await mkdtemp(path.join(root, 'job-'));
    } catch (error) {
      lastError = error;
      continue;
    }

    try {
      await writeFile(path.join(workDir, audioName), audio);
      await writeFile(path.join(workDir, 'subs.ass'), ass, 'utf8');

      const args = [
        '-y',
        '-hide_banner',
        '-loglevel', 'error',
        '-f', 'lavfi',
        '-i', `color=c=0x0e1116:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:r=${VIDEO_FPS}`,
        '-i', audioName,
        '-vf', "ass=subs.ass:fontsdir='C\\:/Windows/Fonts'",
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-tune', 'stillimage',
        '-crf', '30',
        '-pix_fmt', 'yuv420p',
        '-r', String(VIDEO_FPS),
        '-c:a', 'aac',
        '-b:a', '128k',
        '-shortest',
        '-t', seconds.toFixed(3),
        '-movflags', '+faststart',
        'out.mp4',
      ];

      await runFfmpeg(args, workDir);
      const mp4 = await readFile(path.join(workDir, 'out.mp4'));
      if (!mp4.length) throw new Error('ffmpeg 输出为空');
      return mp4;
    } catch (error) {
      lastError = error;
      if (!error?.isWriteFailure) throw error;
      // Writing is not allowed here; try the next scratch root.
    } finally {
      void rm(workDir, { recursive: true, force: true });
    }
  }

  throw lastError ?? new Error('视频生成失败');
}
