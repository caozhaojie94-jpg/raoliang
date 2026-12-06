import { startServer } from './server.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';

const { url, server } = await startServer({ port: PORT, host: HOST });

console.log(`绕梁已启动：${url}`);
console.log(`API: /api/tts, /api/voices · 端口 ${new URL(url).port}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n收到 ${signal}，正在关闭…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
