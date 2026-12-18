// Dev helper: renders README images.  npx electron desktop/capture.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function shot(file, w, h, load, script, delay) {
	const win = new BrowserWindow({ width: w, height: h, show: false, useContentSize: true, transparent: file.includes('icon') || file.includes('banner'), frame: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
	await load(win);
	if (script) await win.webContents.executeJavaScript(script);
	win.webContents.setFrameRate(30);
	await wait(delay || 600);
	const img = await win.webContents.capturePage();
	fs.writeFileSync(path.join(root, file), img.toPNG());
	win.destroy();
	console.log('wrote', file, img.getSize());
}
const svgPage = f => win => win.loadFile(path.join(root, f));
const appPage = win => win.loadFile(path.join(root, 'index.html'), { search: 'demo' });
const flow = `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const u=async f=>{for(let i=0;i<200&&!f();i++)await w(200)};const $=id=>document.getElementById(id);
document.documentElement.dataset.theme='dark';$('btnConnect').click();await u(()=>$('step2').dataset.status==='active');STOP1
$('btnActivate').click();await w(400);$('modalOk').click();await u(()=>document.querySelector('#fwTiles .tile'));await w(900);STOP2
document.querySelector('#fwTiles .tile').click();await u(()=>$('step4').dataset.status==='active');$('btnFlash').click();await w(4200);STOP3
await u(()=>!$('flashResult').hidden);await w(2500);$('flashResult').querySelector('button').click();await u(()=>!$('settingsCard').hidden&&$('step3').dataset.status==='active');await w(1500);const ms=[...document.querySelectorAll('#cfgForm .cfg-item')].find(e=>/Main screen/.test(e.textContent)).querySelector('select');ms.value='0';ms.dispatchEvent(new Event('change',{bubbles:true}));await w(600);$('settingsCard').scrollIntoView({block:'start'});window.scrollBy(0,-20);})()`;
const upTo = n => flow.split('STOP' + n)[0].replace(/STOP\d/g, '') + (n < 4 ? '})()' : '');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
	await shot('assets/icon.png', 512, 512, svgPage('assets/icon.svg'));
	await shot('assets/banner.png', 1280, 420, svgPage('assets/banner.svg'));
	await shot('assets/screenshot-firmware.png', 1240, 860, appPage, upTo(2), 1200);
	await shot('assets/screenshot-flashing.png', 1240, 860, appPage, upTo(3), 300);
	await shot('assets/screenshot-settings.png', 1240, 860, appPage, flow.replace(/STOP\d/g, ''), 1200);
	app.quit();
});
