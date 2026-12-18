/*
 * ThermoFlash — firmware catalog, download and validation.
 * Validation and signature logic ported from pvvx's TelinkMiFlasher.
 */
(function () {
'use strict';
const { bytesToHex, hex } = TF.util;
const RAW = 'https://raw.githubusercontent.com/pvvx/ATC_MiThermometer/master/';

const crc32 = (function () {
	const table = new Uint32Array(256);
	for (let i = 256; i--;) {
		let t = i;
		for (let k = 8; k--;) t = t & 1 ? 0xEDB88320 ^ (t >>> 1) : t >>> 1;
		table[i] = t;
	}
	return function (data) {
		let crc = -1;
		for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ table[(crc & 255) ^ data[i]];
		return crc >>> 0;
	};
})();

const catalog = { loaded: false, main: null, z: null, zb: null, error: null };

async function fetchJson(url) {
	const r = await fetch(url, { cache: 'no-cache' });
	if (!r.ok) throw new Error('HTTP ' + r.status);
	return r.json();
}

async function loadCatalog() {
	try {
		const main = await fetchJson(RAW + 'firmware.json');
		if (!main.version) throw new Error('Invalid firmware index');
		catalog.main = main;
		catalog.loaded = true;
		catalog.error = null;
		const jobs = [];
		if (main.zbjson && main.zbjson.slice(0, 6) === 'https:') jobs.push(fetchJson(main.zbjson).then(x => { if (x.version) catalog.z = x; }).catch(() => {}));
		if (main.zbdjson && main.zbdjson.slice(0, 6) === 'https:') jobs.push(fetchJson(main.zbdjson).then(x => { if (x.version) catalog.zb = x; }).catch(() => {}));
		await Promise.all(jobs);
	} catch (e) {
		catalog.error = e.message || String(e);
		console.log('Catalog load failed', e);
	}
	return catalog;
}

function entry(list, hwId) {
	if (!list) return null;
	const fn = list[hwId];
	if (fn == null || fn === '' || fn === '?' || fn === '/') return null;
	let file = fn;
	try { if (fn.slice(0, 6) === 'https:') file = new URL(fn).pathname.split('/').pop(); } catch (e) { /* keep */ }
	file = file.substring(file.lastIndexOf('/') + 1);
	return { url: fn.slice(0, 6) === 'https:' ? fn : RAW + fn, file };
}

function verStr(v) { return typeof v === 'number' ? (v >> 4) + '.' + (v & 0x0f) : String(v); }

/** Firmware choices for the connected device, from the device state. */
function optionsFor(s) {
	const out = [];
	const m = catalog.main;
	if (s.hwId == null || !catalog.loaded || !m) return out;
	const add = (id, list, o) => { const e = entry(list, s.hwId); if (e) out.push(Object.assign({ id }, e, o)); };
	add('custom', m.custom, {
		title: 'Custom firmware', tag: 'Recommended', version: 'v' + verStr(m.version),
		desc: 'pvvx BLE firmware — BTHome, custom advertising, on-device history and full configuration.',
		info: 'https://github.com/pvvx/ATC_MiThermometer',
	});
	if (m.betafw && m.betaver != null) add('beta', m.betafw, {
		title: 'Beta firmware', tag: 'Beta', version: 'v' + verStr(m.betaver),
		desc: 'Latest pre-release build of the custom firmware.', info: 'https://github.com/pvvx/ATC_MiThermometer',
	});
	if (!s.fsign) {
		if (catalog.z) add('zigbee', catalog.z.bin, {
			title: 'Zigbee firmware', tag: 'Zigbee', version: 'v' + catalog.z.version,
			desc: 'Converts the thermometer to Zigbee. Later updates go through your Zigbee coordinator.',
			info: 'https://github.com/pvvx/ZigbeeTLc',
			warn: 'Zigbee firmware converts the thermometer to the Zigbee protocol. All Mi Home data and the measurement memory will be erased.',
		});
		if (catalog.zb) add('zb', catalog.zb.bin, {
			title: 'Zigbee + BLE OTA', tag: 'Trial', version: 'v' + catalog.zb.version,
			desc: 'Trial Zigbee firmware that keeps BLE OTA, for coordinators that cannot do Zigbee OTA.',
			info: 'https://github.com/pvvx/ZigbeeTLc/blob/master/ZBdevices.md',
			warn: 'This is a trial firmware. It converts the thermometer to Zigbee while keeping BLE OTA only. All Mi Home data and the measurement memory will be erased.',
		});
		if (!s.zb) add('original', m.original, {
			title: 'Original firmware', tag: 'Stock', version: '',
			desc: 'Go back to the manufacturer firmware.',
		});
	} else {
		add('signed', m.signed, {
			title: 'Original firmware (signed)', tag: 'Stock', version: '', signed: true,
			desc: 'Latest signed manufacturer firmware.', info: 'https://github.com/pvvx/ATC_MiThermometer/issues/602#issue-2786915630',
		});
	}
	return out;
}

async function fetchBin(url) {
	const ctl = new AbortController();
	const t = setTimeout(() => ctl.abort(), 20000);
	try {
		const r = await fetch(url, { signal: ctl.signal });
		if (!r.ok) throw new Error('Download failed (HTTP ' + r.status + ')');
		return await r.arrayBuffer();
	} catch (e) {
		throw new Error(e.name === 'AbortError' ? 'Download timed out' : (e.message || 'Download failed'));
	} finally { clearTimeout(t); }
}

/**
 * Validate a Telink OTA image. ctx: { bigOta, fwMaxSize }.
 * Returns { payload: Uint8Array, signed: bool, zigbee: null | {...} } or throws.
 */
function validate(buf, ctx) {
	let data = buf;
	let fsize = data.byteLength;
	if (fsize < 1024) throw new Error('Wrong binary Telink OTA firmware size!');
	let head = new DataView(data, 0, 0x40);
	let zigbee = null;
	if (head.getUint32(0, true) === 0x0beef11e) { // Zigbee OTA container
		if (head.getUint16(4, true) !== 0x100 || head.getUint16(6, true) !== 56) throw new Error('Unknown Zigbee OTA header!');
		const size = head.getUint32(0x3A, true);
		if (size < 2048 || size + 0x3e > fsize) throw new Error('Wrong binary Zigbee OTA firmware size!');
		zigbee = {
			size, manCode: head.getUint16(0x0a, true), imageType: head.getUint16(0x0c, true),
			fwVersion: head.getUint32(0x0e, true), otaVersion: head.getUint8(0x12),
		};
		fsize = size;
		if (!ctx.bigOta) {
			if (zigbee.imageType >= 0x0203 && zigbee.imageType <= 0x0205)
				throw new Error('The current firmware version does not support OTA for image type ' + hex(zigbee.imageType, 4) + '.');
			if (fsize > ctx.fwMaxSize)
				throw new Error('The firmware on the device does not support extended OTA. Flash the custom BLE firmware (4.6 or newer) first.');
		} else if (fsize > TF.MAX_EXT_OTA_SIZE) throw new Error('Firmware is larger than 208 KB!');
		data = data.slice(0x3e, 0x3e + size);
		head = new DataView(data, 0, 0x20);
	} else if (ctx.bigOta) {
		if (fsize > TF.MAX_EXT_OTA_SIZE) throw new Error('Firmware is larger than 208 KB!');
	} else if (fsize > ctx.fwMaxSize) throw new Error('Firmware is larger than ' + (ctx.fwMaxSize >> 10) + ' KB — too big for this device.');

	if (head.getUint32(0x08, true) !== 0x544c4e4b) throw new Error('Not a Telink OTA firmware (bad header).');
	const hsize = head.getUint32(0x18, true);
	if (hsize > fsize || (hsize & 0x0f) !== 4) throw new Error('Invalid size pointer in Telink OTA firmware!');
	const calc = crc32(new Uint8Array(data, 0, hsize - 4));
	const stored = new DataView(data, hsize - 4, 4).getUint32(0, true);
	if (calc !== stored) throw new Error('CRC mismatch — the firmware file is corrupted.');
	let signed = false;
	if (hsize < fsize && fsize - hsize > 1024)
		signed = bytesToHex(new Uint8Array(data, hsize, 12)) === '000000004d49ef54464f5441';
	return { payload: new Uint8Array(data), signed, zigbee };
}

/** Append a Mi signature blob (for stock firmware that only accepts signed OTA). */
function appendSignature(fw, signBuf) {
	const cdata = new Uint8Array(signBuf.slice(0));
	let cl = cdata[0] | (cdata[1] << 8);
	if (cl < 64 || cl > cdata.byteLength) throw new Error('Invalid signature file!');
	let crc = crc32(cdata.subarray(0, cl));
	const fwsize = fw.length;
	cdata[0x14] = fwsize & 0xff; cdata[0x15] = (fwsize >> 8) & 0xff; cdata[0x16] = (fwsize >> 16) & 0xff; cdata[0x17] = (fwsize >> 24) & 0xff;
	const parts = [fw, new Uint8Array(4), cdata.slice(4, cl)];
	if (cl < cdata.byteLength) {
		let x = cdata[cl] | (cdata[cl + 1] << 8);
		cl += 2;
		const xdata = new Uint8Array((crc ^ x) & 0xffff).fill(0xff);
		crc &= 0xffff0000; crc |= x;
		while (cl < cdata.byteLength) {
			x = cdata[cl] | (cdata[cl + 1] << 8);
			cl += 2;
			const lx = (crc ^ x) & 0xffff;
			crc &= 0xffff0000; crc |= x;
			x = cdata[cl] | (cdata[cl + 1] << 8) | (cdata[cl + 2] << 16) | (cdata[cl + 3] << 24);
			cl += 4;
			crc ^= x;
			xdata[lx] = crc & 0xff; xdata[lx + 1] = (crc >> 8) & 0xff; xdata[lx + 2] = (crc >> 16) & 0xff; xdata[lx + 3] = (crc >> 24) & 0xff;
			crc = x;
		}
		parts.push(xdata);
	}
	const total = parts.reduce((n, p) => n + p.length, 0);
	const out = new Uint8Array(total);
	let o = 0;
	for (const p of parts) { out.set(p, o); o += p.length; }
	return out;
}

/**
 * Turn a raw file into a flashable image for the device described by state `s`.
 * opts.signedSource: the file is already a signed original (do not append a signature).
 */
async function prepare(buf, name, s, opts) {
	opts = opts || {};
	const v = validate(buf, { bigOta: s.bigOta, fwMaxSize: s.fwMaxSize });
	let bytes = v.payload;
	const rawSize = bytes.length;
	let signatureAdded = false;
	if (s.fsign && !opts.signedSource && !v.signed) {
		const sign = await fetchBin(RAW + 'signfiles/' + s.fsign);
		bytes = appendSignature(bytes, sign);
		signatureAdded = true;
	}
	if (bytes.length % 16) {
		const padded = new Uint8Array(bytes.length + 16 - (bytes.length % 16)).fill(0xff);
		padded.set(bytes);
		bytes = padded;
	}
	return { name, bytes, blocks: bytes.length / 16, size: rawSize, zigbee: !!v.zigbee, zigbeeInfo: v.zigbee, signed: v.signed, signatureAdded };
}

TF.firmware = { catalog, loadCatalog, optionsFor, fetchBin, validate, prepare, crc32 };
})();
