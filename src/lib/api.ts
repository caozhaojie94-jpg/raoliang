import type { Cue, Engine, Voice } from './types';

interface TtsError {
  error?: string;
}

export interface EngineAvailability {
  edge: boolean;
  offline: boolean;
  video?: boolean;
  lyrics?: boolean;
}

export interface SynthResult {
  blob: Blob;
  cues: Cue[];
  durationMs: number;
}

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as TtsError;
    if (data.error) return data.error;
  } catch {
    /* fall through */
  }
  return `请求失败（HTTP ${response.status}）`;
}

export async function fetchEngines(): Promise<EngineAvailability> {
  try {
    const response = await fetch('/api/engines');
    if (!response.ok) return { edge: true, offline: false };
    return (await response.json()) as EngineAvailability;
  } catch {
    return { edge: true, offline: false };
  }
}

export async function fetchVoices(engine: Engine): Promise<Voice[]> {
  const response = await fetch(`/api/voices?engine=${engine}`);
  if (!response.ok) throw new Error(await readError(response));
  const data = (await response.json()) as { voices: Voice[] };
  return data.voices;
}

function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Synthesize speech and capture the subtitle timeline in one round-trip.
 * The server answers with JSON: { audio (base64), mime, durationMs, cues }.
 */
export async function synthesize(text: string, voice: string, rate: number, engine: Engine): Promise<SynthResult> {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, rate, engine, includeTimings: true }),
  });
  if (!response.ok) throw new Error(await readError(response));

  const data = (await response.json()) as { audio: string; mime?: string; durationMs?: number; cues?: Cue[] };
  if (!data.audio) throw new Error('语音服务返回了空音频');
  const type = data.mime || (engine === 'offline' ? 'audio/wav' : 'audio/mpeg');
  return {
    blob: base64ToBlob(data.audio, type),
    cues: Array.isArray(data.cues) ? data.cues : [],
    durationMs: Number(data.durationMs) || 0,
  };
}

/**
 * Downloadable single-file song: MP3 with title, artist, cover and
 * synchronized lyrics (ID3v2.4 SYLT + USLT) embedded. WAV clips are
 * transcoded to MP3 on the server.
 */
export async function renderLyricMp3(
  clip: { text: string; duration: number; mime: string; cues?: Cue[]; blob: Blob },
): Promise<Blob> {
  const audio = await blobToBase64(clip.blob);
  const response = await fetch('/api/lyrics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio,
      mime: clip.mime,
      text: clip.text,
      durationMs: Math.round((clip.duration || 0) * 1000),
      cues: clip.cues ?? [],
      name: clip.text.slice(0, 24),
    }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength) throw new Error('歌词服务返回了空文件');
  return new Blob([buffer], { type: 'audio/mpeg' });
}

/** Render a portrait MP4 with the subtitle timeline burned into the picture. */
export async function renderSubtitleVideo(
  clip: { text: string; duration: number; mime: string; cues?: Cue[]; blob: Blob },
): Promise<Blob> {
  const audio = await blobToBase64(clip.blob);
  const response = await fetch('/api/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio,
      mime: clip.mime,
      text: clip.text,
      durationMs: Math.round((clip.duration || 0) * 1000),
      cues: clip.cues ?? [],
    }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength) throw new Error('视频服务返回了空文件');
  return new Blob([buffer], { type: 'video/mp4' });
}

/** Stable cache key for a (text, engine, voice, rate) tuple. */
export async function cacheKey(text: string, voice: string, rate: number, engine: Engine): Promise<string> {
  const raw = `${engine}|${voice}|${rate}|${text}`;
  const bytes = new TextEncoder().encode(raw);
  if (crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }
  let hash = 5381;
  for (const byte of bytes) hash = ((hash << 5) + hash + byte) | 0;
  return `${(hash >>> 0).toString(16)}-${raw.length}`;
}
