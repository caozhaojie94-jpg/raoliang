/** Inspect a WAV buffer: header sanity, chunk sizes, trailing junk, rough loudness. */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const buf = readFileSync(file);

const ascii = (start, len) => buf.subarray(start, start + len).toString('latin1');
console.log('file:', file, buf.length, 'bytes');
console.log('RIFF:', ascii(0, 4), 'size field:', buf.readUInt32LE(4), '(file-8 =', buf.length - 8, ')');
console.log('WAVE:', ascii(8, 4));

let offset = 12;
let dataOffset = -1;
let dataSize = -1;
let fmt = null;

while (offset + 8 <= buf.length) {
  const id = ascii(offset, 4);
  const size = buf.readUInt32LE(offset + 4);
  console.log(`chunk ${JSON.stringify(id)} size=${size} at ${offset + 8}`);
  if (id === 'fmt ') {
    fmt = {
      audioFormat: buf.readUInt16LE(offset + 8),
      channels: buf.readUInt16LE(offset + 10),
      sampleRate: buf.readUInt32LE(offset + 12),
      byteRate: buf.readUInt32LE(offset + 16),
      blockAlign: buf.readUInt16LE(offset + 20),
      bitsPerSample: buf.readUInt16LE(offset + 22),
    };
  }
  if (id === 'data') {
    dataOffset = offset + 8;
    dataSize = size;
  }
  offset += 8 + size + (size % 2);
}

console.log('fmt:', fmt);
console.log('data:', dataOffset, dataSize);
console.log('trailing bytes after data:', dataOffset + dataSize < buf.length ? buf.length - (dataOffset + dataSize) : 0);

if (dataOffset >= 0 && fmt) {
  const sampleCount = Math.floor(dataSize / 2);
  const seconds = sampleCount / fmt.sampleRate;
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const v = buf.readInt16LE(dataOffset + i * 2) / 32768;
    sum += v;
    sumSq += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  console.log(`duration=${seconds.toFixed(2)}s samples=${sampleCount} rms=${rms.toFixed(3)} peak=${peak.toFixed(3)}`);

  // per-200ms RMS spread: speech has quiet gaps, noise is flat
  const win = Math.floor(fmt.sampleRate * 0.2);
  const levels = [];
  for (let start = 0; start + win <= sampleCount; start += win) {
    let acc = 0;
    for (let i = 0; i < win; i += 1) {
      const v = buf.readInt16LE(dataOffset + (start + i) * 2) / 32768;
      acc += v * v;
    }
    levels.push(Math.sqrt(acc / win));
  }
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  const variance = levels.reduce((a, b) => a + (b - mean) ** 2, 0) / levels.length;
  console.log(`window-rms mean=${mean.toFixed(3)} std=${Math.sqrt(variance).toFixed(3)} min=${Math.min(...levels).toFixed(3)} max=${Math.max(...levels).toFixed(3)}`);
}
