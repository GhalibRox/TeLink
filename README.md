<p align="center">
  <img src="assets/banner.png" alt="ThermoFlash — custom firmware for Xiaomi BLE thermometers" width="100%">
</p>

<p align="center">
  <a href="https://github.com/GhalibRox/TeLink/releases/latest"><img alt="Download" src="https://img.shields.io/badge/download-v1.0.1-3d7bfd"></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20Chrome%20%7C%20Edge-1c1d22">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-1c1d22">
</p>

**ThermoFlash** is a modern, friendly flasher for Xiaomi and other Telink-based Bluetooth thermometers. It installs [pvvx's custom firmware](https://github.com/pvvx/ATC_MiThermometer) over the air: no wires, no soldering, about a minute per device. It can also take you back to the original firmware.

It does the same job as pvvx's [TelinkMiFlasher](https://pvvx.github.io/ATC_MiThermometer/TelinkMiFlasher.html), with a guided four-step flow, a live picture of your device, and a settings panel that uses plain words instead of raw bytes.

<p align="center">
  <img src="assets/screenshot-firmware.png" width="49%" alt="Choosing firmware">
  <img src="assets/screenshot-flashing.png" width="49%" alt="Flashing in progress">
</p>

## What it does

- **Connect** over Web Bluetooth and detect the model, hardware revision, firmware version, battery and OTA size limit.
- **Unlock stock firmware.** It runs Xiaomi's activation (ECDH + AES-CCM, done locally) and shows the new **device ID, token and bind key**. Or you log in with keys you already have.
- **Pick the right firmware.** It reads pvvx's `firmware.json` and offers only builds made for your hardware: custom BLE (BTHome / ATC / pvvx / Mi formats), Zigbee where available, or the original firmware. You can also drop in your own `.bin` or `.zigbee` file.
- **Check before writing.** It verifies the Telink header, CRC32 and size limits. It unwraps Zigbee OTA containers and appends Xiaomi's signature where the stock bootloader needs one.
- **Flash with feedback.** You get a progress ring around the device, speed and time left, and the extended-OTA erase for large images. Sleep is blocked while flashing.
- **Configure custom firmware.** Settings include display options (°C/°F, comfort smiley, 12 h clock, weekday, DD/MM), advertising format and interval, encryption, TX power, BLE 5 long range, measurement interval, history averaging and setting the clock.
- **Activity log.** It shows every GATT exchange, and you can send raw hex commands to the device.

<p align="center">
  <img src="assets/screenshot-settings.png" width="80%" alt="Device settings with a live preview of the display">
  <br><sub>Device settings: the preview mirrors the real display. Here "Main screen shows: Time" puts the clock on the big digits.</sub>
</p>

## Supported devices

The app identifies devices by the hardware ID that pvvx's firmware reports, and offers whatever pvvx publishes for that hardware. That includes:

| Xiaomi / Mijia | Qingping | Others |
| --- | --- | --- |
| LYWSD03MMC (all revisions) | CGG1-M (2020–2022) | MHO-C401 / C401 (2022), MHO-C122 |
| **MJWSD05MMC** (CN & EN) | CGDK2 | Tuya TS0201 / TH03 / ZTH0x / ZG-xxx variants |
| MJWSD06MMC, MJWSD07MMC | | BTH01, TH05, THB1/2/3 and more |
| LYWSD02MMC | | |

> Devices that ship with **Zigbee** firmware (most Tuya models) don't use Bluetooth until they are converted. First move them to pvvx's BLE firmware via Zigbee OTA from Zigbee2MQTT / ZHA, or with a programmer. See [ZigbeeTLc](https://github.com/pvvx/ZigbeeTLc). After that, ThermoFlash can reach them.
>
> For the full list, firmware formats and what each build does, see the [pvvx ATC_MiThermometer README](https://github.com/pvvx/ATC_MiThermometer#readme).

### MJWSD05MMC (clock thermometer) tip

If the device won't connect or activation fails, reset its pairing first:

1. Hold **both buttons** until the screen blinks.
2. Briefly press the **top** button, then the **bottom** button.
3. The Bluetooth icon starts flashing, which means it's ready. Connect within a minute or so.

(Source: [pvvx/ATC_MiThermometer#307](https://github.com/pvvx/ATC_MiThermometer/issues/307).)

## Getting started

### Option A: Windows app

1. Download `ThermoFlash-x.y.z-portable.exe` from [Releases](https://github.com/GhalibRox/TeLink/releases/latest).
2. Run it. No install is needed. The exe is not code-signed, so SmartScreen may warn you: choose **More info → Run anyway**.
3. Press **Connect device** and pick your thermometer from the in-app list.

### Option B: in the browser

Web Bluetooth works in **Chrome, Edge and Opera** on Windows, macOS, Linux, Android and ChromeOS. It does not work in Firefox, or in any browser on iOS. The page needs to be served from `https://` or `localhost`:

```bash
git clone https://github.com/GhalibRox/TeLink.git
cd TeLink
python -m http.server 8765 --bind 127.0.0.1
# open http://localhost:8765
```

### Try it without a device

Open the app with `?demo` (`http://localhost:8765/?demo`), or run `npm start -- --demo`, to walk through the full flow against a simulated MJWSD05MMC.

## Flashing, step by step

1. **Connect**: bring the device close, make sure the battery is fresh and close Mi Home.
2. **Authorize**: stock devices need to be unlocked. **Activate** creates new keys. Save them, because Home Assistant and similar tools need the bind key for encrypted beacons. If you later go back to stock firmware, you'll have to add the device to Mi Home again.
3. **Choose firmware**: the recommended build is pre-filtered for your hardware.
4. **Flash**: keep the device within a metre until it says done. It reboots by itself, and after that it advertises as `ATC_xxxxxx` / `BTH_xxxxxx`.

Flashing firmware always carries some risk. With normal OTA, the new image goes into a spare flash area and only takes over once its CRC checks out. So if a flash is interrupted, the old firmware usually keeps running: reconnect and try again.

## Building from source

Requires Node.js 18+.

```bash
npm install
npm start            # run the desktop app
npm start -- --demo  # desktop app with the simulator
npm test             # protocol + firmware self-tests
npm run dist         # build dist/ThermoFlash-<version>-portable.exe
```

`npm test path/to/ATC_MiThermometer` also validates every firmware image published in a local clone of pvvx's repo.

### Project layout

```
index.html          UI markup
css/app.css         styles (dark + light themes)
js/protocol.js      Bluetooth: connection, Mi activation/login, Telink OTA, pvvx commands
js/firmware.js      firmware catalogue, download, validation, signing
js/app.js           UI logic, device illustration, settings editor
js/demo.js          simulated device for ?demo
desktop/            Electron shell (Bluetooth device picker, window)
vendor/sjcl.js      Stanford JS Crypto Library (ECDH, AES-CCM, HMAC)
test/selftest.js    self-tests
```

## Testing status

The protocol code follows pvvx's reference flasher and `utils/ble_ota.py`. The OTA framing (CRC16, block numbering, end packet), the activation and login constants, and the config byte layouts were checked against both. The firmware validator accepts all 67 images published in pvvx's repo. **On real hardware:** an MJWSD05MMC (CN, hardware V2.3) was flashed from pvvx v5.7 to v5.9 successfully with ThermoFlash. Other models have so far only been exercised with the built-in simulator. If you flash one, please open an issue with how it went (good or bad).

## Credits

ThermoFlash only provides the interface. The firmware and the protocol work it builds on were made by:

- **[pvvx](https://github.com/pvvx)**: [ATC_MiThermometer](https://github.com/pvvx/ATC_MiThermometer), the custom firmware, the firmware images this app downloads, and the original TelinkMiFlasher.
- **[Aaron Christophel (atc1441)](https://github.com/atc1441)**: [ATC_MiThermometer](https://github.com/atc1441/ATC_MiThermometer), the original custom firmware and OTA flasher that started it all.
- **[SJCL](https://github.com/bitwiseshiftleft/sjcl)**, the Stanford JavaScript Crypto Library (BSD).

Firmware files are downloaded at runtime from pvvx's GitHub repository and are not bundled with this app. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE). This project is not affiliated with Xiaomi, Qingping or Telink.
