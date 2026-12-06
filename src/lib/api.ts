import type { Engine, Voice } from './types';

interface TtsError {
  error?: string;
}

export interface EngineAvailability {
  edge: boolean;
  offline: boolean;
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

export async function synthesize(text: string, voice: string, rate: number, engine: Engine): Promise<Blob> {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, rate, engine }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength) throw new Error('语音服务返回了空音频');
  const type = response.headers.get('content-type') ?? (engine === 'offline' ? 'audio/wav' : 'audio/mpeg');
  return new Blob([buffer], { type });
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
