// Offline checks for the protocol helpers and the firmware validator: `npm test`
const fs = require('fs'), path = require('path'), assert = require('assert');
global.window = global; global.navigator = {};
for (const f of ['protocol.js', 'firmware.js']) eval(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'));
const { crc16, hexToBytes, bytesToHex } = TF.util, FW = TF.firmware;
const enc = s => new TextEncoder().encode(s);

assert.strictEqual(crc16(enc('123456789')), 0x4B37, 'CRC-16/MODBUS check value');
assert.strictEqual(FW.crc32(enc('123456789')), (~0xCBF43926) >>> 0, 'Telink CRC-32 (standard CRC-32 without the final inversion)');
assert.strictEqual(bytesToHex(hexToBytes('00ff10a5')), '00ff10a5');

// synthetic Telink OTA image: magic "KNLT" at 8, size at 0x18, CRC-32 in the last 4 bytes
function image(size) {
	const b = new Uint8Array(size), v = new DataView(b.buffer);
	for (let i = 0; i < size; i++) b[i] = (i * 31) & 0xff;
	v.setUint32(8, 0x544c4e4b, true); v.setUint32(0x18, size, true);
	v.setUint32(size - 4, FW.crc32(b.subarray(0, size - 4)), true);
	return b;
}
const ctx = { bigOta: false, fwMaxSize: TF.MAX_BLE_OTA_SIZE };
const good = image(4100);
assert.strictEqual(FW.validate(good.buffer, ctx).payload.length, 4100);
const bad = good.slice(); bad[100] ^= 1;
assert.throws(() => FW.validate(bad.buffer, ctx), /CRC/);
assert.throws(() => FW.validate(new Uint8Array(512).buffer, ctx), /size/);
assert.throws(() => FW.validate(image(0x20000 + 4100).buffer, ctx), /too big/);
assert.ok(FW.validate(image(0x20000 + 4100).buffer, { bigOta: true, fwMaxSize: TF.MAX_BLE_OTA_SIZE }));

(async () => {
	const fw = await FW.prepare(good.buffer, 'test.bin', { bigOta: false, fwMaxSize: TF.MAX_BLE_OTA_SIZE, fsign: '' });
	assert.strictEqual(fw.bytes.length % 16, 0);
	assert.strictEqual(fw.blocks, Math.ceil(4100 / 16));
	assert.strictEqual(fw.bytes[fw.bytes.length - 1], 0xff, 'padded with 0xFF');

	// optional: validate every published firmware if a checkout of pvvx/ATC_MiThermometer is given
	const repo = process.argv[2];
	if (repo) {
		let n = 0;
		for (const dir of ['bin', 'bin/Original']) for (const f of fs.readdirSync(path.join(repo, dir))) {
			if (!/\.bin$/.test(f)) continue;
			const b = fs.readFileSync(path.join(repo, dir, f));
			FW.validate(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), { bigOta: true, fwMaxSize: TF.MAX_EXT_OTA_SIZE });
			n++;
		}
		console.log('validated ' + n + ' published firmware files');
	}
	console.log('selftest ok');
})().catch(e => { console.error(e); process.exit(1); });
