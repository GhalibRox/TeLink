/* ThermoFlash — user interface */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const demo = new URLSearchParams(location.search).has('demo');
const fl = demo ? new TF.DemoFlasher() : new TF.MiFlasher();
const FW = TF.firmware;
const supported = demo || TF.MiFlasher.supported;
const ui = { fw: null, fwId: null, fwErr: null, flash: 'idle', scanning: false, open: {}, tilesKey: '', cfgWork: null, cfgBase: '', wake: null, pct: 0, authErr: false };
const RING = 929.91;

/* ---------- theme, toast, modal ---------- */
const root = document.documentElement;
function setTheme(t) { root.dataset.theme = t; try { localStorage.setItem('tf-theme', t); } catch (e) { /* ignore */ } }
(function () {
	let t = null;
	try { t = localStorage.getItem('tf-theme'); } catch (e) { /* ignore */ }
	if (!t) t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
	root.dataset.theme = t;
})();
$('themeBtn').onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');

function toast(msg, type) {
	const t = el('div', 'toast ' + (type || ''), msg);
	$('toasts').appendChild(t);
	setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 350); }, type === 'err' ? 5200 : 2600);
}

function confirmDialog(o) {
	return new Promise(resolve => {
		const d = $('modal');
		$('modalTitle').textContent = o.title || 'Are you sure?';
		$('modalText').textContent = o.text || '';
		$('modalOk').textContent = o.ok || 'OK';
		$('modalCancel').textContent = o.cancel || 'Cancel';
		$('modalOk').classList.toggle('is-danger', !!o.danger);
		d.returnValue = 'cancel';
		d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
		d.showModal();
	});
}
fl.confirm = confirmDialog;

/* ---------- desktop app: in-app Bluetooth device picker ---------- */
if (window.thermoBT) {
	const dlg = $('picker'), list = $('pickerList');
	const KNOWN = /^(LYWSD|MJWSD|MHO|ATC_|BTH_|BTE_|ZTH|CGG|CGDK|Qingping|TH0|THB|C121|TS0|ZG-|ZY-)/i;
	let seen = new Map();
	window.thermoBT.onDevices(devs => {
		if (!dlg.open) { seen = new Map(); list.textContent = ''; dlg.showModal(); }
		devs.forEach(d => {
			const name = d.name && !/^Unknown or Unsupported Device/i.test(d.name) ? d.name : '';
			let b = seen.get(d.id);
			if (!b) {
				b = el('button', null); b.type = 'button';
				b.appendChild(el('span')); b.appendChild(el('small', null, d.id));
				b.onclick = () => { dlg.close(); window.thermoBT.select(d.id); };
				seen.set(d.id, b);
				if (name && KNOWN.test(name)) list.prepend(b); else list.appendChild(b);
			}
			b.firstChild.textContent = name || 'Unnamed device';
			b.classList.toggle('known', KNOWN.test(name));
		});
	});
	const cancel = () => { if (dlg.open) dlg.close(); window.thermoBT.cancel(); };
	$('pickerCancel').onclick = cancel;
	dlg.addEventListener('cancel', () => window.thermoBT.cancel());
}

