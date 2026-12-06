import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITS, listVoices, synthesize } from './edge.mjs';
import { isPiperAvailable, listPiperVoices, synthesizeOffline } from './piper-tts.mjs';
import { isSapiAvailable, listSapiVoices, synthesizeSapi } from './system-tts.mjs';

async function synthesizeLocal({ text, voice, rate }) {
  if (await isPiperAvailable()) return synthesizeOffline({ text, voice, rate });
  return synthesizeSapi({ text, rate });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST = path.resolve(__dirname, '..', 'dist');

const MAX_BODY_BYTES = 1024 * 1024;
const SYNTH_TIMEOUT_MS = 150_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

const VOICE_RE = /^[a-z]{2,3}-[A-Za-z]{2,4}-[A-Za-z0-9]+Neural$/;
const OFFLINE_VOICE_RE = /^zh-CN-[a-z]+$/;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('合成超时，请缩短文本后重试')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function handleTts(req, res) {
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (error) {
    const status = error?.status ?? 400;
    sendJson(res, status, { error: status === 413 ? '文本太长了' : '请求格式不正确' });
    return;
  }

  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  const voice = typeof payload?.voice === 'string' ? payload.voice : '';
  const rate = Number(payload?.rate ?? 0);
  const engine = payload?.engine === 'offline' ? 'offline' : 'edge';

  if (!text) {
    sendJson(res, 400, { error: '文本不能为空' });
    return;
  }
  if (text.length > LIMITS.maxChars) {
    sendJson(res, 400, { error: `文本最多 ${LIMITS.maxChars} 个字符，当前 ${text.length} 个` });
    return;
  }
  if (engine === 'edge' && !VOICE_RE.test(voice)) {
    sendJson(res, 400, { error: '音色参数不合法' });
    return;
  }
  if (engine === 'offline' && !OFFLINE_VOICE_RE.test(voice)) {
    sendJson(res, 400, { error: '离线音色参数不合法' });
    return;
  }
  if (!Number.isFinite(rate)) {
    sendJson(res, 400, { error: '语速参数不合法' });
    return;
  }

  const started = Date.now();
  try {
    const result =
      engine === 'offline'
        ? await withTimeout(synthesizeLocal({ text, voice, rate }), 180_000)
        : await withTimeout(synthesize({ text, voice, rate }), SYNTH_TIMEOUT_MS);
    const { audio, chunks } = result;
    const mime = result.mime ?? 'audio/mpeg';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': audio.length,
      'Cache-Control': 'no-store',
      'X-Tts-Chunks': String(chunks),
      'X-Tts-Ms': String(Date.now() - started),
    });
    res.end(audio);
    console.log(`[tts] ${text.length} chars, ${chunks} chunk(s), ${(audio.length / 1024).toFixed(1)} KB in ${Date.now() - started} ms`);
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('[tts] failed:', message);
    const friendly = /timeout|timed out|超时/i.test(message)
      ? '语音服务响应超时，请稍后再试'
      : /403|Unauthorized|401/i.test(message)
        ? '语音服务拒绝了请求（可能是临时风控），稍等一会儿再试'
        : '语音合成失败，请稍后重试';
    sendJson(res, 502, { error: friendly, detail: message });
  }
}

async function handleVoices(res, engine) {
  if (engine === 'offline') {
    const piperReady = await isPiperAvailable();
    const voices = (piperReady ? listPiperVoices() : listSapiVoices()).map((voice) => ({
      name: voice.name,
      locale: voice.locale,
      gender: voice.gender,
      friendlyName: `${voice.label} · 本地`,
    }));
    sendJson(res, 200, { voices });
    return;
  }

  try {
    const voices = await listVoices();
    sendJson(res, 200, { voices });
  } catch (error) {
    console.error('[voices] failed:', error instanceof Error ? error.message : error);
    sendJson(res, 502, { error: '音色列表获取失败' });
  }
}

async function serveStatic(req, res, distDir) {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const candidate = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
  const resolved = path.resolve(candidate);

  if (!resolved.startsWith(distDir)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }

  let filePath = resolved;
  let info = await stat(filePath).catch(() => null);
  if (!info || info.isDirectory()) {
    filePath = path.join(distDir, 'index.html');
    info = await stat(filePath).catch(() => null);
  }
  if (!info) {
    sendJson(res, 503, { error: '前端还没构建，请先运行 pnpm build' });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(filePath).pipe(res);
}

/** Create the app HTTP server (API + static UI), without binding a port. */
export function createAppServer({ distDir = DEFAULT_DIST, quiet = false } = {}) {
  const root = path.resolve(distDir);

  return http.createServer((req, res) => {
    const started = Date.now();
    const url = (req.url ?? '/').split('?')[0];

    res.on('finish', () => {
      if (!quiet && url.startsWith('/api/')) {
        console.log(`${req.method} ${url} -> ${res.statusCode} (${Date.now() - started} ms)`);
      }
    });

    void (async () => {
      try {
        if (req.method === 'GET' && url === '/api/health') {
          sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
          return;
        }
        if (req.method === 'GET' && url === '/api/engines') {
          const piper = await isPiperAvailable();
          sendJson(res, 200, { edge: true, offline: piper || isSapiAvailable() });
          return;
        }
        if (req.method === 'GET' && url === '/api/voices') {
          const engine = new URL(req.url, 'http://localhost').searchParams.get('engine');
          await handleVoices(res, engine === 'offline' ? 'offline' : 'edge');
          return;
        }
        if (req.method === 'POST' && url === '/api/tts') {
          await handleTts(req, res);
          return;
        }
        if (url.startsWith('/api/')) {
          sendJson(res, 404, { error: '接口不存在' });
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method not allowed' });
          return;
        }
        await serveStatic(req, res, root);
      } catch (error) {
        console.error('[server] unhandled:', error);
        if (!res.headersSent) sendJson(res, 500, { error: '服务器内部错误' });
        else res.destroy();
      }
    })();
  });
}

/**
 * Bind the server to the first free port from the candidate list.
 * @returns {Promise<{url: string, port: number, server: http.Server}>}
 */
export async function startServer({
  port = 8787,
  host = '127.0.0.1',
  distDir = DEFAULT_DIST,
  quiet = false,
  maxPortTries = 12,
} = {}) {
  const server = createAppServer({ distDir, quiet });

  for (let i = 0; i < maxPortTries; i += 1) {
    const candidate = port + i;
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidate, host);
      });
      return { server, port: candidate, url: `http://${host}:${candidate}` };
    } catch (error) {
      if (error?.code !== 'EADDRINUSE') throw error;
      if (i === maxPortTries - 1) {
        throw new Error(`端口 ${port}-${port + maxPortTries - 1} 都被占用了`);
      }
    }
  }

  throw new Error('无法启动本地服务');
}
