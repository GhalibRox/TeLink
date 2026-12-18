// ThermoFlash desktop shell (Electron). The web app runs unchanged; this file only adds
// a native window and bridges Chromium's Bluetooth device chooser to the in-app picker.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');

let win = null;
let chooser = null; // callback of the pending select-bluetooth-device request

function createWindow() {
	win = new BrowserWindow({
		width: 1240, height: 860, minWidth: 380, minHeight: 560,
		backgroundColor: '#0c0d10', title: 'ThermoFlash', autoHideMenuBar: true,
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
	// Closing the window ends the app: drop any Bluetooth scan still waiting for a choice.
	win.on('close', () => { if (chooser) { const cb = chooser; chooser = null; try { cb(''); } catch (e) { } } });
	win.on('closed', () => { win = null; });
}

ipcMain.on('bt-select', (e, id) => { if (chooser) { const cb = chooser; chooser = null; cb(typeof id === 'string' ? id : ''); } });
ipcMain.on('bt-cancel', () => { if (chooser) { const cb = chooser; chooser = null; cb(''); } });

// One instance only: a second launch focuses the existing window instead of starting another process.
if (!app.requestSingleInstanceLock()) app.exit(0);
else {
	app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
	app.whenReady().then(createWindow);
}
// Nothing runs in the background: when the window is gone the process exits, and if a Bluetooth
// operation stalls the shutdown, it is forced after 3 s.
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { setTimeout(() => app.exit(0), 3000).unref(); });