/* ---------- LCD (drawn after the MJWSD05MMC display) ---------- */
const lcd = (function () {
	const host = $('lcd');
	host.setAttribute('viewBox', '0 0 200 170');
	const MAP = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '' };
	const POLY = {
		a: '3,0 17,0 14,4 6,4', b: '20,2 20,17 16,15.5 16,6', c: '20,19 20,34 16,30 16,20.5', d: '3,36 17,36 14,32 6,32',
		e: '0,19 0,34 4,30 4,20.5', f: '0,2 0,17 4,15.5 4,6', g: '2.5,18 5,16 15,16 17.5,18 15,20 5,20',
	};
	function digit(x, y, k, parent) {
		const g = svg('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + k + ')' });
		const segs = {};
		for (const n in POLY) { segs[n] = svg('polygon', { points: POLY[n], class: 'seg' }); g.appendChild(segs[n]); }
		(parent || host).appendChild(g);
		return ch => { const on = MAP[ch] != null ? MAP[ch] : ''; for (const n in segs) segs[n].classList.toggle('on', on.indexOf(n) >= 0); };
	}
	const add = (tag, attrs, text, parent) => { const e = svg(tag, attrs); if (text != null) e.textContent = text; (parent || host).appendChild(e); return e; };
	const mono = getComputedStyle(root).getPropertyValue('--mono');
	// big area: three digits for numbers, or HH:MM when the clock is the main screen
	const gNum = add('g', {}), gClk = add('g', {});
	const big = [digit(16, 40, 2.05, gNum), digit(63, 40, 2.05, gNum), digit(118, 40, 2.05, gNum)];
	const dot = add('rect', { x: 107, y: 107, width: 7, height: 7, rx: 1, class: 'seg' }, null, gNum);
	const dot1 = add('rect', { x: 56, y: 107, width: 6, height: 7, rx: 1, class: 'seg' }, null, gNum);
	const bigClk = [digit(14, 49, 1.55, gClk), digit(50, 49, 1.55, gClk), digit(98, 49, 1.55, gClk), digit(134, 49, 1.55, gClk)];
	add('path', { d: 'M90 67v.1M90 87v.1', class: 'stroke' }, null, gClk).style.strokeWidth = 5;
	const unit = add('text', { x: 166, y: 56, class: 'ink' }); unit.style.font = '700 13px ' + mono;
	const ampm = add('text', { x: 167, y: 78, class: 'ink off' }); ampm.style.font = '700 8px var(--sans)';
	const face = add('text', { x: 188, y: 24, 'text-anchor': 'end', class: 'ink off' }); face.style.font = '700 14px ' + mono;
	const wday = add('text', { x: 124, y: 131, class: 'ink off' }); wday.style.font = '600 10px var(--sans)';
	const k = .6;
	const date = [digit(14, 141, k), digit(28, 141, k), digit(50, 141, k), digit(64, 141, k)];
	const slash = add('path', { d: 'M43 162l5-20', class: 'stroke off' });
	// lower middle: clock, or a number (temperature) when the clock is on the big digits
	const row = [digit(88, 141, k), digit(102, 141, k), digit(124, 141, k), digit(138, 141, k)];
	const colon = add('path', { d: 'M119 148v.1M119 157v.1', class: 'stroke off' }); colon.style.strokeWidth = 2.6;
	const rowDot = add('rect', { x: 134.5, y: 160, width: 2.6, height: 2.6, class: 'seg' });
	const rowUnit = add('text', { x: 143, y: 138.5, class: 'ink off' }); rowUnit.style.font = '700 7px var(--sans)';
	const hum = [digit(158, 141, k), digit(172, 141, k)];
	const pct = add('text', { x: 186.5, y: 163, class: 'ink off' }); pct.style.font = '700 8px var(--sans)';
	const bt = add('path', { d: 'M16 13l6 5-3 2.6V10.4l3 2.6-6 5', class: 'stroke off' }); bt.style.strokeWidth = 1.3;
	const batt = add('path', { d: 'M29 12h13v7h-13zM43 14h1.6v3H43z M30.6 13.6h3v3.8h-3z M34.6 13.6h3v3.8h-3z M38.6 13.6h1.8v3.8h-1.8z', 'fill-rule': 'evenodd', class: 'ink off' });
	const ota = add('text', { x: 15, y: 25, class: 'ink ota-blink' }); ota.style.font = '700 13px ' + mono;
	const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	let last = {};

	// o: big, dot, dot1, unit, bigClock, row {text, dot, unit}, small, smallUnit, face, clock, h12, zero, ddmm, noWeekday, bt, batt, ota, blank
	function set(o) {
		last = o;
		host.style.visibility = o.blank ? 'hidden' : '';
		const now = new Date(), live = !!o.clock;
		let hr = now.getHours();
		if (o.h12) hr = hr % 12 || 12;
		const hh = String(hr).padStart(2, o.zero ? '0' : ' '), mm = String(now.getMinutes()).padStart(2, '0');
		gNum.style.display = o.bigClock ? 'none' : ''; gClk.style.display = o.bigClock ? '' : 'none';
		if (o.bigClock) (hh + mm).split('').forEach((c, i) => bigClk[i](c));
		const b = (o.big || '').padStart(3, ' ').slice(-3);
		big.forEach((d, i) => d(b[i]));
		dot.classList.toggle('on', !!o.dot); dot1.classList.toggle('on', !!o.dot1);
		unit.textContent = o.bigClock ? '' : o.unit || '';
		ampm.textContent = now.getHours() < 12 ? 'AM' : 'PM'; ampm.classList.toggle('off', !(live && o.h12));
		const sm = (o.small || '').padStart(2, ' ').slice(-2);
		hum.forEach((d, i) => d(sm[i]));
		pct.textContent = o.smallUnit || '%'; pct.classList.toggle('off', !o.small);
		face.textContent = o.face === 'sad' ? '(-_-)' : '(^_^)';
		face.classList.toggle('off', !o.face);
		const md = [String(now.getMonth() + 1).padStart(2, ' '), String(now.getDate()).padStart(2, o.ddmm ? ' ' : '0')];
		const ds = live ? (o.ddmm ? md[1].padStart(2, ' ') + String(now.getMonth() + 1).padStart(2, '0') : md[0] + md[1]) : '    ';
		date.forEach((d, i) => d(ds[i])); slash.classList.toggle('off', !live);
		const r = o.row ? (o.row.text || '').padStart(4, ' ').slice(-4) : live ? hh + mm : '    ';
		row.forEach((d, i) => d(r[i]));
		colon.classList.toggle('off', !live || !!o.row);
		rowDot.classList.toggle('on', !!(o.row && o.row.dot));
		rowUnit.textContent = o.row && o.row.unit || ''; rowUnit.classList.toggle('off', !(o.row && o.row.unit));
		wday.textContent = DAYS[now.getDay()]; wday.classList.toggle('off', !live || !!o.noWeekday);
		const icons = !o.ota;
		bt.classList.toggle('off', !(o.bt && icons)); batt.classList.toggle('off', !(o.batt && icons));
		bt.style.display = batt.style.display = icons ? '' : 'none';
		ota.textContent = o.ota || '';
	}
	setInterval(() => { if (last.clock) set(last); }, 15000);
	return { set };
})();

// Mirrors lcd() in pvvx's lcd_mjwsd05mmc.c: what each "main screen" mode puts where.
const x10 = v => { const n = Math.round(v * 10); return { text: String(Math.abs(n) > 999 ? Math.round(v) : n), dot: Math.abs(n) <= 999 }; };
function showMeasure() {
	const s = fl.s, m = s.measure;
	if (ui.flash === 'run') { lcd.set({ big: String(Math.floor(ui.pct * 100)), unit: '%', ota: 'OTA', clock: true }); return; }
	if (ui.flash === 'done' && !s.connecting && !ui.scanning) { lcd.set({ big: '100', unit: '%', face: 'happy', clock: true }); return; }
	if (!s.connected) { lcd.set({ big: s.connecting || ui.scanning ? '   ' : '---', small: s.connecting || ui.scanning ? '' : '--', bt: s.connecting }); return; }
	const c = s.flags.custom ? (ui.cfgWork || s.cfg) : null;
	const clockHw = s.hwId === 9 || s.hwId === 12;
	const o = { bt: true, batt: true, clock: true };
	if (c) {
		if (c.flg2 & 0x80) { lcd.set({ blank: true }); return; }
		if (clockHw) {
			o.h12 = !!(c.flg & 32); o.zero = true;
			if (c.ver > 0x48) { o.noWeekday = !!(c.temp_offset & 128); o.ddmm = s.hwId === 12 && !!(c.temp_offset & 64); }
		}
	}
	if (!m || m.temp == null) { lcd.set(Object.assign(o, { big: '---', small: '--', unit: '°C' })); return; }
	const F = !!(c && (c.flg & 16)), tU = F ? '°F' : '°C';
	const t = F ? m.temp * 9 / 5 + 32 : m.temp;
	const tBig = () => {
		const a = Math.abs(t);
		if (t < 0) return a >= 10 ? { big: '-' + Math.round(a) } : { big: '-' + Math.round(a * 10).toString().padStart(2, '0'), dot: true };
		if (a >= 100) return { big: String(Math.round(a)) };
		return { big: Math.round(a * 10).toString().padStart(2, '0'), dot: true };
	};
	const comfort = (m.temp >= 19 && m.temp <= 27 && m.humi >= 30 && m.humi <= 65) ? 'happy' : 'sad';
	o.face = c && !(c.flg & 4) ? null : comfort;
	const h = String(Math.round(clamp(m.humi, 0, 99)));
	const mode = c && clockHw ? c.flg2 & 7 : 1;
	if (mode === 1 || mode === 5) Object.assign(o, tBig(), { unit: tU, small: h });
	else if (mode === 2) Object.assign(o, { big: Math.round(clamp(m.humi, 0, 99.9) * 10).toString().padStart(2, '0'), dot: true, unit: '%', small: String(Math.round(t)), smallUnit: tU });
	else if (mode === 3 || mode === 4) {
		const mv = m.vbat || 0;
		if (mode === 3) Object.assign(o, { big: String(clamp(Math.round((mv - 2200) / 8), 0, 100)), unit: '%' });
		else Object.assign(o, { big: String(Math.round(mv / 10)), dot1: true, unit: 'V' });
		Object.assign(o, { row: Object.assign(x10(t), { unit: tU }), small: h });
	} else Object.assign(o, { bigClock: true, row: Object.assign(x10(t), { unit: tU }), small: h });
	lcd.set(o);
}

