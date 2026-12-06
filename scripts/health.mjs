/** Quick connectivity check: node scripts/health.mjs [baseUrl] */
const base = (process.argv[2] ?? 'http://127.0.0.1:8787').replace(/\/$/, '');

const page = await fetch(`${base}/`);
console.log('page      ', page.status);
const html = await page.text();
console.log('markup    ', html.includes('id="root"') ? 'ok' : 'missing #root');

const health = await fetch(`${base}/api/health`);
console.log('health    ', health.status, await health.text());

const voices = await fetch(`${base}/api/voices`);
const voiceJson = await voices.json();
console.log('voices    ', voices.status, `${voiceJson.voices?.length ?? 0} voices`);

const started = Date.now();
const tts = await fetch(`${base}/api/tts`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ text: '连通性测试：语音服务正常。', voice: 'zh-CN-XiaoxiaoNeural', rate: 0 }),
});
const audio = Buffer.from(await tts.arrayBuffer());
console.log('synthesis ', tts.status, `${audio.length} bytes`, `${Date.now() - started} ms`);
