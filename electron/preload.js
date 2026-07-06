const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('medpos', {
  getApiPort: () => ipcRenderer.invoke('medpos:get-api-port')
});