/* ---------- log ---------- */
const logBox = $('log');
function addLog(e) {
	const empty = logBox.querySelector('.log-empty');
	if (empty) empty.remove();
	const stick = logBox.scrollTop + logBox.clientHeight >= logBox.scrollHeight - 30;
	const row = el('div');
	row.appendChild(el('time', null, new Date().toLocaleTimeString([], { hour12: false })));
	row.appendChild(el('span', e.level, e.msg));
	logBox.appendChild(row);
	while (logBox.children.length > 600) logBox.firstChild.remove();
	if (stick) logBox.scrollTop = logBox.scrollHeight;
}
fl.on('log', addLog);
$('btnClearLog').onclick = () => { logBox.textContent = ''; logBox.appendChild(el('div', 'log-empty', 'Log cleared.')); };
$('btnCopyLog').onclick = () => {
	const text = [...logBox.querySelectorAll('div:not(.log-empty)')].map(r => r.textContent.replace(/^(\d\d:\d\d:\d\d)/, '$1 ')).join('\n');
	copy(text, 'Log copied');
};
function copy(text, msg) {
	if (!text) { toast('Nothing to copy'); return; }
	navigator.clipboard.writeText(text).then(() => toast(msg || 'Copied', 'ok'), () => toast('Could not access the clipboard', 'err'));
}
document.querySelectorAll('.copy').forEach(b => b.addEventListener('click', e => { e.preventDefault(); copy($(b.dataset.copy).value, 'Copied to clipboard'); }));

/* ---------- render ---------- */
const KIND = { mi: 'Stock (Xiaomi)', custom: 'Custom (pvvx)', zb: 'Zigbee + BLE OTA', qingping: 'Stock (Qingping)', atc: 'Custom (ATC1441)', thb: 'THB / BTHome', test: 'Test firmware', unknown: 'Unknown', unsupported: 'Unsupported' };

function setStep(n, status, sub, forceOpen) {
	const st = $('step' + n);
	if (st.dataset.status !== status) { st.dataset.status = status; if (status !== 'done') delete ui.open[n]; }
	const open = ui.open[n] != null ? ui.open[n] : !!forceOpen;
	st.classList.toggle('open', status === 'done' && open);
	if (sub != null) $('s' + n + 'sub').textContent = sub;
}
[1, 2, 3, 4].forEach(n => $('step' + n).querySelector('.step-head').addEventListener('click', () => {
	const st = $('step' + n);
	if (st.dataset.status !== 'done') return;
	ui.open[n] = !st.classList.contains('open');
	render();
}));

function fact(list, k, v) {
	if (v == null || v === '') return;
	const d = el('div'); d.appendChild(el('dt', null, k)); const dd = el('dd', null, String(v)); dd.title = String(v); d.appendChild(dd); list.push(d);
}

