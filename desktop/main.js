// ThermoFlash desktop shell (Electron). The web app runs unchanged; this file only adds
// a native window and bridges Chromium's Bluetooth device chooser to the in-app picker.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');

let win = null;
let chooser = null; // callback of the pending select-bluetooth-device request

function createWindow() {
	win = new BrowserWindow({
		width: 1240, height: 860, minWidth: 380, minHeight: 560,
		backgroundColor: '#090b10', title: 'ThermoFlash', autoHideMenuBar: true,
		icon: path.join(__dirname, '..', 'assets', 'icon.png'),
		webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
	});
	Menu.setApplicationMenu(null);
	const demo = process.argv.includes('--demo');
	win.loadFile(path.join(__dirname, '..', 'index.html'), demo ? { search: 'demo' } : undefined);

	win.webContents.on('select-bluetooth-device', (event, devices, callback) => {
		event.preventDefault();
		chooser = callback;
		win.webContents.send('bt-devices', devices.map(d => ({ id: d.deviceId, name: d.deviceName })));
	});

	// Only this app's own page may live in the window; everything else opens in the system browser.
	const external = url => { if (/^https:\/\//i.test(url)) shell.openExternal(url); };
	win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
	win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); external(url); } });
	win.on('closed', () => { win = null; });
}

ipcMain.on('bt-select', (e, id) => { if (chooser) { const cb = chooser; chooser = null; cb(typeof id === 'string' ? id : ''); } });
ipcMain.on('bt-cancel', () => { if (chooser) { const cb = chooser; chooser = null; cb(''); } });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
