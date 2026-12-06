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
});
