/**
 * Lyrics / subtitle text formats and MP3 ID3 tag embedding.
 * Cues are [{ start, end, text }] in milliseconds.
 */

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

/** SRT: sequence number, HH:MM:SS,mmm --> HH:MM:SS,mmm, text. */
export function toSrt(cues) {
  const blocks = [];
  cues.forEach((cue, index) => {
    const start = Math.max(0, Math.round(cue.start));
    const end = Math.max(start + 100, Math.round(cue.end));
    blocks.push(`${index + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${cue.text}\n`);
  });
  return blocks.join('\n');
}

function srtTime(ms) {
  const totalMs = Math.max(0, Math.round(ms));
  const milli = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60) % 60;
  const hour = Math.floor(totalSec / 3600);
  return `${pad(hour)}:${pad(min)}:${pad(sec)},${pad(milli, 3)}`;
}

/** LRC: [mm:ss.xx] line — the format local music players read as scrolling lyrics. */
export function toLrc(cues, { title = '', artist = '绕梁' } = {}) {
  const lines = [];
  if (title) lines.push(`[ti:${title}]`);
  if (artist) lines.push(`[ar:${artist}]`);
  lines.push('[by:绕梁 RaoLiang]');
  lines.push('[offset:0]');
  for (const cue of cues) {
    lines.push(`[${lrcTime(cue.start)}]${cue.text.replace(/\r?\n/g, ' ')}`);
  }
  return lines.join('\n') + '\n';
}

function lrcTime(ms) {
  const totalSec = Math.max(0, ms) / 1000;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec - min * 60;
  return `${pad(min)}:${sec.toFixed(2).padStart(5, '0')}`;
}

/* ------------------------------------------------------------------ */
/* ID3v2.3 embedding                                                   */
/* ------------------------------------------------------------------ */

function synchsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

/** UTF-16 string with a little-endian BOM, as ID3v2.3 encoding 1 expects. */
function utf16(text) {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
}

const NULL16 = Buffer.from([0x00, 0x00]);

function frame(id, payload) {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'latin1');
  header.writeUInt32BE(payload.length, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function textFrame(id, value) {
  return frame(id, Buffer.concat([Buffer.from([0x01]), utf16(value)]));
}

/** USLT: unsynchronised lyrics (shown as plain text by many players). */
function usltFrame(text, language = 'zho', descriptor = '') {
  const payload = Buffer.concat([
    Buffer.from([0x01]),
    Buffer.from(language, 'latin1'),
    descriptor ? utf16(descriptor) : Buffer.alloc(0),
    NULL16,
    utf16(text),
  ]);
  return frame('USLT', payload);
}

/** SYLT: synchronised lyrics, timestamp format 2 = milliseconds, type 1 = lyrics. */
function syltFrame(cues, language = 'zho', descriptor = '') {
  const parts = [
    Buffer.from([0x01]),
    Buffer.from(language, 'latin1'),
    Buffer.from([0x02, 0x01]),
    descriptor ? utf16(descriptor) : Buffer.alloc(0),
    NULL16,
  ];
  for (const cue of cues) {
    parts.push(utf16(cue.text.replace(/\r?\n/g, ' ')), NULL16);
    const stamp = Buffer.alloc(4);
    stamp.writeUInt32BE(Math.max(0, Math.round(cue.start)), 0);
    parts.push(stamp);
  }
  return frame('SYLT', Buffer.concat(parts));
}

function stripExistingId3(buffer) {
  if (buffer.length >= 10 && buffer.subarray(0, 3).toString('latin1') === 'ID3') {
    const size = ((buffer[6] & 0x7f) << 21) | ((buffer[7] & 0x7f) << 14) | ((buffer[8] & 0x7f) << 7) | (buffer[9] & 0x7f);
    const total = 10 + size + (buffer[5] & 0x10 ? 10 : 0);
    if (total < buffer.length) return buffer.subarray(total);
  }
  return buffer;
}

/**
 * Prepend an ID3v2.3 tag with title / artist / USLT (plain lyrics) and
 * SYLT (time-synced lyrics) to an MP3 buffer. Returns a new buffer.
 */
export function embedMp3Lyrics(mp3, { title = '绕梁语音', cues = [] } = {}) {
  const startsWithId3 = mp3.length >= 10 && mp3.toString('latin1', 0, 3) === 'ID3';
  const looksLikeMpeg = mp3.length >= 2 && mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
  if (!startsWithId3 && !looksLikeMpeg) return mp3;

  const audio = stripExistingId3(mp3);
  const lines = cues.map((cue) => cue.text).join('\n');
  const frames = [];
  frames.push(textFrame('TIT2', title));
  frames.push(textFrame('TPE1', '绕梁 TTS'));
  if (lines) frames.push(usltFrame(lines));
  if (cues.length) frames.push(syltFrame(cues));

  const body = Buffer.concat(frames);
  const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([0x03, 0x00, 0x00]), synchsafe(body.length)]);
  return Buffer.concat([header, body, audio]);
}
