import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, shell } from 'electron';
import path from 'node:path';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
/** Prefer the icon shipped next to the sources (inside app.asar), fall back to build/. */
const ICON = existsSync(path.join(__dirname, 'icon.ico'))
  ? path.join(__dirname, 'icon.ico')
  : path.join(ROOT, 'build', 'app.ico');
const APP_NAME = '绕梁';

const LOG_FILE =
  process.env.RAOLIANG_LOG ??
  (app.isPackaged ? path.join(app.getPath('userData'), 'desktop.log') : path.join(ROOT, 'out', 'desktop.log'));

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    appendFileSync(LOG_FILE, line);
  } catch {
    /* logging is best-effort */
  }
}

process.on('uncaughtException', (error) => log(`uncaught: ${error?.stack ?? error}`));
process.on('unhandledRejection', (error) => log(`unhandled rejection: ${error?.stack ?? error}`));

log(`boot pid=${process.pid} packaged=${app.isPackaged} electron=${process.versions.electron} root=${ROOT}`);

const isPackaged = app.isPackaged;
const startHidden = process.argv.includes('--hidden');

let mainWindow = null;
let tray = null;
let serverHandle = null;
let serverUrl = null;
let quitting = false;
let trayHintShown = false;

function normalizeSubtitleSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const fontSize = Number(source.fontSize);
  return {
    enabled: source.enabled === true,
    x: Number.isFinite(source.x) ? Math.round(source.x) : null,
    y: Number.isFinite(source.y) ? Math.round(source.y) : null,
    fontSize: fontSize >= 24 && fontSize <= 72 ? Math.round(fontSize) : 40,
  };
}

let settings = { closeToTray: true, subtitle: normalizeSubtitleSettings(null) };

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

async function loadSettings() {
  try {
    const raw = await readFile(settingsFile(), 'utf8');
    const parsed = JSON.parse(raw);
    settings = {
      closeToTray: parsed.closeToTray !== false,
      subtitle: normalizeSubtitleSettings(parsed.subtitle),
    };
  } catch {
    /* first run */
  }
}

async function saveSettings() {
  try {
    await mkdir(path.dirname(settingsFile()), { recursive: true });
    await writeFile(settingsFile(), JSON.stringify(settings, null, 2), 'utf8');
  } catch (error) {
    console.error('[settings] 保存失败', error);
  }
}



function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  try {
    const image = nativeImage.createFromPath(ICON);
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }));
    tray.setToolTip(`${APP_NAME} · 文本转语音`);
    rebuildTrayMenu();
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
  } catch (error) {
    log(`tray failed: ${error?.stack ?? error}`);
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: `打开${APP_NAME}`, click: showWindow },
    { type: 'separator' },

    {
      label: '关闭窗口时最小化到托盘',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => {
        void updateSettings({ closeToTray: item.checked });
      },
    },
    {
      label: '桌面字幕',
      type: 'checkbox',
      checked: settings.subtitle.enabled,
      click: (item) => {
        setSubtitlesEnabled(item.checked);
      },
    },
    {
      label: '解锁调整字幕窗（10 秒后自动锁定）',
      enabled: settings.subtitle.enabled,
      click: () => unlockSubtitles(),
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

async function updateSettings(patch) {
  settings = { ...settings, ...patch };
  await saveSettings();
  rebuildTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:settings-changed', settings);
  }
  return settings;
}

/* ------------------------------------------------------------------ */
/* desktop subtitle window                                             */
/* ------------------------------------------------------------------ */

let subtitleWindow = null;
let subtitleLocked = true;
let subtitleRelockTimer = null;
let subtitleSaveTimer = null;
let lastSubtitleClip = null;
let lastSubtitleTime = null;
const SUBTITLE_RELOCK_MS = 10_000;

function subtitleSizeFor(fontSize) {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    width: Math.min(1200, Math.max(640, Math.round(area.width * 0.7))),
    height: Math.max(110, Math.round(fontSize * 2.9 + 36)),
  };
}

function subtitleDefaultPosition(width, height) {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + area.height - height - Math.round(area.height * 0.08)),
  };
}

function subtitlePositionVisible(x, y, width, height) {
  return screen.getAllDisplays().some((display) => {
    const a = display.workArea;
    const overlapX = Math.min(x + width, a.x + a.width) - Math.max(x, a.x);
    const overlapY = Math.min(y + height, a.y + a.height) - Math.max(y, a.y);
    return overlapX > 80 && overlapY > 40;
  });
}

function subtitleState() {
  return { enabled: settings.subtitle.enabled, locked: subtitleLocked, fontSize: settings.subtitle.fontSize };
}

function notifyMainSubtitleState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:subtitle-state', subtitleState());
  }
}

function sendToSubtitle(channel, payload) {
  if (subtitleWindow && !subtitleWindow.isDestroyed() && !subtitleWindow.webContents.isDestroyed()) {
    subtitleWindow.webContents.send(channel, payload);
  }
}

function clearSubtitleRelockTimer() {
  if (subtitleRelockTimer) clearTimeout(subtitleRelockTimer);
  subtitleRelockTimer = null;
}