function render() {
	const s = fl.s;
	const stage = $('stage');
	const state = ui.flash === 'run' ? 'flashing' : (ui.flash === 'done' && !s.connecting && !ui.scanning) ? 'done' : ui.stageErr ? 'error'
		: ui.scanning ? 'scanning' : s.connecting ? 'connecting' : s.connected ? 'connected' : 'idle';
	if (stage.dataset.state !== state) stage.dataset.state = state;

	// stage text
	const model = fl.hwName(s.hwId);
	$('devName').textContent = ui.flash === 'done' && !s.connecting ? 'Flash complete' : s.connected || s.connecting ? (s.name || model || 'Unnamed device') : 'No device connected';
	let status = 'Wake your thermometer and press connect.';
	if (ui.scanning) status = 'Choose your device in the browser dialog…';
	else if (s.connecting) status = 'Connecting and reading services…';
	else if (ui.flash === 'run') status = 'Writing firmware — keep the device close.';
	else if (ui.flash === 'done') status = 'The device is restarting with its new firmware.';
	else if (s.connected) status = (KIND[s.kind] || 'Connected') + ' firmware' + (model ? ' · ' + model : '');
	else if (ui.flash === 'done') status = 'The device is restarting with its new firmware.';
	$('devStatus').textContent = status;

	const note = $('stageNote');
	const showStageNote = s.connected && s.note && !s.miConnected;
	note.hidden = !showStageNote;
	if (showStageNote) fillNote(note, s);

	// facts
	const facts = [];
	if (s.connected) {
		fact(facts, 'Model', model || 'Unknown');
		let fwv = KIND[s.kind] || '';
		if (s.cfg) fwv = 'pvvx v' + (s.cfg.ver >> 4) + '.' + (s.cfg.ver & 15);
		else if (s.zbVer) fwv = 'ZB v' + (s.zbVer >> 4) + '.' + (s.zbVer & 15);
		else if (s.devinfo.fr && s.kind !== 'custom') fwv = s.devinfo.fr;
		fact(facts, 'Firmware', fwv);
		fact(facts, 'Hardware rev', s.devinfo.hr);
		fact(facts, 'Sensor', s.sensor);
		if (s.measure && s.measure.vbat) fact(facts, 'Battery', (s.measure.vbat / 1000).toFixed(2) + ' V');
		if (s.measure && s.measure.co2 != null) fact(facts, 'CO₂', s.measure.co2 + ' ppm');
		if (s.flags.ota) fact(facts, 'OTA limit', (s.bigOta ? TF.MAX_EXT_OTA_SIZE >> 10 : s.fwMaxSize >> 10) + ' KB');
	}
	const fkey = facts.map(d => d.textContent).join('|');
	if (ui.factsKey !== fkey) { ui.factsKey = fkey; $('facts').replaceChildren(...facts); }

	// buttons
	const busy = ui.scanning || s.connecting;
	const bc = $('btnConnect');
	bc.classList.toggle('busy', busy);
	bc.classList.toggle('primary', !s.connected);
	bc.disabled = busy || ui.flash === 'run' || !supported;
	bc.querySelector('span').textContent = busy ? (ui.scanning ? 'Scanning…' : 'Connecting…') : s.connected ? 'Connect another device' : 'Connect device';
	$('connRow').hidden = !fl.device || busy;
	$('btnDisconnect').disabled = !s.connected || ui.flash === 'run';
	$('btnReconnect').disabled = ui.flash === 'run';

	// steps
	const flashable = s.connected && s.flags.ota && !['test', 'thb', 'unsupported'].includes(s.kind);
	const needAuth = s.connected && s.miConnected;
	const st1 = s.connected ? 'done' : 'active';
	setStep(1, st1, s.connected ? 'Connected to ' + (s.name || 'device') : 'Pick your thermometer from the Bluetooth list.');

	let st2 = 'locked', sub2 = 'Stock firmware must be unlocked before it accepts an update.';
	if (s.connected) {
		if (!needAuth) { st2 = 'done'; sub2 = 'Not needed for this firmware.'; }
		else if (s.loggedIn) { st2 = 'done'; sub2 = s.keys.token ? 'Unlocked — keep a copy of your keys.' : 'Unlocked.'; }
		else { st2 = 'active'; sub2 = s.keysRequired ? 'Log in with the keys from Mi Home.' : 'Activate the device to unlock firmware updates.'; }
	}
	setStep(2, st2, sub2, needAuth && !!s.keys.token && !ui.fw && ui.flash === 'idle');
	$('authNote').hidden = !(needAuth && s.note);
	if (needAuth && s.note) fillNote($('authNote'), s);
	$('authIntro').hidden = !s.canActivate || s.loggedIn;
	$('btnActivate').hidden = !s.canActivate || s.loggedIn;
	$('btnLogin').hidden = s.loggedIn;
	$('btnLogin').classList.toggle('primary', !s.canActivate);
	$('btnSkip').hidden = !s.canSkip || s.loggedIn;
	['btnActivate', 'btnLogin', 'btnSkip'].forEach(id => { $(id).disabled = s.authBusy || !needAuth; });
	const as = $('authStatus');
	as.textContent = needAuth ? s.authStatus : '';
	as.className = 'inline-status' + (s.authBusy ? ' busy' : s.loggedIn ? ' ok' : ui.authErr ? ' err' : '');

	let st3 = 'locked', sub3 = 'Pick a build matched to your hardware, or bring your own file.';
	if (flashable && st2 === 'done') {
		st3 = ui.fw ? 'done' : 'active';
		if (ui.fw) sub3 = ui.fw.name + ' · click to change';
	} else if (s.connected && !flashable) sub3 = 'This device cannot be flashed from here.';
	setStep(3, ui.flash === 'run' && st3 !== 'locked' ? 'done' : st3, sub3);
	renderTiles(flashable && st2 === 'done');

	let st4 = 'locked', sub4 = 'Takes about a minute. Keep the device close.';
	if (ui.flash === 'done') { st4 = 'done'; sub4 = 'Firmware written successfully.'; }
	else if (ui.flash === 'error') { st4 = 'active'; sub4 = 'Something went wrong.'; }
	else if (ui.fw && st3 === 'done') { st4 = 'active'; if (ui.flash === 'run') sub4 = 'Flashing ' + ui.fw.name; }
	setStep(4, st4, sub4, true);
	$('flashIdle').hidden = ui.flash !== 'idle';
	$('flashRun').hidden = ui.flash !== 'run';
	$('flashResult').hidden = !(ui.flash === 'done' || ui.flash === 'error');

	// panels
	$('settingsCard').hidden = !(s.connected && s.cfg && s.cfg.ver >= 0x10 && ui.cfgWork);
	$('cmdForm').hidden = !(s.connected && fl.setChar);
	showMeasure();
}

function fillNote(node, s) {
	node.textContent = s.note + ' ';
	if (s.helpUrl) { const a = el('a', null, 'Learn more ↗'); a.href = s.helpUrl; a.target = '_blank'; a.rel = 'noopener'; node.appendChild(a); }
}

/* ---------- firmware selection ---------- */
function renderTiles(enabled) {
	const s = fl.s;
	const key = enabled ? [s.hwId, s.fsign, s.zb, FW.catalog.loaded, !!FW.catalog.z, !!FW.catalog.zb, ui.fwId].join('/') : 'off';
	if (key === ui.tilesKey) return;
	ui.tilesKey = key;
	const box = $('fwTiles');
	box.textContent = '';
	if (!enabled) return;
	const opts = FW.optionsFor(s);
	opts.forEach((o, i) => {
		const t = el('button', 'tile' + (ui.fwId === o.id ? ' selected' : ''));
		t.type = 'button';
		t.style.animationDelay = (i * 60) + 'ms';
		t.appendChild(el('span', 'tag' + (o.id === 'custom' ? ' rec' : ''), o.tag));
		const b = el('b', null, o.title); if (o.version) b.appendChild(el('small', null, o.version)); t.appendChild(b);
		t.appendChild(el('p', null, o.desc));
		t.appendChild(el('code', null, o.file));
		t.addEventListener('click', () => pickCatalog(o, t));
		box.appendChild(t);
	});
	if (!opts.length) {
		const msg = FW.catalog.error ? 'Could not load the firmware list (' + FW.catalog.error + '). You can still use a local file.'
			: !FW.catalog.loaded ? 'Loading the firmware list…'
			: s.hwId == null ? 'Hardware version not recognised yet — use a local firmware file.' : 'No ready-made firmware for this hardware — use a local file.';
		box.appendChild(el('p', 'muted', msg));
	}
}

