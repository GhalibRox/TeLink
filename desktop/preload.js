const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('thermoBT', {
	onDevices: cb => ipcRenderer.on('bt-devices', (e, list) => cb(list)),
	select: id => ipcRenderer.send('bt-select', id),
	cancel: () => ipcRenderer.send('bt-cancel'),
});
