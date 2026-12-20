const { contextBridge, ipcRenderer } = require('electron');

/** Preload for the frameless floating subtitle window. */
contextBridge.exposeInMainWorld('subtitle', {
  onData: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('subtitle:data', listener);
    return () => ipcRenderer.removeListener('subtitle:data', listener);
  },
  onState: (handler) => {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('subtitle:state', listener);
    return () => ipcRenderer.removeListener('subtitle:state', listener);
  },
  requestState: () => ipcRenderer.invoke('subtitle:get-state'),
  activity: () => ipcRenderer.send('subtitle:activity'),
  dragBy: (dx, dy) => ipcRenderer.send('subtitle:move', dx, dy),
  openMenu: () => ipcRenderer.send('subtitle:menu'),
  lock: () => ipcRenderer.send('subtitle:lock'),
});
