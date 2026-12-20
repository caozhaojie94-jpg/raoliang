import type { Clip, Cue } from './types';

/**
 * Client-side fallback timeline for older clips saved before cues existed.
 * Mirrors the server's estimateCues (server/timeline.mjs): sentence splitting
 * weighted by characters and punctuation pauses, spread over the known duration.
 */

const PUNCT_WEIGHT: Record<string, number> = {
  '。': 1.6, '！': 1.6, '？': 1.6, '!': 1.6, '?': 1.6, '…': 1.4, '.': 0.8,
};
const CLAUSE_WEIGHT: Record<string, number> = {
  '，': 0.9, ',': 0.9, '、': 0.6, '；': 0.9, ';': 0.9, '：': 0.7, ':': 0.7,
};
const ASCII_ALNUM = /[A-Za-z0-9]/;

function charWeight(ch: string): number {
  if (PUNCT_WEIGHT[ch]) return PUNCT_WEIGHT[ch];
  if (CLAUSE_WEIGHT[ch]) return CLAUSE_WEIGHT[ch];
  if (/\s/.test(ch)) return 0.15;
  if (ASCII_ALNUM.test(ch)) return 0.42;
  if (ch.charCodeAt(0) < 128) return 0.2;
  return 1;
}

function splitTextToLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const pieces = normalized.split(/(?<=[。！？!?…\n])/).map((s) => s.trim()).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const piece of pieces) {
    const parts = piece.length > 32 ? piece.split(/(?<=[，,、；;：:])/) : [piece];
    for (const part of parts) {
      if (current && (current + part).length > 22) {
        lines.push(current.trim());
        current = '';
      }
      current += part;
      const trimmed = current.trim();
      if (current.length >= 16 || (trimmed.length >= 8 && /[。！？!?…]$/.test(trimmed))) {
        lines.push(trimmed);
        current = '';
      }
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines.filter(Boolean);
}

export function estimateCues(text: string, durationMs: number): Cue[] {
  const lines = splitTextToLines(text);
  if (!lines.length || !durationMs || durationMs <= 0) return [];
  const weights = lines.map((line) => Array.from(line).reduce((sum, ch) => sum + charWeight(ch), 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const cues: Cue[] = [];
  let cursor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const start = cursor;
    cursor += (durationMs * weights[i]) / total;
    cues.push({ start: Math.round(start), end: Math.round(cursor), text: lines[i] });
  }
  if (cues.length) cues[cues.length - 1].end = Math.round(durationMs);
  return cues;
}

/** Cues for a clip: stored ones, or an estimate for clips saved before cues existed. */
export function clipCues(clip: Pick<Clip, 'text' | 'duration' | 'cues'> | null | undefined): Cue[] {
  if (!clip) return [];
  if (clip.cues?.length) return clip.cues;
  return estimateCues(clip.text || '', Math.round((clip.duration || 0) * 1000));
}
