/*
 * ThermoFlash — simulated device for trying the interface without hardware (open the page with ?demo).
 * Nothing here talks to Bluetooth.
 */
(function () {
'use strict';
const { sleep, bytesToHex } = TF.util;
const P = TF.MiFlasher.prototype;

class DemoFlasher extends TF.Emitter {
	constructor() {
		super();
		this.s = TF.blankState();
		this.confirm = async () => true;
		this.device = null;
		this._flashed = false;
		this._timer = null;
	}
	static get supported() { return true; }
	log(m, l) { P.log.call(this, m, l); }
	changed() { P.changed.call(this); }
	hwName(id) { return P.hwName.call(this, id); }
	_authSet(m, l, b) { P._authSet.call(this, m, l, b); }

	async connect() {
		this.disconnect(true);
		this.log('Searching for devices…');
		this.emit('scanning', true);
		await sleep(1500);
		this.emit('scanning', false);
		this.device = { name: this._flashed ? 'BTH_A1B2C3' : 'MJWSD05MMC' };
		await this._open();
	}
	async reconnect() {
		if (!this.device) throw new Error('No device selected yet.');
		this.disconnect(true);
		await this._open();
	}
	async _open() {
		const s = this.s = TF.blankState();
		s.connecting = true; s.name = this.device.name;
		this.changed();
		this.log('Connecting to ' + s.name + '…');
		await sleep(1300);
		s.flags.ota = true; s.flags.devInfo = true;
		if (this._flashed) {
			s.kind = 'custom'; s.flags.custom = true; s.flags.devId = true;
			s.devinfo = { fr: 'github.com/pvvx', hr: 'V2.3', sr: 'V5.9' };
			s.hwId = 12; s.bigOta = true; s.sensor = 'SHT4x';
			this._setChar = true;
			this.log('Detected custom (pvvx) firmware');
		} else {
			s.kind = 'mi'; s.flags.mi = true; s.miConnected = true; s.canActivate = true;
			s.devinfo = { fr: '0005', hr: 'V2.3', sr: '2.0.0' };
			s.hwId = 12; s.fwMaxSize = TF.MAX_EXT_OTA_SIZE;
			this.log('Detected Mi device (stock firmware)');
			this.log('Connected — hardware: MJWSD05MMC (en)', 'ok');
		}
		s.connecting = false; s.connected = true;
		this.changed();
		this.emit('connected', s);
		if (this._flashed) {
			await sleep(500);
			s.cfg = { ver: 0x59, flg: 0x07, flg2: 0x31, temp_offset: 0, humi_offset: 6, advertising_interval: 80, measure_interval: 4,
				rf_tx_power: 191, connect_latency: 49, lcd_tint: 49, hver: 12, av_meas_mem: 60, ext_hw_id: 0 };
			this.log('Hardware: MJWSD05MMC (en) V2.3, firmware version 5.9', 'ok');
			this.emit('config', s.cfg);
			this.changed();
		}
		clearInterval(this._timer);
		let t = 26.8, h = 36;
		const tick = () => {
			t += (Math.random() - .5) * .12; h += (Math.random() - .5) * .5;
			this.s.measure = { temp: t, humi: h, vbat: 2987 };
			this.emit('measure', this.s.measure);
		};
		tick();
		this._timer = setInterval(tick, 2500);
	}
	get setChar() { return this.s.connected && this.s.kind === 'custom' ? {} : null; }
	disconnect(silent) {
		clearInterval(this._timer);
		this._abort = true;
		const was = this.s.connected;
		this.s = TF.blankState();
		if (was && !silent) this.log('Disconnected.');
		this.changed();
	}
	async activate() {
		this._authSet('Activating — please wait…', 'info', true);
		await sleep(2200);
		const rnd = n => bytesToHex(crypto.getRandomValues(new Uint8Array(n)));
		this.s.keys = { id: 'blt.3.129v' + rnd(3) + 'g00', token: rnd(12), bindKey: rnd(16) };
		this.emit('keys', this.s.keys);
		this._authSet('Registration successful', 'ok', true);
		await sleep(900);
		this.s.loggedIn = true;
		this._authSet('Login successful', 'ok', false);
		this.emit('login');
	}
	async login(id, token, bindKey) {
		token = (token || '').trim(); bindKey = (bindKey || '').trim();
		if (!/^[0-9a-fA-F]{24}$/.test(token)) throw new Error('Mi token must be 24 hex characters (12 bytes).');
		if (!/^[0-9a-fA-F]{32}$/.test(bindKey)) throw new Error('Mi bind key must be 32 hex characters (16 bytes).');
		this.s.keys = { id, token, bindKey };
		this._authSet('Logging in — please wait…', 'info', true);
		await sleep(1200);
		this.s.loggedIn = true;
		this._authSet('Login successful', 'ok', false);
		this.emit('login');
	}
	skipActivation() { this.s.loggedIn = true; this._authSet('Activation skipped', 'warn', false); }
	async flash(fw) {
		const s = this.s;
		if (s.miConnected && !s.loggedIn) throw new Error('Please do the activation (or login) first!');
		s.flashing = true; this._abort = false; this.changed();
		try {
			this.emit('phase', 'prepare');
			this.log('Starting OTA: ' + fw.name + ' (' + fw.blocks + ' blocks)');
			await sleep(900);
			this.emit('phase', 'send');
			const start = performance.now(), n = fw.blocks, step = Math.max(8, Math.round(n / 160 / 8) * 8);
			for (let i = 0; i < n; i += step) {
				if (this._abort) throw Object.assign(new Error('Flashing cancelled. The device keeps its previous firmware.'), { cancelled: true });
				await sleep(55);
				this.emit('progress', { sent: Math.min(n, i + step), total: n, elapsed: (performance.now() - start) / 1000 });
			}
			this.emit('progress', { sent: n, total: n, elapsed: (performance.now() - start) / 1000 });
			this.log('Update done after ' + ((performance.now() - start) / 1000).toFixed(1) + ' seconds', 'ok');
			this.emit('phase', 'done');
			this._flashed = !/Original/i.test(fw.name);
		} finally { s.flashing = false; this.changed(); }
		setTimeout(() => { clearInterval(this._timer); this.s = TF.blankState(); this.changed(); this.emit('disconnected', { flashing: false }); }, 1200);
	}
	abortFlash() { this._abort = true; }
	async sendCommand(h) {
		h = (h || '').replace(/\s+/g, '');
		if (!/^([0-9a-fA-F]{2})+$/.test(h)) throw new Error('Command must be hex bytes, e.g. 55 or 33FF.');
		this.log('Command ' + h.toUpperCase() + ' sent');
		if (h === '55' || h === '56') { await sleep(300); this.emit('config', this.s.cfg); }
	}
	async sendConfig(c) { await sleep(400); this.s.cfg = Object.assign({}, c); this.log('Config written'); this.emit('config', this.s.cfg); this.changed(); }
	async setTime() { await sleep(200); this.log('Device clock set to local time', 'ok'); }
}
TF.DemoFlasher = DemoFlasher;
})();
