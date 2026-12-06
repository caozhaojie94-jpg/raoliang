import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

/** Characters allowed per synthesis request. Longer texts are split on sentence boundaries. */
const MAX_CHUNK = 1200;

export const LIMITS = {
  maxChars: 20000,
  maxChunk: MAX_CHUNK,
  maxRate: 100,
  minRate: -50,
};

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export function escapeXml(value) {
  return value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char]);
}

/**
 * Split long text into chunks that stay below the per-request limit.
 * Prefers sentence boundaries, then clause boundaries, then a hard cut.
 */
export function chunkText(text, max = MAX_CHUNK) {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!normalized) return [];

  const sentences = normalized.split(/(?<=[。！？!?；;\n])/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const sentence of sentences) {
    if (sentence.length > max) {
      pushCurrent();
      for (const piece of splitLongPiece(sentence, max)) chunks.push(piece);
      continue;
    }
    if (current.length + sentence.length > max) pushCurrent();
    current += sentence;
  }
  pushCurrent();
  return chunks;
}

function splitLongPiece(piece, max) {
  const clauses = piece.split(/(?<=[，,、：:）)])/).filter(Boolean);
  const out = [];
  let current = '';
  for (const clause of clauses) {
    if (clause.length > max) {
      if (current) out.push(current);
      current = '';
      for (let i = 0; i < clause.length; i += max) out.push(clause.slice(i, i + max));
      continue;
    }
    if (current.length + clause.length > max) {
      out.push(current);
      current = '';
    }
    current += clause;
  }
  if (current) out.push(current);
  return out;
}

function prosodyOptions(rate) {
  if (!rate) return undefined;
  const clamped = Math.max(LIMITS.minRate, Math.min(LIMITS.maxRate, Math.round(rate)));
  return { rate: `${clamped > 0 ? '+' : ''}${clamped}%` };
}

function synthesizeChunk(tts, text, rate) {
  return new Promise((resolve, reject) => {
    let stream;
    try {
      stream = tts.toStream(escapeXml(text), prosodyOptions(rate)).audioStream;
    } catch (error) {
      reject(error);
      return;
    }
    const buffers = [];
    stream.on('data', (data) => buffers.push(Buffer.from(data)));
    stream.on('error', reject);
    stream.on('close', () => resolve(Buffer.concat(buffers)));
  });
}

/**
 * Synthesize text to a single MP3 buffer. Long input is chunked and the
 * resulting MP3 frame sequences are concatenated.
 */
export async function synthesize({ text, voice, rate = 0 }) {
  const chunks = chunkText(text);
  if (!chunks.length) throw new Error('没有可合成的文本');

  const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 120000 });
  const parts = [];
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    for (const chunk of chunks) {
      const audio = await synthesizeChunk(tts, chunk, rate);
      if (!audio.length) throw new Error('语音服务返回了空音频，请稍后重试');
      parts.push(audio);
    }
  } finally {
    try {
      tts.close();
    } catch {
      /* ignore */
    }
  }
  return { audio: Buffer.concat(parts), chunks: chunks.length };
}

let voiceCache = { at: 0, voices: [] };
const VOICE_CACHE_MS = 6 * 60 * 60 * 1000;

export async function listVoices() {
  if (voiceCache.voices.length && Date.now() - voiceCache.at < VOICE_CACHE_MS) return voiceCache.voices;
  const voices = await new MsEdgeTTS().getVoices();
  const simplified = voices
    .map((v) => ({
      name: v.ShortName,
      locale: v.Locale,
      gender: v.Gender,
      friendlyName: v.FriendlyName,
    }))
    .sort((a, b) => a.locale.localeCompare(b.locale) || a.name.localeCompare(b.name));
  voiceCache = { at: Date.now(), voices: simplified };
  return simplified;
}