function scheduleSubtitleRelock() {
  clearSubtitleRelockTimer();
  subtitleRelockTimer = setTimeout(() => lockSubtitles(), SUBTITLE_RELOCK_MS);
}

function scheduleSubtitlePositionSave() {
  if (subtitleSaveTimer) clearTimeout(subtitleSaveTimer);
  subtitleSaveTimer = setTimeout(() => {
    subtitleSaveTimer = null;
    if (subtitleWindow && !subtitleWindow.isDestroyed()) {
      const [x, y] = subtitleWindow.getPosition();
      settings.subtitle.x = x;
      settings.subtitle.y = y;
      void saveSettings();
    }
  }, 350);
}

function lockSubtitles() {
  clearSubtitleRelockTimer();
  const wasLocked = subtitleLocked;
  subtitleLocked = true;
  if (subtitleWindow && !subtitleWindow.isDestroyed()) {
    subtitleWindow.setIgnoreMouseEvents(true);
    subtitleWindow.setFocusable(false);
    sendToSubtitle('subtitle:state', { locked: true, fontSize: settings.subtitle.fontSize });
  }
  if (!wasLocked) notifyMainSubtitleState();
}

function createSubtitleWindow() {
  if (subtitleWindow && !subtitleWindow.isDestroyed()) return subtitleWindow;
  if (!serverUrl) return null;

  const fontSize = settings.subtitle.fontSize;
  const { width, height } = subtitleSizeFor(fontSize);
  let { x, y } = settings.subtitle;
  if (x === null || y === null || !subtitlePositionVisible(x, y, width, height)) {
    ({ x, y } = subtitleDefaultPosition(width, height));
  }

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    focusable: false,
    show: false,
    title: '绕梁 · 桌面字幕',
    webPreferences: {
      preload: path.join(__dirname, 'subtitle-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  subtitleWindow = win;
  subtitleLocked = true;
  win.setAlwaysOnTop(true);
  win.setSkipTaskbar(true);
  win.setIgnoreMouseEvents(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.once('ready-to-show', () => {
    if (settings.subtitle.enabled && !win.isDestroyed()) win.showInactive();
  });
  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return;
    win.webContents.send('subtitle:state', { locked: subtitleLocked, fontSize: settings.subtitle.fontSize });
    if (lastSubtitleClip) win.webContents.send('subtitle:data', { type: 'clip', ...lastSubtitleClip });
    if (lastSubtitleTime) win.webContents.send('subtitle:data', { type: 'time', ...lastSubtitleTime });
  });
  win.on('moved', () => scheduleSubtitlePositionSave());
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    setSubtitlesEnabled(false);
  });
  win.on('closed', () => {
    if (subtitleWindow === win) subtitleWindow = null;
  });

  void win.loadURL(`${serverUrl}/subtitle.html`);
  return win;
}

function unlockSubtitles() {
  if (!settings.subtitle.enabled) return subtitleState();
  const win = createSubtitleWindow();
  if (!win) return subtitleState();
  subtitleLocked = false;
  win.setIgnoreMouseEvents(false);
  win.setFocusable(true);
  win.moveTop();
  sendToSubtitle('subtitle:state', { locked: false, fontSize: settings.subtitle.fontSize });
  scheduleSubtitleRelock();
  notifyMainSubtitleState();
  return subtitleState();
}

function setSubtitlesEnabled(enabled) {
  const next = Boolean(enabled);
  if (settings.subtitle.enabled === next) return subtitleState();
  settings.subtitle.enabled = next;
  void saveSettings();
  if (next) {
    const win = createSubtitleWindow();
    if (win) {
      subtitleLocked = true;
      win.setIgnoreMouseEvents(true);
      win.setFocusable(false);
      win.showInactive();
      sendToSubtitle('subtitle:state', { locked: true, fontSize: settings.subtitle.fontSize });
    }
  } else {
    clearSubtitleRelockTimer();
    if (subtitleWindow && !subtitleWindow.isDestroyed()) subtitleWindow.hide();
  }
  rebuildTrayMenu();
  notifyMainSubtitleState();
  return subtitleState();
}

function setSubtitleFontSize(size) {
  const next = Math.min(72, Math.max(24, Math.round(size)));
  if (next === settings.subtitle.fontSize) return;
  settings.subtitle.fontSize = next;
  void saveSettings();
  if (subtitleWindow && !subtitleWindow.isDestroyed()) {
    const bounds = subtitleWindow.getBounds();
    const { height } = subtitleSizeFor(next);
    const bottom = bounds.y + bounds.height;
    subtitleWindow.setBounds({ x: bounds.x, y: bottom - height, width: bounds.width, height });
    sendToSubtitle('subtitle:state', { locked: subtitleLocked, fontSize: next });
  }
  notifyMainSubtitleState();
}