function showFw() {
	const box = $('fwSummary');
	box.hidden = !(ui.fw || ui.fwErr);
	box.classList.toggle('err', !!ui.fwErr);
	box.textContent = '';
	if (ui.fwErr) { box.appendChild(el('span', null, ui.fwErr)); return; }
	if (!ui.fw) return;
	const f = ui.fw;
	box.appendChild(el('b', null, f.name));
	box.appendChild(el('span', null, (f.size / 1024).toFixed(1) + ' KB'));
	box.appendChild(el('span', null, f.blocks + ' blocks'));
	box.appendChild(el('span', null, 'CRC verified ✓'));
	if (f.zigbee) box.appendChild(el('span', null, 'Zigbee image'));
	if (f.signatureAdded) box.appendChild(el('span', null, 'Signature added'));
}

async function setFirmware(getBuf, name, id, opts) {
	ui.fwErr = null; ui.fw = null; ui.fwId = id;
	if (ui.flash !== 'run') ui.flash = 'idle';
	try {
		const buf = await getBuf();
		ui.fw = await FW.prepare(buf, name, fl.s, opts);
		fl.log('Firmware ready: ' + name + ' (' + ui.fw.size + ' bytes, ' + ui.fw.blocks + ' blocks)', 'ok');
		if (ui.fw.zigbeeInfo) fl.log('Zigbee OTA image — manufacturer ' + TF.util.hex(ui.fw.zigbeeInfo.manCode, 4) + ', type ' + TF.util.hex(ui.fw.zigbeeInfo.imageType, 4) + ', version ' + TF.util.hex(ui.fw.zigbeeInfo.fwVersion, 8));
	} catch (e) {
		ui.fwErr = e.message || String(e); ui.fwId = null;
		fl.log('Firmware rejected: ' + ui.fwErr, 'error');
	}
	ui.tilesKey = '';
	showFw();
	render();
}

async function pickCatalog(o, tile) {
	if (o.warn && !(await confirmDialog({ title: o.title, text: o.warn, ok: 'I understand', cancel: 'Cancel', danger: true }))) return;
	tile.classList.add('loading');
	fl.log('Downloading ' + o.file + '…');
	await setFirmware(() => FW.fetchBin(o.url), o.file, o.id, { signedSource: !!o.signed });
}

