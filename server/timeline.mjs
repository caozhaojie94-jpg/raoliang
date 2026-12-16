/**
 * Subtitle timeline helpers.
 *
 * Edge TTS gives us word boundaries (ms offsets). Piper / SAPI / old clips do
 * not, so we fall back to a character-weighted estimate over the known audio
 * duration. Both paths produce the same cue shape: [{ start, end, text }] in ms.
 */

const SENTENCE_END = /[。！？!?…]+$/;
const CLAUSE_END = /[，,、；;：:]+$/;
const ASCII_ALNUM = /[A-Za-z0-9]/;

function joinWords(words) {
  let out = '';
  for (const word of words) {
    const piece = word.s;
    if (!piece) continue;
    if (out && ASCII_ALNUM.test(out[out.length - 1]) && ASCII_ALNUM.test(piece[0])) out += ' ';
    out += piece;
  }
  return out.trim();
}

/**
 * Group word boundaries into readable caption lines.
 * WordBoundary items carry no punctuation, so when the original text is
 * available we slice caption text out of it to keep commas / full stops.
 */
export function cuesFromWords(words, durationMs, sourceText = '') {
  const list = (words ?? []).filter((w) => w && typeof w.s === 'string' && w.s.trim());
  if (!list.length) return [];

  // Map each word back to its character offsets in the original text.
  const text = typeof sourceText === 'string' ? sourceText : '';
  let located = null;
  if (text) {
    let cursor = 0;
    const found = [];
    let ok = true;
    for (const word of list) {
      const idx = text.indexOf(word.s, cursor);
      if (idx < 0) {
        ok = false;
        break;
      }
      found.push({ ...word, a: idx, b: idx + word.s.length });
      cursor = idx + word.s.length;
    }
    if (ok) located = found;
  }

  const cues = [];
  let current = [];
  let length = 0;

  const flush = (nextWord) => {
    if (!current.length) return;
    const start = Math.max(0, Math.round(current[0].t));
    const last = current[current.length - 1];
    const lastEnd = Math.max(start + 200, Math.round((last.t ?? 0) + (last.d ?? 0)));
    let display;
    if (located) {
      const a = current[0].a;
      const b = nextWord ? nextWord.a : text.length;
      display = text.slice(a, b).replace(/\s+/g, ' ').trim();
    } else {
      display = joinWords(current);
    }
    cues.push({ start, end: lastEnd, text: display });
    current = [];
    length = 0;
  };

  for (let i = 0; i < list.length; i += 1) {
    const word = located ? located[i] : list[i];
    current.push(word);
    if (located) {
      length = word.b - current[0].a;
    } else {
      length += word.s.length;
    }
    const next = i + 1 < list.length ? (located ? located[i + 1] : list[i + 1]) : null;
    const gap = located && next ? text.slice(word.b, next.a) : '';
    const sentence = located ? /[。！？!?…]/.test(gap) : SENTENCE_END.test(word.s);
    const clause = located ? /[，,、；;：:]/.test(gap) : CLAUSE_END.test(word.s);
    const atEnd = !next;
    if (atEnd || sentence || (clause && length >= 8) || length >= 16) flush(next);
  }
  flush(null);

  for (let i = 0; i < cues.length; i += 1) {
    const next = cues[i + 1];
    const hardEnd = i === cues.length - 1 ? Math.max(durationMs || 0, cues[i].end) : next.start;
    cues[i].end = Math.min(Math.max(cues[i].end, hardEnd), durationMs || hardEnd);
    if (cues[i].end <= cues[i].start) cues[i].end = cues[i].start + 300;
  }
  return cues.filter((c) => c.text);
}

const PUNCT_WEIGHT = { '。': 1.6, '！': 1.6, '？': 1.6, '!': 1.6, '?': 1.6, '…': 1.4, '.': 0.8 };
const CLAUSE_WEIGHT = { '，': 0.9, ',': 0.9, '、': 0.6, '；': 0.9, ';': 0.9, '：': 0.7, ':': 0.7 };

function charWeight(ch) {
  if (PUNCT_WEIGHT[ch]) return PUNCT_WEIGHT[ch];
  if (CLAUSE_WEIGHT[ch]) return CLAUSE_WEIGHT[ch];
  if (/\s/.test(ch)) return 0.15;
  if (ASCII_ALNUM.test(ch)) return 0.42;
  if (ch.charCodeAt(0) < 128) return 0.2;
  return 1;
}

function splitTextToLines(text) {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const pieces = normalized.split(/(?<=[。！？!?…\n])/).map((s) => s.trim()).filter(Boolean);
  const lines = [];
  let current = '';
  for (const piece of pieces) {
    // hard-cap very long sentences by clause boundaries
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

/** Estimate cue timing for engines that give no word boundaries. */
export function estimateCues(text, durationMs) {
  const lines = splitTextToLines(text);
  if (!lines.length || !durationMs || durationMs <= 0) return [];

  const weights = lines.map((line) => Array.from(line).reduce((sum, ch) => sum + charWeight(ch), 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;

  const cues = [];
  let cursor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const start = cursor;
    cursor += (durationMs * weights[i]) / total;
    cues.push({ start: Math.round(start), end: Math.round(cursor), text: lines[i] });
  }
  if (cues.length) cues[cues.length - 1].end = Math.round(durationMs);
  return cues;
}

/** Pick the best available cue source. */
export function buildCues({ text, durationMs, words }) {
  const fromWords = Array.isArray(words) && words.length ? cuesFromWords(words, durationMs, text) : [];
  if (fromWords.length) return { cues: fromWords, source: 'words' };
  return { cues: estimateCues(text || '', durationMs || 0), source: 'estimate' };
}

function assTime(ms) {
  const totalCs = Math.max(0, Math.round(ms / 10));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function assEscape(text) {
  // Braces start override blocks in ASS; newlines become hard breaks.
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '（')
    .replace(/\}/g, '）')
    .replace(/\r?\n/g, '\\N');
}

/**
 * ASS subtitle file for a 720x1280 portrait video: big bottom-centred captions
 * with a soft outline, plus a small header label.
 */
export function buildAss(cues, { width = 720, height = 1280, header = '绕梁 · 语音字幕', headerMs = 0 } = {}) {
  const fontSize = Math.round(width * 0.062);
  const marginV = Math.round(height * 0.11);

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Caption,Microsoft YaHei,${fontSize},&H00FFFFFF,&H000000FF,&H00121212,&H66000000,-1,0,0,0,100,100,1,0,1,3,1,2,${Math.round(width * 0.06)},${Math.round(width * 0.06)},${marginV},1`,
    `Style: Header,Microsoft YaHei,${Math.round(width * 0.028)},&H99FFFFFF,&H000000FF,&H00121212,&H00000000,0,0,0,0,100,100,2,0,1,1,0,8,0,0,${Math.round(height * 0.045)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  if (header && headerMs > 0) {
    lines.push(`Dialogue: 0,${assTime(0)},${assTime(headerMs)},Header,,0,0,0,,${assEscape(header)}`);
  }
  for (const cue of cues) {
    const start = Math.max(0, cue.start);
    const end = Math.max(start + 200, cue.end);
    lines.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Caption,,0,0,0,,${assEscape(cue.text)}`);
  }
  return '\ufeff' + lines.join('\n') + '\n';
}
