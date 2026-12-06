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
let quitting = false;
let trayHintShown = false;
let settings = { closeToTray: true };

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

async function loadSettings() {
  try {
    const raw = await readFile(settingsFile(), 'utf8');
    const parsed = JSON.parse(raw);
    settings = {
      closeToTray: parsed.closeToTray !== false,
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

    buildMenu();
    createWindow(serverHandle.url);
    createTray();
    log('window + tray created');
  });

  app.on('window-all-closed', () => {
    if (quitting) app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    serverHandle?.server.close();
  });
}