function pickFile(file) {
	if (!file) return;
	if ($('step3').dataset.status === 'locked') { toast('Connect and unlock a device first', 'err'); return; }
	setFirmware(() => file.arrayBuffer(), file.name, 'file');
}
$('file').addEventListener('change', e => { pickFile(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => pickFile(e.dataTransfer.files[0]));

/* ---------- connection ---------- */
async function guard(btn, fn) {
	try { await fn(); }
	catch (e) {
		if (e && e.name === 'NotFoundError') { fl.log('No device selected.', 'dim'); return; }
		if (e && e.cancelled) return;
		const m = (e && e.message) || String(e);
		toast(m, 'err');
		ui.stageErr = true; render();
		setTimeout(() => { ui.stageErr = false; render(); }, 600);
	}
}
$('prefix').value = (function () { try { return localStorage.getItem('tf-prefix') || ''; } catch (e) { return ''; } })();
$('btnConnect').onclick = () => guard(null, async () => {
	const p = $('prefix').value.trim();
	try { localStorage.setItem('tf-prefix', p); } catch (e) { /* ignore */ }
	resetSession(true);
	await fl.connect(p);
});
$('btnReconnect').onclick = () => guard(null, async () => { resetSession(true); await fl.reconnect(); });
$('btnDisconnect').onclick = () => { fl.disconnect(); resetSession(true); render(); };

function resetSession(clearFlash) {
	ui.fw = null; ui.fwId = null; ui.fwErr = null; ui.tilesKey = ''; ui.cfgWork = null; ui.authErr = false; ui.open = {};
	if (clearFlash && ui.flash !== 'run') ui.flash = 'idle';
	showFw();
}

fl.on('scanning', v => { ui.scanning = v; render(); });
fl.on('state', render);

fl.on('disconnected', () => {
	const keep = ui.flash;
	resetSession(false);
	ui.flash = keep === 'run' ? 'idle' : keep;
	render();
});
fl.on('measure', () => { showMeasure(); if (!ui.factsBatt) { ui.factsBatt = true; render(); } });

/* ---------- auth ---------- */
fl.on('keys', k => {
	$('keyId').value = k.id || ''; $('keyToken').value = k.token || ''; $('keyBind').value = k.bindKey || '';
	const box = $('keys'); box.classList.remove('fresh'); void box.offsetWidth; box.classList.add('fresh');
	toast('New keys generated — save them somewhere safe', 'ok');
});
fl.on('authfail', () => { ui.authErr = true; render(); });
fl.on('login', () => { ui.authErr = false; });
$('btnActivate').onclick = () => guard(null, async () => {
	const ok = await confirmDialog({
		title: 'Activate this device?',
		text: 'A new token and bind key will be generated on the device. It will stop working in Mi Home until you add it there again.',
		ok: 'Activate', cancel: 'Cancel',
	});
	if (!ok) return;
	ui.authErr = false;
	await fl.activate();
});
$('btnLogin').onclick = () => guard(null, async () => { ui.authErr = false; await fl.login($('keyId').value, $('keyToken').value, $('keyBind').value); });
$('btnSkip').onclick = () => fl.skipActivation();

/* ---------- flashing ---------- */
const PHASE = { erase: 'Erasing flash area…', prepare: 'Preparing device…', send: 'Writing firmware…', done: 'Verifying…' };
fl.on('phase', p => { $('flashPhase').textContent = PHASE[p] || p; });
fl.on('erase', () => { $('flashPhase').textContent = 'Erasing flash area…'; });
function setProgress(p) {
	ui.pct = p.total ? p.sent / p.total : 0;
	$('ringBar').style.strokeDashoffset = (RING * (1 - ui.pct)).toFixed(1);
	$('barFill').style.width = (ui.pct * 100).toFixed(1) + '%';
	$('flashPct').textContent = Math.floor(ui.pct * 100) + '%';
	$('statBlocks').textContent = p.total ? 'Block ' + p.sent + ' / ' + p.total : '—';
	if (p.elapsed > .5 && p.sent) {
		const bps = p.sent * 16 / p.elapsed;
		$('statSpeed').textContent = (bps / 1024).toFixed(2) + ' KB/s';
		const eta = (p.total - p.sent) * 16 / bps;
		$('statEta').textContent = eta > 1 ? Math.ceil(eta) + ' s left' : 'Almost done';
	} else { $('statSpeed').textContent = '—'; $('statEta').textContent = '—'; }
	if (ui.flash === 'run') showMeasure();
}
fl.on('progress', setProgress);

function result(ok, title, text, btnLabel, btnFn) {
	const box = $('flashResult');
	box.className = 'flash-result' + (ok ? '' : ' err');
	box.textContent = '';
	box.appendChild(el('h4', null, title));
	box.appendChild(el('p', null, text));
	const row = el('div', 'row wrap');
	const b = el('button', 'btn ' + (ok ? 'primary' : ''), btnLabel);
	b.type = 'button'; b.onclick = btnFn; row.appendChild(b);
	box.appendChild(row);
}

$('btnFlash').onclick = async () => {
	if (!ui.fw || ui.flash === 'run') return;
	const fw = ui.fw;
	ui.flash = 'run';
	setProgress({ sent: 0, total: fw.blocks, elapsed: 0 });
	$('flashPhase').textContent = 'Preparing device…';
	render();
	try { if (navigator.wakeLock) ui.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
	try {
		await fl.flash(fw);
		ui.flash = 'done';
		const custom = !/original/i.test(fw.name);
		result(true, 'Firmware flashed successfully',
			'The device is restarting. ' + (custom ? 'With custom firmware it usually reappears under a new name such as ATC_xxxxxx or BTH_xxxxxx — connect again to configure it.' : 'Connect again once it has rebooted.'),
			'Connect again', () => $('btnConnect').click());
		confetti();
	} catch (e) {
		if (e && e.cancelled && !/cancelled\./i.test(e.message)) ui.flash = 'idle';
		else {
			ui.flash = 'error';
			const m = (e && e.message) || String(e);
			fl.log('Flash failed: ' + m, 'error');
			result(false, e && e.cancelled ? 'Flashing cancelled' : 'Flashing failed', m + (e && e.cancelled ? '' : ' The previous firmware is still in place — reconnect and try again.'),
				'Try again', () => { ui.flash = 'idle'; render(); });
			ui.stageErr = true; setTimeout(() => { ui.stageErr = false; render(); }, 600);
		}
	} finally {
		try { if (ui.wake) { await ui.wake.release(); ui.wake = null; } } catch (e) { /* ignore */ }
		$('ringBar').style.strokeDashoffset = ui.flash === 'done' ? 0 : RING;
		render();
	}
};
$('btnAbort').onclick = async () => {
	if (await confirmDialog({ title: 'Cancel flashing?', text: 'The device will keep its current firmware.', ok: 'Cancel flashing', cancel: 'Keep going', danger: true })) fl.abortFlash();
};
window.addEventListener('beforeunload', e => { if (ui.flash === 'run') { e.preventDefault(); e.returnValue = ''; } });

function confetti() {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	const box = $('confetti'), colors = ['#3d7bfd', '#9cb3a4', '#e8e8ec', '#1c1d22', '#7fa2ff'];
	for (let i = 0; i < 60; i++) {
		const c = el('i');
		c.style.left = (Math.random() * 100) + 'vw';
		c.style.background = colors[i % colors.length];
		c.style.setProperty('--dx', (Math.random() * 30 - 15) + 'vw');
		c.style.setProperty('--rot', (Math.random() * 1440 - 720) + 'deg');
		c.style.animationDuration = (2.2 + Math.random() * 2) + 's';
		c.style.animationDelay = (Math.random() * .6) + 's';
		box.appendChild(c);
	}
	setTimeout(() => { box.textContent = ''; }, 5200);
}

/* ---------- settings (custom firmware) ---------- */
const TX_POWER = [[63, 10.46], [61, 10.29], [58, 10.01], [56, 9.81], [53, 9.48], [51, 9.24], [49, 8.97], [47, 8.73], [45, 8.44], [43, 8.13], [41, 7.79], [39, 7.41], [37, 7.02],
	[35, 6.6], [33, 6.14], [31, 5.65], [29, 5.13], [27, 4.57], [25, 3.94], [23, 3.23], [191, 3.01], [189, 2.81], [187, 2.61], [185, 2.39], [182, 1.99], [180, 1.73], [178, 1.45],
	[176, 1.17], [174, .9], [172, .58], [169, .04], [168, -.14], [164, -.97], [162, -1.42], [160, -1.89], [158, -2.48], [156, -3.03], [154, -3.61], [152, -4.26], [150, -5.03],
	[148, -5.81], [146, -6.67], [144, -7.65], [142, -8.65], [140, -9.89], [138, -11.4], [136, -13.29], [134, -15.88], [132, -19.27], [130, -25.18]];
const i8 = n => (n << 24) >> 24;
const SMILEY = ['Off', '^_^', '-∧-', 'Δ△Δ', '(   )', '(^_^)', '(-∧-)', '(Δ△Δ)'];

function cfgFields(c, hw) {
	const v = c.ver;
	const lcdFam = hw < 15 || (hw >= 30 && hw <= 33) || hw === 38 || hw === 49 || hw === 52 || hw === 62;
	const clock = hw === 9 || hw === 12 || hw === 62, h49 = hw === 49, std = lcdFam && !clock && !h49;
	const bit = (key, mask) => ({ get: x => !!(x[key] & mask), set: (x, on) => { x[key] = on ? x[key] | mask : x[key] & ~mask; } });
	const G = [];
	const group = (title, items) => { items = items.filter(Boolean); if (items.length) G.push({ title, items }); };
	const sel = (label, hint, options, get, set) => ({ type: 'select', label, hint, options, get, set });
	const tog = (label, hint, b) => Object.assign({ type: 'toggle', label, hint }, b);
	const num = (label, hint, o) => Object.assign({ type: 'number', label, hint }, o);
	const advMs = x => x.advertising_interval * 62.5;

	group('Display', [
		lcdFam && sel('Temperature unit', 'Shown on the screen', [[0, '°C'], [1, '°F']], x => (x.flg & 16) ? 1 : 0, (x, n) => { x.flg = n ? x.flg | 16 : x.flg & ~16; }),
		(std || h49) && sel('Smiley', 'Symbol on the display', ([2, 6, 7].includes(hw) ? [[0, 'Off'], [5, 'Line']] : SMILEY.map((s, i) => [i, s])),
			x => x.flg2 & 7, (x, n) => { x.flg2 = (x.flg2 & ~7) | (n & 7); }),
		lcdFam && hw !== 62 && tog('Comfort indicator', 'Smiley follows the comfort range', bit('flg', 4)),
		std && tog('Show battery', 'Alternate battery level on screen', bit('flg', 32)),
		h49 && tog('Show battery', 'Battery level on screen', bit('flg', 8)),
		std && tog(v >= 0x18 ? 'Show clock' : 'Blinking smiley', v >= 0x18 ? 'Alternate the time on screen (set the clock first)' : '', bit('flg', 8)),
		(clock || h49) && tog('12-hour clock', 'AM / PM time format', bit('flg', 32)),
		clock && sel('Main screen shows', 'The large number on the display', [[0, 'Time'], [1, 'Temperature'], [2, 'Humidity'], [3, hw === 62 ? 'CO₂' : 'Battery %'], [4, 'Battery V'], [5, 'External number']]
			.concat((c.flg2 & 7) > 5 ? [[c.flg2 & 7, 'Mode ' + (c.flg2 & 7)]] : []), x => x.flg2 & 7, (x, n) => { x.flg2 = (x.flg2 & ~7) | (n & 7); }),
		clock && hw !== 62 && tog('Two decimal places', 'Show temperature and humidity as 0.01', bit('flg', 8)),
		clock && v > 0x48 && tog('Show weekday', 'Day of the week on the display', { get: x => !(x.temp_offset & 128), set: (x, on) => { x.temp_offset = i8(on ? x.temp_offset & ~128 : x.temp_offset | 128); } }),
		hw === 12 && v > 0x48 && tog('Date as DD/MM', 'Instead of MM/DD', { get: x => !!(x.temp_offset & 64), set: (x, on) => { x.temp_offset = i8(on ? x.temp_offset | 64 : x.temp_offset & ~64); } }),
		h49 && tog('Show weekday', 'Day of the week on the display', { get: x => !!(x.temp_offset & 128), set: (x, on) => { x.temp_offset = i8(on ? x.temp_offset | 128 : x.temp_offset & ~128); } }),
		lcdFam && (v >= 0x43 || h49) && tog('Screen off', 'Turn the display off to save battery', bit('flg2', 0x80)),
	]);
	const advOpts = lcdFam
		? [[0, 'ATC1441'], [1, 'PVVX (custom)'], [2, 'MiHome'], [3, v >= 0x45 ? 'BTHome v2' : v >= 0x37 ? 'BTHome v1' : 'All']]
		: v < 0x48 ? [[0, 'BTHome v2'], [1, 'PVVX (custom)'], [2, 'MiHome'], [3, 'BTHome v1']] : [[0, 'ATC1441'], [1, 'PVVX (custom)'], [2, 'MiHome'], [3, 'BTHome v2']];
	group('Advertising', [
		hw !== 62 && sel('Advertising format', 'What your hub or app listens for', advOpts, x => x.flg & 3, (x, n) => { x.flg = (x.flg & ~3) | (n & 3); }),
		v >= 0x22 && tog('Encrypted beacon', 'Encrypt advertisements with the bind key', bit('flg2', 0x08)),
		(!lcdFam || v >= 0x30) && tog('AD flags', 'Compatibility with third-party software', bit('flg2', 0x10)),
		num('Advertising interval', 'Milliseconds, 62.5 ms steps', { min: 62.5, max: 15937.5, step: 62.5, get: advMs, set: (x, n) => { x.advertising_interval = clamp(Math.round(n / 62.5), 1, 255); } }),
		num('Measure interval', x => 'Every ' + (advMs(x) * x.measure_interval / 1000).toFixed(1) + ' s (× advertising interval)', { min: 1, max: 255, step: 1, get: x => x.measure_interval, set: (x, n) => { x.measure_interval = clamp(Math.round(n), 1, 255); } }),
	]);
	const tx = TX_POWER.map(p => [p[0], (p[0] & 0x80 ? 'VANT ' : 'VBAT ') + (p[1] > 0 ? '+' : '') + p[1].toFixed(2) + ' dBm']);
	if (!tx.some(p => p[0] === c.rf_tx_power)) tx.unshift([c.rf_tx_power, 'Custom (' + c.rf_tx_power + ')']);
	const latMax = v > 0x40 ? 49 : 200;
	group('Radio', [
		sel('TX power', 'Higher reaches further, uses more battery', tx, x => x.rf_tx_power, (x, n) => { x.rf_tx_power = n; }),
		v >= 0x36 && tog('BT 5 PHY', 'LE 2M / coded PHY and CSA2 support', bit('flg2', 0x20)),
		v >= 0x42 && tog('Long range', 'Coded PHY advertising — BT 5 receivers only', bit('flg2', 0x40)),
		num('Connect latency', 'Milliseconds, 20 ms steps', { min: 20, max: (latMax + 1) * 20, step: 20, get: x => (x.connect_latency + 1) * 20, set: (x, n) => { x.connect_latency = clamp(Math.round(n / 20) - 1, 0, latMax); } }),
	]);
	group('Sensor & memory', [
		(lcdFam || v >= 0x48) && tog('Low-power measuring', 'Sensor measures in low-power mode', bit('flg', 128)),
		tog('Stream when connected', 'Send live measurements over the connection', bit('flg', 64)),
		v < 0x47 && num('Temperature offset', '°C, −12.7 … 12.7', { min: -12.7, max: 12.7, step: .1, get: x => x.temp_offset / 10, set: (x, n) => { x.temp_offset = clamp(Math.round(n * 10), -127, 127); } }),
		v < 0x47 && num('Humidity offset', '%, −12.7 … 12.7', { min: -12.7, max: 12.7, step: .1, get: x => x.humi_offset / 10, set: (x, n) => { x.humi_offset = clamp(Math.round(n * 10), -127, 127); } }),
		v >= 0x20 && num('History averaging', x => x.av_meas_mem ? 'Store one record every ' + (advMs(x) * x.measure_interval * x.av_meas_mem / 60000).toFixed(1) + ' min' : 'Recording to flash is off',
			{ min: 0, max: 255, step: 1, get: x => x.av_meas_mem, set: (x, n) => { x.av_meas_mem = clamp(Math.round(n), 0, 255); } }),
	]);
	return G;
}

const cfgKey = c => [c.flg, c.flg2, c.temp_offset, c.humi_offset, c.advertising_interval, c.measure_interval, c.rf_tx_power, c.connect_latency, c.lcd_tint, c.hver, c.av_meas_mem].join(',');

function buildCfg(c) {
	const form = $('cfgForm');
	form.textContent = '';
	ui.cfgWork = Object.assign({}, c);
	ui.cfgBase = cfgKey(c);
	const w = ui.cfgWork, hints = [];
	$('cfgSub').textContent = (fl.hwName(fl.s.hwId) || 'Device') + ' · firmware v' + (c.ver >> 4) + '.' + (c.ver & 15);
	const dirty = () => {
		$('btnCfgSave').disabled = cfgKey(w) === ui.cfgBase;
		hints.forEach(h => h());
		showMeasure();
		if (!$('btnCfgSave').disabled) { $('cfgStatus').textContent = 'Unsaved changes'; $('cfgStatus').className = 'inline-status'; }
		else if ($('cfgStatus').textContent === 'Unsaved changes') $('cfgStatus').textContent = '';
	};
	for (const g of cfgFields(c, fl.s.hwId)) {
		form.appendChild(el('h4', null, g.title));
		const grid = el('div', 'cfg-grid');
		for (const f of g.items) {
			const item = el('div', 'cfg-item'), txt = el('div');
			txt.appendChild(el('span', null, f.label));
			const hint = el('small'); txt.appendChild(hint);
			const upd = () => { hint.textContent = typeof f.hint === 'function' ? f.hint(w) : (f.hint || ''); };
			upd(); hints.push(upd);
			item.appendChild(txt);
			const initial = f.get(c);
			const mark = () => item.classList.toggle('changed', f.get(w) !== initial);
			if (f.type === 'toggle') {
				const sw = el('label', 'switch'), inp = el('input'); inp.type = 'checkbox'; inp.checked = initial; inp.setAttribute('aria-label', f.label);
				inp.onchange = () => { f.set(w, inp.checked); mark(); dirty(); };
				sw.appendChild(inp); sw.appendChild(el('i')); item.appendChild(sw);
			} else if (f.type === 'select') {
				const s = el('select'); s.setAttribute('aria-label', f.label);
				f.options.forEach(o => { const op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); });
				s.value = String(initial);
				s.onchange = () => { f.set(w, parseInt(s.value, 10)); mark(); dirty(); };
				item.appendChild(s);
			} else {
				const inp = el('input'); inp.type = 'number'; inp.min = f.min; inp.max = f.max; inp.step = f.step; inp.value = initial; inp.setAttribute('aria-label', f.label);
				inp.oninput = () => { const n = parseFloat(inp.value); if (!isNaN(n)) { f.set(w, n); mark(); dirty(); } };
				inp.onchange = () => { inp.value = f.get(w); };
				item.appendChild(inp);
			}
			grid.appendChild(item);
		}
		form.appendChild(grid);
	}
	$('btnCfgSave').disabled = true;
}
fl.on('config', c => {
	if (c.ver >= 0x10) buildCfg(c);
	if (ui.cfgSaving) { ui.cfgSaving = false; $('cfgStatus').textContent = 'Saved ✓'; $('cfgStatus').className = 'inline-status ok'; toast('Settings saved', 'ok'); }
	render();
});
$('btnCfgSave').onclick = () => guard(null, async () => {
	$('cfgStatus').textContent = 'Saving…'; $('cfgStatus').className = 'inline-status busy';
	ui.cfgSaving = true;
	try { await fl.sendConfig(ui.cfgWork); }
	catch (e) { ui.cfgSaving = false; $('cfgStatus').textContent = 'Save failed'; $('cfgStatus').className = 'inline-status err'; throw e; }
});
$('btnCfgReload').onclick = () => guard(null, () => fl.sendCommand('55'));
$('btnSetTime').onclick = () => guard(null, async () => { await fl.setTime(); toast('Clock set', 'ok'); });
$('btnCfgDefault').onclick = () => guard(null, async () => {
	if (await confirmDialog({ title: 'Restore default settings?', text: 'All configuration values on the device will be reset to the firmware defaults.', ok: 'Restore defaults', cancel: 'Cancel', danger: true }))
		await fl.sendCommand('56');
});
$('cmdForm').addEventListener('submit', e => {
	e.preventDefault();
	const v = $('cmdInput').value;
	guard(null, async () => { await fl.sendCommand(v); $('cmdInput').value = ''; });
});

/* ---------- boot ---------- */
(async function () {
	const stageInfo = document.querySelector('.stage-info');
	const n = el('div', 'note'); n.id = 'stageNote'; n.hidden = true; n.style.margin = '14px 0 0';
	stageInfo.after(n);

	const pill = $('supportPill'), label = pill.querySelector('span');
	if (demo) { pill.classList.add('demo'); label.textContent = 'Demo · simulated device'; }
	else if (!TF.MiFlasher.supported) { pill.classList.add('bad'); label.textContent = 'Web Bluetooth unavailable'; $('unsupported').hidden = false; $('btnConnect').disabled = true; }
	else {
		pill.classList.add('ok'); label.textContent = 'Web Bluetooth ready';
		try {
			if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) { pill.classList.replace('ok', 'bad'); label.textContent = 'No Bluetooth adapter found'; }
		} catch (e) { /* ignore */ }
	}
	render();
	if (!demo && !TF.MiFlasher.supported) $('btnConnect').disabled = true;
	await FW.loadCatalog();
	if (FW.catalog.loaded) fl.log('Firmware list loaded — custom v' + (FW.catalog.main.version >> 4) + '.' + (FW.catalog.main.version & 15), 'dim');
	else fl.log('Could not load the firmware list: ' + FW.catalog.error, 'warn');
	ui.tilesKey = '';
	render();
})();
})();
