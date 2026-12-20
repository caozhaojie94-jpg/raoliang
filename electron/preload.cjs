const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
  getSettings: () => ipcRenderer.invoke('desktop:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('desktop:set-settings', patch),
  onSettingsChanged: (handler) => {
    const listener = (_event, settings) => handler(settings);
    ipcRenderer.on('desktop:settings-changed', listener);
    return () => ipcRenderer.removeListener('desktop:settings-changed', listener);
  },
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),

  /* ---- desktop subtitle window ---- */
  getSubtitleState: () => ipcRenderer.invoke('desktop:subtitle-get'),
  toggleSubtitle: () => ipcRenderer.invoke('desktop:subtitle-toggle'),
  unlockSubtitle: () => ipcRenderer.invoke('desktop:subtitle-unlock'),
  sendSubtitleClip: (payload) => ipcRenderer.send('subtitle:clip', payload),
  sendSubtitleTime: (payload) => ipcRenderer.send('subtitle:time', payload),
  onSubtitleState: (handler) => {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('desktop:subtitle-state', listener);
    return () => ipcRenderer.removeListener('desktop:subtitle-state', listener);
  },
});
