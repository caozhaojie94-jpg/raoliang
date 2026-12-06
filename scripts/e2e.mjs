/**
 * Headless UI check: drives the real app through Chrome DevTools Protocol,
 * verifies generate -> play -> history persistence, and saves screenshots.
 */
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const PORT = 9333;
const PROFILE = path.resolve('.chrome-profile');
const SHOTS = path.resolve('shots');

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
        if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
        else resolve(message.result);
      } else if (message.method) {
        const handlers = this.events.get(message.method) ?? [];
        handlers.forEach((handler) => handler(message.params));
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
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
    return () => {
      this.events.set(method, (this.events.get(method) ?? []).filter((fn) => fn !== handler));
    };
  }

  once(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`等待 ${method} 超时`)), timeout);
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? '页面脚本执行失败');
    }
    return result.result?.value;
  }
}

async function screenshot(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const fs = await import('node:fs/promises');
  await fs.writeFile(file, Buffer.from(data, 'base64'));
  console.log('screenshot ->', file);
}

const STATUS = `(() => {
  const audio = document.querySelector('audio');
  const clips = [...document.querySelectorAll('.clip')];
  return {
    busy: !!document.querySelector('.spinner'),
    disabled: document.querySelector('.primary-button')?.disabled ?? null,
    toast: document.querySelector('.toast')?.textContent ?? null,
    clipCount: clips.length,
    playerTitle: document.querySelector('.player__title')?.textContent ?? null,
    playing: audio ? !audio.paused : false,
    currentTime: audio ? Number(audio.currentTime.toFixed(2)) : null,
    duration: audio && Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(2)) : null,
    loop: audio ? audio.loop : null,
    times: document.querySelector('.seek__times')?.textContent ?? null,
    historyMeta: document.querySelector('.clip__meta')?.textContent ?? null,
    stored: document.querySelector('.history__foot')?.textContent ?? null,
  };
})()`;

