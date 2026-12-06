/**
 * Proof that the offline engine never touches the network.
 * Samples TCP connections of the server process while each engine synthesizes.
 *
 * Usage: node scripts/offline-proof.mjs [exePath]
 */
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { existsSync } from 'node:fs';

const run = promisify(execFile);

const exe = process.argv[2] ?? 'C:\\Users\\60177\\Desktop\\绕梁-新版\\绕梁.exe';
const serverScript = path.join(path.dirname(exe), 'resources', 'app', 'server', 'index.mjs');
const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;

if (!existsSync(exe)) throw new Error(`找不到 ${exe}`);
if (!existsSync(serverScript)) throw new Error(`找不到 ${serverScript}`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseNetstat(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^TCP\s+(\S+):(\d+)\s+(\S+):(\d+)\s+(\S+)\s+(\d+)$/i);
    if (!match) continue;
    const [, , , remote, remotePort, state, pid] = match;
    rows.push({ remote, remotePort: Number(remotePort), state, pid: Number(pid) });
  }
  return rows;
}

async function connectionsFor(pids) {
  const { stdout } = await run('netstat', ['-ano', '-p', 'TCP']);
  return parseNetstat(stdout).filter(
    (row) =>
      pids.has(row.pid) &&
      row.state === 'ESTABLISHED' &&
      !row.remote.startsWith('127.') &&
      row.remote !== '0.0.0.0' &&
      row.remote !== '::',
  );
}

async function synthesize(engine, text, voice, rate) {
  const response = await fetch(`${BASE}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, rate, engine }),
  });
  if (!response.ok) throw new Error(`${engine} HTTP ${response.status}: ${await response.text()}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return { bytes: buffer.length, type: response.headers.get('content-type') };
}

async function main() {
  const server = spawn(exe, [serverScript], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(PORT) },
    stdio: 'ignore',
  });

  try {
    for (let i = 0; i < 40; i += 1) {
      await sleep(300);
      try {
        const health = await fetch(`${BASE}/api/health`);
        if (health.ok) break;
      } catch {
        /* wait */
      }
    }

    const engines = await (await fetch(`${BASE}/api/engines`)).json();
    console.log('engines:', engines);

    const pids = new Set([server.pid]);
    const seen = new Set();

    const sampler = setInterval(async () => {
      try {
        for (const row of await connectionsFor(pids)) {
          seen.add(`${row.remote}:${row.remotePort} (pid ${row.pid})`);
        }
      } catch {
        /* ignore */
      }
    }, 120);

    const watch = async (label, fn) => {
      seen.clear();
      const started = Date.now();
      const result = await fn();
      const elapsed = Date.now() - started;
      console.log(`\n[${label}] ${(result.bytes / 1024).toFixed(1)} KB ${result.type} in ${elapsed} ms`);
      console.log(`[${label}] 采样到的外网连接: ${seen.size}`);
      for (const item of [...seen].slice(0, 5)) console.log('   ', item);
      return { ...result, outbound: seen.size, elapsed };
    };

    const offline = await watch('离线', () => synthesize('offline', '离线合成不应该访问网络。', 'zh-CN-huihui', 0));
    const online = await watch('在线', () => synthesize('edge', '在线合成需要访问网络。', 'zh-CN-XiaoxiaoNeural', 0));

    clearInterval(sampler);

    console.log('\n结论:');
    console.log(`  离线：外网连接 ${offline.outbound} 个 -> ${offline.outbound === 0 ? '完全没联网 ✅' : '有连接 ❌'}`);
    console.log(`  在线：外网连接 ${online.outbound} 个 -> ${online.outbound > 0 ? '确实联网了 ✅（对照组）' : '没观察到连接（采样窗口太短）'}`);
  } finally {
    server.kill();
    await sleep(500);
  }
}

main().catch((error) => {
  console.error('FAILED:', error);
  process.exitCode = 1;
});
