import { writeFile, mkdir } from 'node:fs/promises';
import { synthesize, listVoices, chunkText } from '../server/edge.mjs';

const text = process.argv[2] ?? '你好，这是一段测试文本。今天天气不错，我们出去走走吧。';
const voice = process.argv[3] ?? 'zh-CN-XiaoxiaoNeural';

const started = Date.now();
console.log('chunks:', chunkText(text).length, 'chars:', text.length);
const voices = await listVoices().catch((e) => {
  console.log('voices failed:', e.message);
  return [];
});
console.log('voices:', voices.length, voices.slice(0, 2).map((v) => v.name).join(','));

const { audio, chunks } = await synthesize({ text, voice, rate: 0 });
await mkdir('out', { recursive: true });
await writeFile('out/smoke.mp3', audio);
const head = audio.subarray(0, 3).toString('hex');
console.log('bytes:', audio.length, 'chunks:', chunks, 'ms:', Date.now() - started, 'head:', head);
