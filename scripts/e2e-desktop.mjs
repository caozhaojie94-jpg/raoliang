/**
 * Smoke-test the packaged desktop build: launch the exe with remote debugging,
 * verify the Electron IPC bridge, generate audio, and screenshot the window.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import WebSocket from 'ws';

const EXE = process.env.APP_EXE ?? 'release/win-unpacked/绕梁.exe';
const PORT = 9444;
const SHOTS = path.resolve('shots');
const PROFILE = path.resolve('.electron-e2e-profile');

// The host shell may set ELECTRON_RUN_AS_NODE=1 (DSH itself is an Electron app);
// the packaged binary must start as a real Electron app.
delete process.env.ELECTRON_RUN_AS_NODE;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    ws.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method) {
        (this.events.get(message.method) ?? []).forEach((handler) => handler(message.params));
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 32 * 1024 * 1024 });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    return new Cdp(ws);
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method, handler) {
    const list = this.events.get(method) ?? [];
    list.push(handler);
    this.events.set(method, list);
  }

  once(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`等待 ${method} 超时`)), timeout);
      this.on(method, (params) => {
        clearTimeout(timer);
        resolve(params);
      });
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? '脚本失败');
    return result.result?.value;
  }
}

async function main() {
  if (!existsSync(EXE)) throw new Error(`找不到打包产物：${EXE}`);
  await mkdir(SHOTS, { recursive: true });
  await rm(PROFILE, { recursive: true, force: true });

  const app = spawn(EXE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`], {
    stdio: 'ignore',
    detached: false,
  });

  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i += 1) {
      await sleep(500);
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        target = list.find((item) => item.type === 'page' && /127\.0\.0\.1/.test(item.url));
      } catch {
        /* not up yet */
      }
    }
    if (!target) throw new Error('Electron 窗口没有起来（或调试端口没开）');
    console.log('window url:', target.url, '|', target.title);

    const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await sleep(1500);

    const bridge = await cdp.evaluate(`(async () => {
      if (!window.desktop) return { desktop: false };
      const settings = await window.desktop.getSettings();
      return { desktop: true, settings, electron: window.desktop.versions.electron, title: document.title };
    })()`);
    console.log('bridge:', bridge);

    await cdp.evaluate(`document.querySelector('textarea').focus()`);
    await cdp.send('Input.insertText', { text: '桌面版测试：这一段声音应该能在托盘里一直循环。' });
    await cdp.evaluate(`document.querySelector('.primary-button').click()`);

    let status = null;
    for (let i = 0; i < 60; i += 1) {
      await sleep(500);
      status = await cdp.evaluate(`(() => {
        const audio = document.querySelector('audio');
        return {
          clips: document.querySelectorAll('.clip').length,
          playing: audio ? !audio.paused : false,
          duration: audio && Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(2)) : null,
          desktopCard: !!document.querySelector('.desktop-card'),
          toast: document.querySelector('.toast')?.textContent ?? null,
        };
      })()`);
      if (status.clips > 0 && !status.toast) break;
    }
    console.log('status:', status);

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(SHOTS, '07-desktop.png'), Buffer.from(shot.data, 'base64'));
    console.log('screenshot -> shots/07-desktop.png');

    if (!bridge.desktop) throw new Error('preload 桥没有注入');
    if (!status.desktopCard) throw new Error('桌面设置卡片没有渲染');
    if (status.clips < 1) throw new Error('没有生成历史音频');
    console.log('DESKTOP E2E OK');
  } finally {
    app.kill();
    await sleep(800);
    await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error('DESKTOP E2E FAILED:', error);
  process.exitCode = 1;
});