function showSubtitleMenu() {
  if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
  const menu = Menu.buildFromTemplate([
    { label: '锁定（鼠标穿透）', click: () => lockSubtitles() },
    { type: 'separator' },
    { label: '字号大一点', click: () => setSubtitleFontSize(settings.subtitle.fontSize + 4) },
    {
      label: '字号小一点',
      enabled: settings.subtitle.fontSize > 24,
      click: () => setSubtitleFontSize(settings.subtitle.fontSize - 4),
    },
    { type: 'separator' },
    { label: '隐藏字幕', click: () => setSubtitlesEnabled(false) },
  ]);
  menu.popup({ window: subtitleWindow });
  scheduleSubtitleRelock();
}

function createWindow(url) {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1260, Math.max(900, screenWidth - 120));
  const height = Math.min(900, Math.max(640, screenHeight - 100));

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 880,
    minHeight: 620,
    show: false,
    title: APP_NAME,
    backgroundColor: '#F2F2F7',
    icon: existsSync(ICON) ? ICON : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (quitting || !settings.closeToTray || !tray) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown && tray && process.platform === 'win32') {
      trayHintShown = true;
      try {
        tray.displayBalloon({
          title: `${APP_NAME} 还在运行`,
          content: '已最小化到托盘，循环播放不受影响。右键托盘图标可以退出。',
          icon: ICON,
        });
      } catch {
        /* balloons are best-effort */
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target)) void shell.openExternal(target);
    return { action: 'deny' };
  });

  mainWindow.loadURL(url);
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '打开主窗口', click: showWindow },
        { type: 'separator' },
        { label: '退出', role: 'quit' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        ...(isPackaged ? [] : [{ role: 'toggleDevTools', label: '开发者工具' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(async () => {
    log('app ready');
    app.setAppUserModelId('local.raoliang.tts');
    await loadSettings();
    log(`settings ${JSON.stringify(settings)}`);

    try {
      serverHandle = await startServer({ port: 8787, quiet: true });
      serverUrl = serverHandle.url;
      log(`server ${serverHandle.url}`);
    } catch (error) {
      log(`server failed: ${error?.stack ?? error}`);
      app.quit();
      return;
    }

    ipcMain.handle('desktop:get-settings', () => settings);
    ipcMain.handle('desktop:set-settings', (_event, patch) => {
      if (!patch || typeof patch !== 'object') return settings;
      const next = {};

      if ('closeToTray' in patch) next.closeToTray = Boolean(patch.closeToTray);
      return updateSettings(next);
    });
    ipcMain.handle('desktop:open-external', (_event, target) => {
      if (typeof target === 'string' && /^https?:\/\//i.test(target)) return shell.openExternal(target);
      return null;
    });

    /* ---- desktop subtitle IPC ---- */
    ipcMain.handle('desktop:subtitle-get', () => subtitleState());
    ipcMain.handle('desktop:subtitle-toggle', () => setSubtitlesEnabled(!settings.subtitle.enabled));
    ipcMain.handle('desktop:subtitle-unlock', () => unlockSubtitles());
    ipcMain.handle('subtitle:get-state', () => ({ locked: subtitleLocked, fontSize: settings.subtitle.fontSize }));

    ipcMain.on('subtitle:clip', (_event, payload) => {
      if (!payload || typeof payload !== 'object') return;
      const cues = Array.isArray(payload.cues)
        ? payload.cues
            .filter((c) => c && typeof c.text === 'string' && Number.isFinite(c.start) && Number.isFinite(c.end))
            .slice(0, 6000)
            .map((c) => ({ start: Number(c.start), end: Number(c.end), text: String(c.text) }))
        : [];
      lastSubtitleClip = {
        clipId: typeof payload.clipId === 'string' ? payload.clipId : null,
        cues,
        durationMs: Number(payload.durationMs) || 0,
      };
      sendToSubtitle('subtitle:data', { type: 'clip', ...lastSubtitleClip });
    });

    ipcMain.on('subtitle:time', (_event, payload) => {
      if (!payload || typeof payload !== 'object') return;
      lastSubtitleTime = {
        timeMs: Number(payload.timeMs) || 0,
        playing: Boolean(payload.playing),
        loop: Boolean(payload.loop),
        durationMs: Number(payload.durationMs) || 0,
      };
      sendToSubtitle('subtitle:data', { type: 'time', ...lastSubtitleTime });
    });

    ipcMain.on('subtitle:activity', () => {
      if (!subtitleLocked && settings.subtitle.enabled) scheduleSubtitleRelock();
    });

    ipcMain.on('subtitle:move', (_event, dx, dy) => {
      if (subtitleLocked || !settings.subtitle.enabled) return;
      if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
      const [x, y] = subtitleWindow.getPosition();
      subtitleWindow.setPosition(Math.round(x + (Number(dx) || 0)), Math.round(y + (Number(dy) || 0)));
      scheduleSubtitleRelock();
    });

    ipcMain.on('subtitle:menu', () => showSubtitleMenu());
    ipcMain.on('subtitle:lock', () => lockSubtitles());

    buildMenu();
    createWindow(serverHandle.url);
    createTray();
    if (settings.subtitle.enabled) createSubtitleWindow();
    log('window + tray created');
  });

  app.on('window-all-closed', () => {
    if (quitting) app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    clearSubtitleRelockTimer();
    if (subtitleSaveTimer) clearTimeout(subtitleSaveTimer);
    serverHandle?.server.close();
  });
}
