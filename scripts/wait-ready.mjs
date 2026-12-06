/** Poll the local server until it answers, exit 0 when healthy. */
const base = (process.argv[2] ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const timeoutMs = Number(process.argv[3] ?? 20000);
const deadline = Date.now() + timeoutMs;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

while (Date.now() < deadline) {
  try {
    const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (response.ok) process.exit(0);
  } catch {
    /* not up yet */
  }
  await sleep(350);
}

console.error(`服务在 ${timeoutMs} 毫秒内没有响应：${base}`);
process.exit(1);
