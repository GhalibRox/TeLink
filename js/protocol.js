/*
 * ThermoFlash — BLE protocol layer.
 * Protocol logic ported from pvvx's TelinkMiFlasher (https://github.com/pvvx/ATC_MiThermometer),
 * itself based on atc1441's work. This file contains no UI code.
 */
(function () {
'use strict';

const U = {
	OTA_SVC: '00010203-0405-0607-0809-0a0b0c0d1912',
	OTA_CHR: '00010203-0405-0607-0809-0a0b0c0d2b12',
	CUSTOM_SVC: '00001f10-0000-1000-8000-00805f9b34fb',
	CUSTOM_CHR: '00001f1f-0000-1000-8000-00805f9b34fb',
	QING_SVC: '22210000-554a-4546-5542-46534450464d',
	MI_SVC: 'ebe0ccb0-7a0a-4b0c-8a1a-6ff2997da3a6',
	MI_SPEED: 'ebe0ccd8-7a0a-4b0c-8a1a-6ff2997da3a6',
	MI_TEMP: 'ebe0ccc1-7a0a-4b0c-8a1a-6ff2997da3a6',
	ENV_SVC: '0000181a-0000-1000-8000-00805f9b34fb',
	TEST_SVC: '0000ffe0-0000-1000-8000-00805f9b34fb',
	BTHOME_SVC: '0000fcd2-0000-1000-8000-00805f9b34fb',
	ZB_CHR: '0000fff4-0000-1000-8000-00805f9b34fb',
	DEVINFO_SVC: '0000180a-0000-1000-8000-00805f9b34fb',
};

const MAX_BLE_OTA_SIZE = 0x20000; // 128 KB
const MAX_EXT_OTA_SIZE = 0x34000; // 208 KB

const HW_NAMES = ['LYWSD03MMC', 'MHO-C401 (old)', 'CGG1-M (2020, 2021)', 'LYWSD03MMC', 'LYWSD03MMC', 'LYWSD03MMC', 'CGDK2',
	'CGG1-M (2022)', 'MHO-C401 (2022)', 'MJWSD05MMC (ch)', 'LYWSD03MMC', 'MHO-C122', 'MJWSD05MMC (en)', 'MJWSD06MMC', 'LYWSD03MMC',
	'ID15', 'TB03F', 'TS0201', 'TNKS', 'THB2', 'BTH01', 'TH05', 'TH03Z', 'THB1', 'TH05D', 'TH05F', 'THB3', 'ZTH01', 'ZTH02', 'PLM1',
	'TH03 (DIY)', 'LKTMZL02', 'KEY2', 'ZTH05', 'TH04', 'CB3S', 'HS09', 'ZY-ZTH02', 'ZY-ZTH02/03-Pro', 'ZG-227Z', 'TS0202_PIR1',
	'TS0202_PIR2', 'HDP16', 'TN_6ATAG3', 'ZG-303Z', 'ZBeacon-TH01', 'ZBeaconMC', 'ZBeaconMC2', 'RSH_HS03', 'LYWSD02MMC', 'ZG204ZL',
	'ZG204ZV', 'TS0201_WING', 'ZG223Z', 'DIY-SCD41', 'ZG-204ZV1', 'ZG-204ZV2-TH', 'ZG-204ZV2', 'ZBEACON-TH01-v2', 'TH03_ZBPS1.0',
	'ZG-204ZS', 'KCTW1Z', 'MJWSD07MMC (ch)'];

const SENSOR_NAMES = ['None', 'SHTC3', 'SHT4x', 'SHT30', 'CHT8305', 'AHT20/30', 'CHT8215', 'INA226', 'MY18B20', 'MY18B20x2',
	'HX71X', 'PWMRH', 'NTC', 'INA3221', 'SCD41', 'BME280', 'BMP280', 'PCF85163', 'MCU', 'STCC4', 'ENS160'];

const OTA_ERRORS = ['Success', 'Lost one or more packets', 'CRC error in data', 'Error writing data to flash',
	'Lost last one or more packets', 'Timeout', 'Firmware CRC check failed'];

const HELP_SIGNED = 'https://github.com/pvvx/ATC_MiThermometer/issues/602';

/* ---------- helpers ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function hexToBytes(hex) {
	const out = new Uint8Array(hex.length >> 1);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
	return out;
}
function bytesToHex(data) {
	const a = data instanceof Uint8Array ? data : new Uint8Array(data);
	let s = '';
	for (let i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16);
	return s;
}
function hex(n, len) {
	let s = (n >>> 0).toString(16).toUpperCase();
	while (s.length < len) s = '0' + s;
	return s;
}
function hex2ascii(h) {
	let s = '';
	for (let i = 0; i < h.length && h.substr(i, 2) !== '00'; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16));
	return s;
}
function crc16(buf) {
	let crc = 0xFFFF;
	for (let i = 0; i < buf.length; i++) {
		crc ^= buf[i];
		for (let j = 0; j < 8; j++) crc = (crc & 1) ? (crc >> 1) ^ 0xA001 : crc >> 1;
	}
	return crc;
}
function randomIdHex(length) {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	let r = '';
	for (let i = 0; i < length; i++) r += chars.charAt(Math.floor(Math.random() * chars.length));
	return bytesToHex(new TextEncoder().encode(r));
}
function view2bytes(v) { return new Uint8Array(v.buffer, v.byteOffset, v.byteLength); }

// Android Chrome allows only one GATT operation at a time: serialize them all.
(function () {
	if (typeof BluetoothRemoteGATTCharacteristic === 'undefined' || window.__gattQueue) return;
	let q = Promise.resolve();
	const wrap = (proto, name) => {
		const orig = proto[name];
		if (!orig) return;
		proto[name] = function (...args) {
			const run = () => orig.apply(this, args);
			const p = q.then(run, run);
			q = p.catch(() => {});
			return p;
		};
	};
	['readValue', 'writeValue', 'writeValueWithResponse', 'writeValueWithoutResponse', 'startNotifications', 'stopNotifications']
		.forEach(n => wrap(BluetoothRemoteGATTCharacteristic.prototype, n));
	if (typeof BluetoothRemoteGATTDescriptor !== 'undefined')
		['readValue', 'writeValue'].forEach(n => wrap(BluetoothRemoteGATTDescriptor.prototype, n));
	window.__gattQueue = true;
})();

class Emitter {
	constructor() { this._l = {}; }
	on(ev, fn) { (this._l[ev] = this._l[ev] || []).push(fn); return this; }
	emit(ev, data) { (this._l[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }
}

function blankState() {
	return {
		connected: false, connecting: false, name: '', kind: null,
		flags: { ota: false, custom: false, qingping: false, mi: false, devId: false, test: false, bthome: false, devInfo: false },
		devinfo: { fr: null, hr: null, sr: null },
		hwId: null, miConnected: false, loggedIn: false, canActivate: false, canSkip: false, keysRequired: false, helpUrl: null,
		cfg: null, zb: false, bigOta: false, fwMaxSize: MAX_BLE_OTA_SIZE, fsign: '',
		keys: { id: '', token: '', bindKey: '' }, authStatus: '', authBusy: false,
		measure: null, flashing: false, note: '',
	};
}

class MiFlasher extends Emitter {
	constructor() {
		super();
		this.device = null;
		this.s = blankState();
		this.confirm = async () => true; // UI replaces this
		this._gen = 0;
		this._resetSession();
	}

	static get supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

	_resetSession() {
		this.server = null; this.otaChar = null; this.setChar = null; this.speedChar = null;
		this.enc10 = null; this.enc19 = null;
		this._mode = 0; this._st = 0; this._activated = false;
		this._keypair = null; this._ownPub = ''; this._devPub = ''; this._writeDid = '';
		this._knownId = ''; this._newId = '00626c742e332e31323976' + randomIdHex(6) + '673030';
		this._rnd = ''; this._rndRecv = ''; this._expInfo = ''; this._sendInfo = ''; this._infoRecv = '';
		this._ext = null; this._abort = false;
	}

	log(msg, level) { this.emit('log', { msg: String(msg), level: level || 'info' }); }
	changed() { this.emit('state', this.s); }
	hwName(id) {
		if (id == null) return null;
		return id < HW_NAMES.length ? HW_NAMES[id] : 'Unknown or DIY (' + id + ')';
	}

	/* ---------- connection ---------- */
	async connect(namePrefix) {
		if (!MiFlasher.supported) throw new Error('Web Bluetooth is not available in this browser.');
		const opts = {
			optionalServices: [U.CUSTOM_SVC, U.OTA_SVC, U.MI_SVC, U.QING_SVC, 0x180a, 0x181c, 0x181e, 0xfe95, 0x1f10, 0x1f11, 0x181a, 0xfff9, 0xfdcd, 0xffe0, 0xfcd2],
		};
		const filters = (namePrefix || '').split(',').map(x => x.trim()).filter(Boolean).map(x => ({ namePrefix: x }));
		if (filters.length) opts.filters = filters; else opts.acceptAllDevices = true;
		this.disconnect(true);
		this.log('Searching for devices…');
		this.emit('scanning', true);
		let device;
		try { device = await navigator.bluetooth.requestDevice(opts); }
		finally { this.emit('scanning', false); }
		if (this.device && this._onDisc) this.device.removeEventListener('gattserverdisconnected', this._onDisc);
		this.device = device;
		this._onDisc = () => this._onDisconnected();
		device.addEventListener('gattserverdisconnected', this._onDisc);
		await this._connectLoop();
	}

	async reconnect() {
		if (!this.device) throw new Error('No device selected yet.');
		this.disconnect(true);
		this.log('Reconnecting to ' + (this.device.name || 'device') + '…');
		await this._connectLoop();
	}

	disconnect(silent) {
		this._gen++;
		this._abort = true;
		const was = this.s.connected || this.s.connecting;
		try { if (this.device && this.device.gatt.connected) this.device.gatt.disconnect(); } catch (e) { /* ignore */ }
		this._failExt('Disconnected');
		this._resetSession();
		this.s = blankState();
		if (was && !silent) this.log('Disconnected.');
		this.changed();
	}

	_onDisconnected() {
		if (!this.s.connected && !this.s.connecting) return;
		if (this.s.connecting) return; // the connect loop handles it
		this._gen++;
		this._failExt('Disconnected');
		const flashing = this.s.flashing;
		this._resetSession();
		this.s = blankState();
		if (!flashing) this.log('Device disconnected.', 'warn');
		this.changed();
		this.emit('disconnected', { flashing });
	}

	async _connectLoop() {
		const gen = ++this._gen;
		const name = this.device.name || 'device';
		this.s = blankState();
		this.s.connecting = true; this.s.name = this.device.name || '';
		this.changed();
		this.log('Connecting to ' + name + '…');
		let lastErr = null;
		for (let attempt = 0; attempt <= 5; attempt++) {
			if (gen !== this._gen) return;
			if (attempt) {
				this.log('Reconnect attempt ' + attempt + ' of 5', 'warn');
				try { this.device.gatt.disconnect(); } catch (e) { /* ignore */ }
				await sleep(400);
				this._resetSession();
				const keep = this.s.name;
				this.s = blankState(); this.s.connecting = true; this.s.name = keep;
			}
			this._noRetry = false;
			try {
				await this._session(gen);
				if (gen !== this._gen) return;
				this.s.connecting = false; this.s.connected = true;
				this.changed();
				this.emit('connected', this.s);
				return;
			} catch (e) {
				if (gen !== this._gen) return;
				lastErr = e;
				this.log(e && e.message ? e.message : e, 'error');
				if (this._noRetry) break;
			}
		}
		this.log('Could not set up the connection' + (this._noRetry ? '.' : ' — too many attempts.'), 'error');
		try { this.device.gatt.disconnect(); } catch (e) { /* ignore */ }
		this._resetSession();
		this.s = blankState();
		this.changed();
		throw lastErr || new Error('Connection failed');
	}

	async _session(gen) {
		const s = this.s, dev = this.device;
		this.server = await dev.gatt.connect();
		const services = await this.server.getPrimaryServices();
		const f = s.flags;
		for (const sv of services) {
			if (sv.uuid === U.OTA_SVC) f.ota = true;
			else if (sv.uuid === U.CUSTOM_SVC) f.custom = true;
			else if (sv.uuid === U.QING_SVC) f.qingping = true;
			else if (sv.uuid === U.MI_SVC) f.mi = true;
			else if (sv.uuid === U.ENV_SVC) f.devId = true;
			else if (sv.uuid === U.TEST_SVC) f.test = true;
			else if (sv.uuid === U.BTHOME_SVC) f.bthome = true;
			else if (sv.uuid === U.DEVINFO_SVC) f.devInfo = true;
		}
		const name = s.name;

		if (!f.ota) {
			this._noRetry = true;
			this.log('Telink OTA service not found on this device.', 'warn');
			await this._readDevInfo();
			if (f.bthome) {
				s.kind = 'thb';
				s.note = 'This looks like a THB/BTHome (PHY62x2) device. Use the PHY62x2BTHome tool for it.';
				s.helpUrl = 'https://pvvx.github.io/THB2/web/PHY62x2BTHome.html';
			} else if (f.mi) {
				s.kind = 'mi';
				s.note = 'Mi device detected, but it does not expose the Telink OTA service — it cannot be flashed over the air from here.';
				if (name.substr(0, 10) === 'LYWSD02MMC') { s.hwId = 49; s.canActivate = true; await this._miAction(); }
			} else {
				s.kind = 'unsupported';
				s.note = 'This device does not expose a Telink OTA service, so it cannot be flashed with this tool.';
			}
			return;
		}

		const otaSvc = await this.server.getPrimaryService(U.OTA_SVC);
		this.otaChar = await otaSvc.getCharacteristic(U.OTA_CHR);
		await this._readDevInfo();
		if (gen !== this._gen) return;
		const fr = s.devinfo.fr || '';

		if (f.mi) {
			s.kind = 'mi';
			this.log('Detected Mi device (stock firmware)');
			s.canActivate = true;
			if (name.substr(0, 10) === 'LYWSD02MMC') { s.hwId = 49; s.fwMaxSize = MAX_BLE_OTA_SIZE; }
			else if (name.substr(0, 10) === 'MJWSD05MMC') {
				s.fwMaxSize = MAX_EXT_OTA_SIZE;
				s.helpUrl = 'https://github.com/pvvx/ATC_MiThermometer/issues/307';
				s.note = 'MJWSD05MMC: if activation fails, reset the pairing first — hold both side buttons for a few seconds until the screen blinks, then briefly press the top button and then the bottom button. The Bluetooth icon starts flashing; connect and activate again.';
			}
			if (name.substr(0, 10) === 'MJWSD07MMC') {
				s.keysRequired = true; s.canActivate = false; s.helpUrl = 'https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor';
				s.note = 'MJWSD07MMC firmware requires registration in Mi Home first. Extract the device ID, token and bind key from the Xiaomi cloud, then log in with them.';
				s.fwMaxSize = MAX_EXT_OTA_SIZE; s.hwId = 62;
			} else if (name.substr(0, 10) === 'LYWSD03MMC' && fr.substr(0, 10) === '2.1.1_0159') {
				s.keysRequired = true; s.canActivate = false; s.helpUrl = HELP_SIGNED;
				s.note = 'LYWSD03MMC firmware 2.1.1_0159 requires registration in Mi Home first. Extract the device ID, token and bind key, then log in with them.';
				s.fwMaxSize = MAX_BLE_OTA_SIZE; s.fsign = 'sign_2.1.1_0159c.bin';
			} else if (name.substr(0, 10) === 'MJWSD06MMC' && fr.substr(0, 4) === '0009') {
				s.keysRequired = true; s.canActivate = false; s.helpUrl = 'https://github.com/pvvx/ATC_MiThermometer/issues/636';
				s.note = 'MJWSD06MMC firmware 2.1.1_0009 requires registration in Mi Home first. Extract the device ID, token and bind key, then log in with them.';
				s.fwMaxSize = MAX_EXT_OTA_SIZE; s.hwId = 13;
			}
			await this._miAction();
		} else if (f.bthome) {
			s.kind = 'zb';
			this.log('Detected ZB device (Zigbee firmware with BLE OTA)');
			await this._zbAction();
		} else if (f.custom) {
			if (f.test) {
				s.kind = 'test';
				s.note = 'Test/alternative firmware detected. Use the SDK TelinkOTA tool for this device.';
				s.helpUrl = 'https://pvvx.github.io/ATC_MiThermometer/TelinkOTA.html';
				this.log('Detected test device');
			} else {
				await this._customAction();
			}
		} else if (f.qingping) {
			s.kind = 'qingping';
			s.canActivate = true;
			await this._qingAction();
		} else {
			s.kind = 'unknown';
			s.canActivate = true; s.canSkip = true;
			this.log('Connected — unknown firmware, trying Mi authorization');
			f.mi = true;
			await this._miAuth();
		}
	}

	async _readStr(svc, uuid) {
		try {
			const c = await svc.getCharacteristic(uuid);
			const v = await c.readValue();
			return new TextDecoder('utf-8').decode(v).replace(/\0+$/, '');
		} catch (e) { return null; }
	}

	async _readDevInfo() {
		const s = this.s;
		if (!s.flags.devInfo) return;
		try {
			const svc = await this.server.getPrimaryService(0x180a);
			s.devinfo.fr = await this._readStr(svc, 0x2a26);
			s.devinfo.hr = await this._readStr(svc, 0x2a27);
			s.devinfo.sr = await this._readStr(svc, 0x2a28);
			if (s.devinfo.hr) this.log('Hardware revision: ' + s.devinfo.hr);
			if (s.devinfo.sr) this.log('Software revision: ' + s.devinfo.sr);
			if (s.devinfo.fr) this.log('Firmware revision: ' + s.devinfo.fr);
		} catch (e) { console.log(e); }
	}

	/* ---------- stock Mi firmware ---------- */
	async _miAction() {
		const svc = await this.server.getPrimaryService(U.MI_SVC);
		const chars = await svc.getCharacteristics();
		for (const c of chars) {
			if (c.uuid === U.MI_SPEED) this.speedChar = c;
			else if (c.uuid === U.MI_TEMP) {
				try {
					await c.startNotifications();
					c.addEventListener('characteristicvaluechanged', ev => {
						const v = ev.target.value;
						if (v.byteLength < 5) return;
						const m = { temp: v.getInt16(0, true) / 100, humi: v.getUint8(2), vbat: v.getUint16(3, true) };
						if (v.byteLength === 7) m.co2 = v.getUint16(5, true);
						this.s.measure = m;
						this.emit('measure', m);
					});
				} catch (e) { console.log(e); }
			}
		}
		await this._miAuth();
	}

	async _qingAction() {
		const name = this.s.name;
		this.log('Detected Qingping device');
		try {
			const svc = await this.server.getPrimaryService(U.QING_SVC);
			if (name.substr(0, 15) === 'Qingping Motion') {
				try {
					const c17 = await svc.getCharacteristic(0x0017);
					await c17.writeValue(new Uint8Array([0x01, 0x02]));
					await c17.writeValue(new Uint8Array([0x01, 0x13]));
				} catch (e) { console.log(e); }
			}
			const c100 = await svc.getCharacteristic(0x0100);
			await c100.startNotifications();
			c100.addEventListener('characteristicvaluechanged', ev => {
				const v = ev.target.value;
				if (v.byteLength >= 6 && v.getUint16(0, true) === 0x1706) {
					const m = { temp: v.getInt16(2, true) / 10, humi: v.getInt16(4, true) / 10 };
					this.s.measure = m; this.emit('measure', m);
				} else if (v.byteLength >= 3 && v.getUint16(0, true) === 0x0202) {
					this.log('Battery: ' + v.getUint8(2) + '%');
				}
			});
		} catch (e) { console.log(e); }
		this.s.note = 'Qingping device: put it in pairing mode first (hold the button ~2 s until the Bluetooth icon/LED blinks), then run the activation.';
		await this._miAuth();
	}

	async _send(hexStr, chr) {
		if (!chr) throw new Error('Characteristic not available');
		console.log('Send: ' + hexStr);
		await chr.writeValue(hexToBytes(hexStr));
	}

	async _miAuth() {
		const s = this.s;
		const svc = await this.server.getPrimaryService(0xfe95);
		this.enc10 = await svc.getCharacteristic(0x0010);
		this.enc19 = await svc.getCharacteristic(0x0019);
		s.miConnected = true;
		await this.enc10.startNotifications();
		this.enc10.addEventListener('characteristicvaluechanged', ev => this._onEnc10(bytesToHex(view2bytes(ev.target.value))));
		await this.enc19.startNotifications();
		this.enc19.addEventListener('characteristicvaluechanged', ev => {
			this._onEnc19(bytesToHex(view2bytes(ev.target.value))).catch(e => this._authFail('Update error: ' + (e.message || e)));
		});

		// Resolve the hardware version from the device name / revision strings
		const name = s.name, hr = (s.devinfo.hr || '').substr(0, 4), fr = s.devinfo.fr || '';
		let hver = null;
		if (name === 'LYWSD03MMC') {
			if (hr === 'B1.4' || hr === '0000') hver = 0x80;
			else if (hr === 'B1.5') hver = 10;
			else if (hr === 'B1.6') hver = 3;
			else if (hr === 'B1.9') hver = 4;
			else if (hr === 'B1.7' || hr === 'B2.0') hver = 5;
			else if (hr === 'B1.1') hver = 14;
			else hver = 0;
		} else if (name.substr(0, 8) === 'MHO-C401') {
			const isNew = await this.confirm({
				title: 'Which MHO-C401 is this?',
				text: 'MHO-C401 comes in two hardware versions that need different firmware. Newer units (2022 and later) use the “N” firmware.',
				ok: 'New version (2022+)', cancel: 'Old version',
			});
			hver = isNew ? 8 : 1;
		} else if (name.substr(0, 4) === 'C121') hver = 11;
		else if (name.substr(0, 20) === 'Qingping Temp & RH M') hver = 2;
		else if (name.substr(0, 18) === 'Qingping Temp RH M') hver = 7;
		else if (name.substr(0, 21) === 'Qingping Temp RH Lite') hver = 6;
		else if (name === 'MJWSD05MMC') hver = fr.substr(0, 4) === '0005' ? 12 : 9;
		if (hver != null) s.hwId = hver & 0x0f;
		if (name === 'MJWSD07MMC') s.hwId = 62;
		this.log('Connected' + (s.hwId != null ? ' — hardware: ' + this.hwName(s.hwId) : ''), 'ok');
	}

	_authSet(msg, level, busy) {
		this.s.authStatus = msg;
		this.s.authBusy = !!busy;
		this.log(msg, level);
		this.changed();
	}
	_authFail(msg) { this._authSet(msg, 'error', false); this.emit('authfail', msg); }

	_onEnc10(v) {
		console.log('Enc_10: ' + v);
		if (v === '11000000') { this._authSet('Registration successful', 'ok', true); this.sendLogin().catch(e => this._authFail(String(e.message || e))); }
		else if (v === '12000000') this._authFail('Registration failed!');
		else if (v === '13000000') this._authSet('Registration verify successful', 'ok', true);
		else if (v === '14000000') this._authFail('Registration verify failed!');
		else if (v === '21000000') { this.s.loggedIn = true; this._authSet('Login successful', 'ok', false); this.emit('login'); }
		else if (v === '22000000') this._authFail('Login failed: invalid LTMK (wrong token?)');
		else if (v === '23000000') this._authFail('Login failed!');
		else if (v === 'e0000000') this._authFail('Device is not registered!');
		else if (v === 'e1000000') this._authFail('Error: device is already registered!');
		else if (v === 'e2000000') { this.s.loggedIn = true; this._authSet('Already logged in', 'ok', false); this.emit('login'); }
		else if (v === 'e3000000') this._authFail('Error: invalid OOB!');
	}

	async _onEnc19(v) {
		console.log('Enc_19: ' + v);
		const c = this.enc19, send = h => this._send(h, c);
		if (v.substring(0, 6) === '000004') {
			if (v.substring(6, 8) === '00') await send('00000500' + v.substring(8));
			else if (v.substring(6, 8) === '01') { await send('00000501' + v.substring(8)); setTimeout(() => this.sendLogin().catch(e => this._authFail(String(e))), 250); }
			return;
		}
		if (this._mode === 1) { // activation
			const st = this._st;
			if (v.substring(0, 16) === '0000020001000000') {
				this._newId = v.substring(16);
				this.s.keys.id = hex2ascii(this._newId.substring(2));
				await send('00000100'); await sleep(250); await this._startRegister();
			} else if (v === '000000000100') { this._activated = false; await send('00000101'); }
			else if (v === '000000000200') { this._activated = true; await send('00000101'); }
			else if (this._activated && st === 0 && v.substring(0, 4) === '0100') this._knownId = v.substring(4);
			else if (this._activated && st === 0 && v.substring(0, 4) === '0200') {
				this._knownId += v.substring(4);
				this._newId = this._knownId.substring(8);
				this.s.keys.id = hex2ascii(this._knownId.substring(10));
				await send('00000100'); await sleep(250); await this._startRegister();
			} else if (v === '010001000000') { await send('00000100'); await sleep(250); await this._startRegister(); }
			else if (st === 1 && v === '00000101') {
				this._st = 2;
				const pk = this._ownPub;
				await send('0100' + pk.substring(2, 38));
				await send('0200' + pk.substring(38, 74));
				await send('0300' + pk.substring(74, 110));
				await send('0400' + pk.substring(110, 146));
			} else if (v === '000000030400') await send('00000101');
			else if (st === 2 && v.substring(0, 4) === '0100') this._devPub = '04' + v.substring(4);
			else if (st === 2 && (v.substring(0, 4) === '0200' || v.substring(0, 4) === '0300')) this._devPub += v.substring(4);
			else if (st === 2 && v.substring(0, 4) === '0400') {
				this._devPub += v.substring(4);
				await send('00000100');
				await this._makeSharedKey();
			} else if (st === 2 && v === '00000101') {
				this._st = 3;
				await send('0100' + this._writeDid.substring(0, 36));
				await send('0200' + this._writeDid.substring(36, 72));
			} else if (st === 3 && v === '00000100') {
				this._st = 0;
				await this._send('13000000', this.enc10);
			} else if (v === '000001050100') this.log('Received timeout from device', 'warn');
			else if (v === '12000000') this._authFail('Register failed!');
			else if (v === '11000000') this.log('Register successful', 'ok');
		} else { // login
			const st = this._st;
			if (st === 0 && v === '00000101') { this._st = 1; await send('0100' + this._rnd); }
			else if (st === 1 && v === '0000000d0100') { this._st = 2; await send('00000101'); }
			else if (st === 1 && v.substring(0, 8) === '0000020d') {
				this._st = 12; this._rndRecv = v.substring(8); this._loginGenerate(); await send('00000300');
			} else if (st === 2 && v.substring(0, 4) === '0100') {
				this._st = 3; this._rndRecv = v.substring(4); this._loginGenerate(); await send('00000100');
			} else if (st === 3 && v === '0000000c0200') { this._st = 4; await send('00000101'); }
			else if (st === 12 && v.substring(0, 8) === '0000020c') {
				this._st = 13; this._infoRecv = v.substring(8);
				await send('00000300');
				if (this._expInfo === this._infoRecv) { this.log('Received device infos are correct'); await send('0000000a0100'); }
				else { this.log('Received device infos are not correct', 'warn'); this._st = 0; await send('00000100'); }
			} else if (st === 4 && v.substring(0, 4) === '0100') { this._st = 5; this._infoRecv = v.substring(4); }
			else if (st === 5 && v.substring(0, 4) === '0200') {
				this._st = 6; this._infoRecv += v.substring(4);
				if (this._expInfo === this._infoRecv) this.log('Received device infos are correct');
				else this.log('Received device infos are not correct', 'warn');
				await send('00000100'); await send('0000000a0200');
			} else if (st === 6 && v === '00000101') {
				this._st = 7;
				await send('0100' + this._sendInfo.substring(0, 36));
				await send('0200' + this._sendInfo.substring(36, 72));
			} else if (st === 13 && v === '00000101') { this._st = 14; await send('0100' + this._sendInfo); }
			else if (st === 14 && v === '00000100') { this._st = 0; console.log('Waiting for terminating code…'); }
		}
	}

	async _generate() {
		this._keypair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey', 'deriveBits']);
		this._ownPub = bytesToHex(await crypto.subtle.exportKey('raw', this._keypair.publicKey));
	}

	async _startRegister() {
		await this._send('15000000', this.enc10);
		this._mode = 1; this._st = 1;
		await this._generate();
		await this._send('000000030400', this.enc19);
	}

	async _makeSharedKey() {
		const devKey = await crypto.subtle.importKey('raw', hexToBytes(this._devPub), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
		const secret = await crypto.subtle.deriveBits({ name: 'ECDH', namedCurve: 'P-256', public: devKey }, this._keypair.privateKey, 256);
		const shared = bytesToHex(secret);
		const H = sjcl.codec.hex;
		const derived = H.fromBits(sjcl.misc.hkdf(H.toBits(shared), 8 * 64, null, 'mible-setup-info', sjcl.hash.sha256));
		this.s.keys.token = derived.substring(0, 24);
		this.s.keys.bindKey = derived.substring(24, 56);
		const bindA = derived.substring(56, 88);
		this._writeDid = H.fromBits(sjcl.mode.ccm.encrypt(new sjcl.cipher.aes(H.toBits(bindA)), H.toBits(this._newId),
			H.toBits('101112131415161718191A1B'), H.toBits('6465764944'), 32));
		this.emit('keys', this.s.keys);
		this.changed();
		await this._send('000000000200', this.enc19);
	}

	_loginGenerate() {
		const H = sjcl.codec.hex;
		const salt = this._rnd + this._rndRecv, salt1 = this._rndRecv + this._rnd;
		const derived = H.fromBits(sjcl.misc.hkdf(H.toBits(this.s.keys.token), 8 * 64, H.toBits(salt), 'mible-login-info', sjcl.hash.sha256));
		this._expInfo = H.fromBits(new sjcl.misc.hmac(H.toBits(derived.substring(0, 32))).mac(H.toBits(salt1)));
		this._sendInfo = H.fromBits(new sjcl.misc.hmac(H.toBits(derived.substring(32, 64))).mac(H.toBits(salt)));
	}

	/** Start the Mi activation (registration). The device will need re-pairing in Mi Home afterwards. */
	async activate() {
		if (!this.s.miConnected) throw new Error('Not connected to a Mi device.');
		this._authSet('Activating — please wait…', 'info', true);
		this._st = 0; this._mode = 1;
		await this._generate();
		await this._send('a2000000', this.enc10);
	}

	/** Log in with a known token and bind key (hex strings). */
	async login(id, token, bindKey) {
		token = (token || '').trim().toLowerCase(); bindKey = (bindKey || '').trim().toLowerCase();
		if (token.length === 32 && bindKey.length === 24) throw new Error('It looks like the token and bind key are swapped.');
		if (!/^[0-9a-f]{24}$/.test(token)) throw new Error('Mi token must be 24 hex characters (12 bytes).');
		if (!/^[0-9a-f]{32}$/.test(bindKey)) throw new Error('Mi bind key must be 32 hex characters (16 bytes).');
		if (!this.s.miConnected) throw new Error('Not connected to a Mi device.');
		this.s.keys = { id: (id || '').trim(), token, bindKey };
		await this.sendLogin();
	}

	async sendLogin() {
		this._authSet('Logging in — please wait…', 'info', true);
		this._rnd = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
		this._st = 0; this._mode = 0;
		await this._send('24000000', this.enc10);
		await this._send('0000000b0100', this.enc19);
	}

	skipActivation() {
		this.s.loggedIn = true;
		this._authSet('Activation skipped', 'warn', false);
	}

	/* ---------- custom (pvvx) firmware ---------- */
	async _customAction() {
		const s = this.s;
		const svc = await this.server.getPrimaryService(U.CUSTOM_SVC);
		this.setChar = await svc.getCharacteristic(U.CUSTOM_CHR);
		if (!s.flags.devId) {
			s.kind = 'atc';
			s.note = 'Original ATC1441 firmware detected. You can flash a firmware file onto it, or use the raw command console.';
			this.log('Detected ATC1441 custom firmware');
			return;
		}
		s.kind = 'custom';
		this.log('Detected custom (pvvx) firmware');
		await this.setChar.startNotifications();
		this.setChar.addEventListener('characteristicvaluechanged', ev => this._parse(ev.target.value));
		try {
			await this.setChar.readValue();
			await this.setChar.writeValue(new Uint8Array([0x33, 0xC8])); // stream 200 measurements
		} catch (e) {
			s.note = 'Alternative firmware? Try the SDK TelinkOTA tool.';
			s.helpUrl = 'https://pvvx.github.io/ATC_MiThermometer/TelinkOTA.html';
			return;
		}
		const gen = this._gen;
		setTimeout(() => { // the firmware normally pushes its config by itself; ask if it did not
			if (gen !== this._gen || !this.setChar || this.s.flashing) return;
			if (!this.s.cfg) this.setChar.writeValue(new Uint8Array([0x55])).catch(() => {});
			this.setChar.writeValue(new Uint8Array([0x00])).catch(() => {}); // device id: hardware, sensor type, services
		}, 1500);
	}

	async _zbAction() {
		const svc = await this.server.getPrimaryService(U.BTHOME_SVC);
		this.setChar = await svc.getCharacteristic(U.ZB_CHR);
		await this.setChar.startNotifications();
		this.setChar.addEventListener('characteristicvaluechanged', ev => this._parse(ev.target.value));
		try {
			await this.setChar.readValue();
			await this.setChar.writeValue(new Uint8Array([0x57]));
		} catch (e) {
			this.s.note = 'Alternative firmware? Try the SDK TelinkOTA tool.';
			this.s.helpUrl = 'https://pvvx.github.io/ATC_MiThermometer/TelinkOTA.html';
			return;
		}
		const gen = this._gen;
		setTimeout(() => {
			if (gen === this._gen && this.setChar && this.s.hwId == null) this.setChar.writeValue(new Uint8Array([0x00])).catch(() => {});
		}, 1500);
	}

	_parse(value) {
		const s = this.s;
		let len = value.byteLength;
		if (!len) return;
		len--;
		const id = value.getUint8(0);
		const raw = view2bytes(value);
		console.log('Notify 0x' + hex(id, 2) + ' (' + len + ') [' + bytesToHex(raw.subarray(1)) + ']');
		if (id === 0x55 && len >= 9) {
			const prev = s.cfg || s.cfg0 || {};
			const c = {
				ver: value.getUint8(1), flg: value.getUint8(2), flg2: value.getUint8(3),
				temp_offset: value.getInt8(4), humi_offset: value.getInt8(5),
				advertising_interval: value.getUint8(6), measure_interval: value.getUint8(7),
				rf_tx_power: value.getUint8(8), connect_latency: value.getUint8(9),
				lcd_tint: len >= 10 ? value.getUint8(10) : 55,
				hver: prev.hver != null ? prev.hver : null, av_meas_mem: len >= 12 ? value.getUint8(12) : 0,
				ext_hw_id: 0, sw_version: prev.sw_version, services: prev.services, dev_spec_data: prev.dev_spec_data,
			};
			if (len >= 11) { c.hver = value.getUint8(11); if (c.ver < 0x36) c.hver &= 0x87; }
			else if (c.hver == null) c.hver = 0x80;
			if (c.ver < 0x48) {
				s.hwId = c.hver & 0x0F;
				if (len >= 11 && s.hwId === 0x0F) {
					c.ext_hw_id = c.lcd_tint & 0x7f;
					s.hwId = 16 + c.ext_hw_id;
					if (c.lcd_tint & 0x80) s.bigOta = true;
				}
			} else s.hwId = c.hver;
			if (c.ver > 0x45) s.bigOta = true;
			else if ([9, 11, 12, 13, 62].includes(s.hwId)) s.bigOta = true;
			s.cfg = c;
			this.log('Hardware: ' + this.hwName(s.hwId) + (s.devinfo.hr ? ' ' + s.devinfo.hr : '') + ', firmware version ' + (c.ver >> 4) + '.' + (c.ver & 0x0f), 'ok');
			this.log('Config: 55' + bytesToHex(raw.subarray(2)));
			this.emit('config', c);
			this.changed();
		} else if ((id === 0x57 || id === 0x58) && len >= 5) {
			this.log('ZB device config: ' + hex(id, 2) + bytesToHex(raw.subarray(1)));
		} else if (id === 0 && len >= 11) {
			const c = s.cfg || (s.cfg0 = s.cfg0 || {});
			c.hw_version = value.getUint16(2, true);
			c.sw_version = value.getUint16(4, true);
			c.dev_spec_data = value.getUint16(6, true);
			c.services = value.getUint32(8, true);
			if (c.hw_version < HW_NAMES.length) s.hwId = c.hw_version;
			let msg = 'Device info — hw: 0x' + hex(c.hw_version, 4) + ', sw: 0x' + hex(c.sw_version, 4) + ', services: 0x' + hex(c.services, 8);
			const s1 = c.dev_spec_data & 0xff, s2 = (c.dev_spec_data >> 8) & 0xff;
			if (s1 < SENSOR_NAMES.length && s2 < SENSOR_NAMES.length) {
				s.sensor = SENSOR_NAMES[s1] + (s2 ? ' + ' + SENSOR_NAMES[s2] : '');
				msg += ' (sensor: ' + s.sensor + ')';
			}
			this.log(msg);
			if (s.flags.bthome) s.zb = (c.services & 0x01000000) !== 0;
			if (s.zb) {
				s.fwMaxSize = MAX_EXT_OTA_SIZE;
				s.zbVer = c.sw_version & 0xff;
				this.log('ZB device: ' + this.hwName(s.hwId) + ', firmware version ' + (s.zbVer >> 4) + '.' + (s.zbVer & 0x0f), 'ok');
			}
			this.changed();
		} else if (id === 0x33 && len >= 8) {
			const m = { vbat: value.getUint16(1, true) };
			if (len !== 17) {
				m.temp = value.getInt16(3, true) / 100;
				m.humi = value.getUint16(5, true) / 100;
				if (s.hwId === 53 && len > 9) m.co2 = value.getUint16(9, true);
				else if (s.hwId === 62 && len > 14) m.co2 = value.getUint16(10, true);
			}
			s.measure = m;
			this.emit('measure', m);
		} else if (id === 0x73 && len >= 9) {
			const e = value.getUint8(1), faddr = value.getUint32(2, true), fszk = value.getUint32(6, true);
			console.log('OTA region: 0x' + hex(faddr, 6) + ', size: ' + fszk + ' kbytes, state ' + e);
			if (!s.bigOta) { this._failExt('Extended OTA is not supported by this firmware!'); return; }
			if (e === 4) this.emit('erase', { addr: faddr });
			else if (e === 3) {
				this.log('Flash OTA region cleared: 0x' + hex(faddr, 6) + ', ' + fszk + ' KB. Starting OTA…');
				s.fwMaxSize = (fszk << 10) + 4096;
				if (this._ext) { const x = this._ext; this._ext = null; clearTimeout(x.timer); x.resolve(); }
			} else if (e === 2) this.log('Waiting for extended OTA to start…');
			else if (e > 0x80) this._failExt('Extended OTA error!');
		} else if (id === 0x23 && len >= 4) {
			const dt = new Date(value.getUint32(1, true) * 1000);
			this.log('Device time: ' + dt.toISOString().slice(0, 19).replace('T', ' '));
		} else if (id === 0x01 && len >= 1) {
			this.log('Device name: [' + new TextDecoder('utf-8').decode(raw.subarray(1)) + ']');
		} else {
			this.log('Notify 0x' + hex(id, 2) + ': ' + bytesToHex(raw.subarray(1)), 'dim');
		}
	}

	_failExt(msg) {
		if (this._ext) { const x = this._ext; this._ext = null; clearTimeout(x.timer); x.reject(new Error(msg)); }
	}

	/** Send a raw hex command to the custom firmware settings characteristic. */
	async sendCommand(hexStr) {
		hexStr = (hexStr || '').replace(/\s+/g, '');
		if (!/^([0-9a-fA-F]{2})+$/.test(hexStr)) throw new Error('Command must be hex bytes, e.g. 55 or 33FF.');
		if (!this.setChar) throw new Error('This device has no settings characteristic.');
		await this._send(hexStr, this.setChar);
		this.log('Command ' + hexStr.toUpperCase() + ' sent');
	}

	/** Write a config object (same shape as s.cfg) to the device. */
	async sendConfig(c) {
		const b = [0x55, c.flg, c.flg2, c.temp_offset & 0xff, c.humi_offset & 0xff, c.advertising_interval, c.measure_interval,
			c.rf_tx_power, c.connect_latency, c.lcd_tint];
		if (c.ver >= 0x20) b.push(c.hver, c.av_meas_mem);
		const h = b.map(x => hex(x & 0xff, 2)).join('');
		await this.sendCommand(h);
	}

	async setTime() {
		let t = Math.floor(Date.now() / 1000) - new Date().getTimezoneOffset() * 60;
		await this.setChar.writeValue(new Uint8Array([0x23, t & 0xff, (t >> 8) & 0xff, (t >> 16) & 0xff, (t >> 24) & 0xff]));
		this.log('Device clock set to local time', 'ok');
	}

	/* ---------- OTA ---------- */
	/**
	 * Flash a prepared firmware image: { bytes: Uint8Array (padded to 16), blocks, name, zigbee }.
	 * Resolves when the image has been fully sent; rejects on any error.
	 */
	async flash(fw) {
		const s = this.s;
		if (!this.otaChar) throw new Error('Device is not ready for OTA.');
		if (s.flashing) throw new Error('A flash is already in progress.');
		if (!fw || fw.blocks <= 0) throw new Error('No firmware selected.');
		if (s.miConnected && !s.loggedIn) throw new Error('Please do the activation (or login) first!');
		const size = fw.blocks * 16;
		let szk = (size + 1023) >> 10;
		const ver = s.cfg ? s.cfg.ver : (s.zbVer || 0);
		let needErase = false;
		if (fw.zigbee || size > s.fwMaxSize) {
			if (s.bigOta && this.setChar) {
				needErase = true;
				if (ver <= 0x53 && szk <= 128) szk = 129;
			} else {
				throw new Error('OTA size ' + szk + ' KB (over ' + (s.fwMaxSize >> 10) + ' KB) is not supported by the firmware on this device. Flash custom firmware version 4.6 or newer first.');
			}
		} else if ([12, 13, 49].includes(s.hwId) && s.flags.custom && size > 0x1C000) needErase = true;

		if (needErase) {
			const ok = await this.confirm({
				title: 'Erase stored data?',
				text: 'This firmware needs the extended OTA area. All Mi Home data and the measurement memory on the device will be erased.',
				ok: 'Erase and flash', cancel: 'Cancel', danger: true,
			});
			if (!ok) throw Object.assign(new Error('Cancelled'), { cancelled: true });
		}

		s.flashing = true; this._abort = false;
		this.changed();
		try {
			if (needErase) {
				this.log('Clearing extended OTA region (' + szk + ' KB)…');
				this.emit('phase', 'erase');
				const ready = new Promise((resolve, reject) => {
					this._ext = { resolve, reject, timer: setTimeout(() => this._failExt('Timed out waiting for the device to clear its OTA region.'), 120000) };
				});
				await this.setChar.writeValue(new Uint8Array([0x73, 0, 0, 4, 0, szk & 0xff, (szk >> 8) & 0xff, (szk >> 16) & 0xff, (szk >> 24) & 0xff]));
				await ready;
				await sleep(1000);
				if (size > s.fwMaxSize) throw new Error('Extended OTA is not supported for this size. Update to custom firmware 4.6 or newer first.');
			}
			await this._otaRun(fw);
		} finally {
			s.flashing = false;
			this.changed();
		}
	}

	abortFlash() { this._abort = true; }

	async _otaRun(fw) {
		const s = this.s, chr = this.otaChar, n = fw.blocks, data = fw.bytes;
		this.emit('phase', 'prepare');
		this.log('Starting OTA: ' + fw.name + ' (' + n + ' blocks)');
		if (s.flags.mi && this.speedChar) { try { await this._send('1e0000', this.speedChar); } catch (e) { console.log(e); } } // faster connection interval
		await sleep(500);
		await chr.writeValue(hexToBytes('00ff'));
		await chr.writeValue(hexToBytes('01ff'));
		await sleep(300);
		const start = performance.now();
		this.emit('phase', 'send');
		const pkt = new Uint8Array(20);
		for (let i = 0; i < n; i++) {
			if (this._abort) throw Object.assign(new Error('Flashing cancelled. The device keeps its previous firmware.'), { cancelled: true });
			pkt[0] = i & 0xff; pkt[1] = (i >> 8) & 0xff;
			pkt.set(data.subarray(i * 16, i * 16 + 16), 2);
			const crc = crc16(pkt.subarray(0, 18));
			pkt[18] = crc & 0xff; pkt[19] = (crc >> 8) & 0xff;
			await chr.writeValue(pkt);
			if ((i + 1) % 8 === 0) {
				const r = await chr.readValue();
				if (r.byteLength > 0) {
					const e = r.getUint8(0);
					if (e !== 0) throw new Error('OTA failed: ' + (e < OTA_ERRORS.length ? OTA_ERRORS[e] : 'unknown error ' + e));
				}
				this.emit('progress', { sent: i + 1, total: n, elapsed: (performance.now() - start) / 1000 });
			}
		}
		const last = n - 1, inv = ~last & 0xffff;
		await chr.writeValue(new Uint8Array([0x02, 0xff, last & 0xff, (last >> 8) & 0xff, inv & 0xff, (inv >> 8) & 0xff]));
		const secs = (performance.now() - start) / 1000;
		this.emit('progress', { sent: n, total: n, elapsed: secs });
		this.log('Update done after ' + secs.toFixed(1) + ' seconds', 'ok');
		this.emit('phase', 'done');
	}
}

window.TF = Object.assign(window.TF || {}, {
	MiFlasher, Emitter, blankState, HW_NAMES, MAX_BLE_OTA_SIZE, MAX_EXT_OTA_SIZE,
	util: { hexToBytes, bytesToHex, hex, sleep, crc16 },
});
})();
