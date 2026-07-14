const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('medpos', {
  getApiPort: () => ipcRenderer.invoke('medpos:get-api-port'),
  printInvoice: (invoiceNo) => ipcRenderer.invoke('medpos:print-invoice', invoiceNo)
});