async function main() {
  await mkdir(SHOTS, { recursive: true });
  await rm(PROFILE, { recursive: true, force: true });

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1440,1000',
      '--force-device-scale-factor=1',
      '--lang=zh-CN',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    let target = null;
    for (let i = 0; i < 50 && !target; i += 1) {
      await sleep(200);
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        target = list.find((item) => item.type === 'page');
      } catch {
        /* chrome not up yet */
      }
    }
    if (!target) throw new Error('无法连接 Chrome 调试端口');

    const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 980,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: APP });
    await loaded;
    await sleep(2500);

    console.log('initial:', await cdp.evaluate(STATUS));
    await cdp.evaluate(`document.querySelector('textarea').focus()`);
    await cdp.send('Input.insertText', { text: '凌晨四点的城市还没有醒，只有路灯把雾照成一片暖黄色。' });
    await sleep(300);
    await cdp.evaluate(`document.querySelector('.primary-button').click()`);

    let status;
    for (let i = 0; i < 60; i += 1) {
      await sleep(500);
      status = await cdp.evaluate(STATUS);
      if (status.clipCount > 0 && !status.busy) break;
    }
    await sleep(1200);
    status = await cdp.evaluate(STATUS);
    console.log('after generate:', status);
    await screenshot(cdp, path.join(SHOTS, '01-generated.png'));

    // Loop must stay enabled, and playback should be moving.
    const t1 = await cdp.evaluate(`document.querySelector('audio').currentTime`);
    await sleep(1200);
    const t2 = await cdp.evaluate(`document.querySelector('audio').currentTime`);
    console.log('progress advance:', t1, '->', t2, 'loop =', status.loop);

    // Seek near the end and confirm it wraps around because loop is on.
    await cdp.evaluate(`(() => { const a = document.querySelector('audio'); a.currentTime = Math.max(0, a.duration - 0.4); })()`);
    await sleep(1600);
    const wrapped = await cdp.evaluate(`(() => { const a = document.querySelector('audio'); return { t: Number(a.currentTime.toFixed(2)), paused: a.paused }; })()`);
    console.log('after loop boundary:', wrapped);

    // Reload: history + selected clip must survive.
    const reloaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.reload', { ignoreCache: false });
    await reloaded;
    await sleep(2200);
    const persisted = await cdp.evaluate(STATUS);
    console.log('after reload:', persisted);
    await screenshot(cdp, path.join(SHOTS, '02-reloaded.png'));

    // Second clip, to exercise ordering and the history list.
    await cdp.evaluate(`document.querySelector('textarea').focus()`);
    await cdp.send('Input.insertText', { text: '第二段测试文本：循环播放与历史记录都应该正常工作。' });
    await cdp.evaluate(`document.querySelector('.primary-button').click()`);
    for (let i = 0; i < 60; i += 1) {
      await sleep(500);
      const s = await cdp.evaluate(STATUS);
      if (s.clipCount > 1 && !s.busy) break;
    }
    const two = await cdp.evaluate(STATUS);
    console.log('two clips:', two);
    await screenshot(cdp, path.join(SHOTS, '03-two-clips.png'));

    // Voice picker panel.
    await cdp.evaluate(`document.querySelector('.picker__button').click()`);
    await sleep(600);
    const picker = await cdp.evaluate(`(() => {
      const panel = document.querySelector('.picker__panel');
      return { open: !!panel, options: panel?.querySelectorAll('.picker__option').length ?? 0 };
    })()`);
    console.log('picker:', picker);
    await screenshot(cdp, path.join(SHOTS, '04-voice-picker.png'));
    await cdp.evaluate(`document.querySelector('.picker__button').click()`);
    await sleep(300);

    // Narrow layout sanity check.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    await screenshot(cdp, path.join(SHOTS, '05-narrow.png'));

    // Manual theme picker: 深色 / 浅色 / 自动.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });
    const clickTheme = (label) =>
      cdp.evaluate(`(() => {
        const button = [...document.querySelectorAll('.theme-switch .segmented__item')].find((el) => el.textContent.trim() === '${label}');
        if (button) button.click();
        return !!button;
      })()`);

    await clickTheme('深色');
    await sleep(500);
    const dark = await cdp.evaluate(`({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor })`);
    console.log('theme dark:', dark);
    await screenshot(cdp, path.join(SHOTS, '06-dark.png'));

    await clickTheme('浅色');
    await sleep(500);
    const light = await cdp.evaluate(`({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor })`);
    console.log('theme light:', light);
    await screenshot(cdp, path.join(SHOTS, '07-light.png'));

    await clickTheme('自动');
    await sleep(300);
    const auto = await cdp.evaluate(`({ theme: document.documentElement.dataset.theme ?? null, stored: localStorage.getItem('tts.theme') })`);
    console.log('theme auto:', auto);

    // Offline engine (system voice) end-to-end.
    const switched = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('.theme-switch .segmented__item')].find((el) => el.textContent.trim() === '离线');
      if (button) button.click();
      return !!button;
    })()`);
    await sleep(1800);
    const offlineState = await cdp.evaluate(`({
      switched: ${switched},
      chip: document.querySelector('.chip')?.textContent.trim() ?? null,
      voice: document.querySelector('.picker__value')?.textContent.trim() ?? null,
    })`);
    console.log('offline state:', offlineState);

    await cdp.evaluate(`document.querySelector('textarea').focus()`);
    await cdp.send('Input.insertText', { text: '离线合成测试：拔掉网线也能出声。' });
    await cdp.evaluate(`document.querySelector('.primary-button').click()`);
    let offlineStatus = null;
    for (let i = 0; i < 40; i += 1) {
      await sleep(500);
      offlineStatus = await cdp.evaluate(STATUS);
      if (offlineStatus.clipCount > 2 && !offlineStatus.busy) break;
    }
    console.log('offline clip:', offlineStatus);
    await screenshot(cdp, path.join(SHOTS, '09-offline.png'));

    // No page scrolling: the shell should fit the window exactly.
    const fitTall = await cdp.evaluate(
      `({ scroll: document.documentElement.scrollHeight, view: window.innerHeight, body: document.body.scrollHeight })`,
    );
    console.log('fit 1440x980:', fitTall);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1244, height: 860, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
    const fitWindow = await cdp.evaluate(
      `({ scroll: document.documentElement.scrollHeight, view: window.innerHeight, body: document.body.scrollHeight })`,
    );
    console.log('fit 1244x860:', fitWindow);
    await screenshot(cdp, path.join(SHOTS, '08-window.png'));

    console.log('RESULT', JSON.stringify({ persisted, two, wrapped, picker, dark, light, auto, fitTall, fitWindow }, null, 2));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error('E2E FAILED:', error);
  process.exitCode = 1;
});
