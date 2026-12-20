/**
 * MP3 lyrics embedding — ID3v2.4 (UTF-8) with:
 *   TIT2  title
 *   TPE1  artist
 *   TALB  album
 *   APIC  cover picture (optional)
 *   USLT  unsynchronised lyrics (whole text)
 *   SYLT  synchronised lyrics (one entry per subtitle line, ms timestamps)
 *
 * v2.4 + UTF-8 is the most widely readable "synchronised lyrics" layout:
 * Android players (Poweramp, Musicolet, Salt Player…) and iOS Music all read it.
 */

function synchsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

const UTF8 = 3;

function frame(id, payload) {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'latin1');
  synchsafe(payload.length).copy(header, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function textFrame(id, value) {
  return frame(id, Buffer.concat([Buffer.from([UTF8]), Buffer.from(value, 'utf8')]));
}

/** USLT: unsynchronised lyrics (plain text shown by most players). */
function usltFrame(text, language = 'zho') {
  return frame(
    'USLT',
    Buffer.concat([Buffer.from([UTF8]), Buffer.from(language, 'latin1'), Buffer.from([0x00]), Buffer.from(text, 'utf8')]),
  );
}

/** SYLT: synchronised lyrics — timestamp format 2 (ms), content type 1 (lyrics). */
function syltFrame(cues, language = 'zho') {
  const parts = [Buffer.from([UTF8]), Buffer.from(language, 'latin1'), Buffer.from([0x02, 0x01, 0x00])];
  for (const cue of cues) {
    parts.push(Buffer.from(cue.text.replace(/\r?\n/g, ' '), 'utf8'), Buffer.from([0x00]));
    const stamp = Buffer.alloc(4);
    stamp.writeUInt32BE(Math.max(0, Math.round(cue.start)), 0);
    parts.push(stamp);
  }
  return frame('SYLT', Buffer.concat(parts));
}

/** APIC: front cover picture, PNG or JPEG. */
function apicFrame(image, mime = 'image/png') {
  return frame(
    'APIC',
    Buffer.concat([
      Buffer.from([UTF8]),
      Buffer.from(mime, 'latin1'),
      Buffer.from([0x00, 0x03, 0x00]),
      image,
    ]),
  );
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
 * Prepend an ID3v2.4 tag with title / artist / cover / synced lyrics to an MP3
 * buffer. Returns a new buffer (or the input unchanged if it is not MPEG audio).
 */
export function embedMp3Lyrics(mp3, { title = '绕梁语音', cues = [], cover = null, coverMime = 'image/png' } = {}) {
  const startsWithId3 = mp3.length >= 10 && mp3.toString('latin1', 0, 3) === 'ID3';
  const looksLikeMpeg = mp3.length >= 2 && mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
  if (!startsWithId3 && !looksLikeMpeg) return mp3;

  const audio = stripExistingId3(mp3);
  const lines = cues.map((cue) => cue.text).join('\n');
  const frames = [
    textFrame('TIT2', title),
    textFrame('TPE1', '绕梁 TTS'),
    textFrame('TALB', '绕梁'),
  ];
  if (cover?.length) frames.push(apicFrame(cover, coverMime));
  if (lines) frames.push(usltFrame(lines));
  if (cues.length) frames.push(syltFrame(cues));

  const body = Buffer.concat(frames);
  const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([0x04, 0x00, 0x00]), synchsafe(body.length)]);
  return Buffer.concat([header, body, audio]);
}
