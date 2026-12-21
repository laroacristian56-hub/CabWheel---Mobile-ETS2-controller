# CabWheel Controller — Master Architecture Specification (v3.0)

## 1. Project Overview
**CabWheel Controller v3.0** is a **100% offline**, low-latency steering wheel, analog pedal set (with optional analog clutch), multi-mode transmission, live telemetry dashboard, and 32-action truck button box for **Euro Truck Simulator 2 (ETS2)** on Windows. Its short app name is **CabWheel**.

It consists of three integrated components:
1. **Native Windows Desktop App** (`desktop/dist/ETS2WheelBridge.exe`, ~32 MB, zero terminal required).
2. **Modular Python PC Bridge** (`server/ets2_bridge/`, async WebSocket + ViGEmBus Xbox 360 + `pynput` + zero-dependency SCS telemetry reader).
3. **Standalone Offline Android APK** (`app/`, short name `CabWheel`, full name `CabWheel Controller`, v3.0.0, Capacitor 9.2 + Vite 8 + TypeScript).

### Core Goals
- **100% offline operation** — zero external URLs, zero cloud services, zero internet requirement.
- **Sub-15 ms local responsiveness** over Wi-Fi/LAN, USB Cable (ADB Reverse), or USB Tethering.
- **Zero-terminal Windows UX** — single windowed `.exe` with tray icon, one-click USB/Firewall/Telemetry helpers, and live input monitoring.
- **Silky analog fidelity** — `~125Hz` (`8ms`) monotonic axis interpolation eliminating Wi-Fi packet-burst stutter.
- **Fail-safe disconnects** — `1500ms` default watchdog paired with `100ms` client heartbeats immediately neutralizes all axes and releases all held keys on drop or freeze.
- **Multi-touch native Android feel** — sticky immersive fullscreen, flat matte borderless cockpit UI, synchronized real-time telemetry, and crisp haptics.

---

## 2. System Architecture

```text
+--------------------------------------+      WebSocket JSON (Offline)      +-----------------------------------------+
|  Android APK (CabWheel v3.0.0)       |  ===============================>  |  ETS2WheelBridge.exe / ets2_bridge      |
|  - Capacitor 9.2 + Vite 8 + TS       |      state (~60Hz), btn events,    |  - Desktop GUI (Tkinter + pystray)      |
|  - 0 external URLs, 0 backdrop-filter|      100ms ping heartbeats         |  - Async WS Server (TCP 8765)           |
|  - Single rAF loop (GPU transform)   |                                    |  - Offline LAN Discovery (UDP 8766)     |
|  - Native Immersive + KeepScreenOn   |  <===============================  |  - ~125Hz (8ms) Axis Interpolator       |
|  - Gyro / Wheel / Slider Steering    |      status, pong, watchdog_reset, |  - 1500ms Watchdog Failsafe             |
|  - Pedals + optional Clutch          |      15Hz diff-only telemetry      |  - vgamepad (ViGEmBus Xbox 360)         |
|  - H-Shifter / Sequential / Auto     |                                    |  - pynput (32 ETS2 hotkeys)             |
|  - Telemetry Cluster + Synced LEDs   |                                    |  - telemetry.py (Local\SCSTelemetry)    |
+--------------------------------------+                                    +--------------------+--------------------+
                                                                                                 |
                                                                                                 v
                                                                            +-----------------------------------------+
                                                                            |  Euro Truck Simulator 2 (Windows)       |
                                                                            |  - Left Stick X  -> Steering            |
                                                                            |  - Right Trigger -> Gas                 |
                                                                            |  - Left Trigger  -> Brake               |
                                                                            |  - Right Stick Y -> Clutch (optional)   |
                                                                            |  - Keyboard      -> 32 Hotkeys          |
                                                                            |  - scs-telemetry.dll -> Shared Memory   |
                                                                            +-----------------------------------------+
```

### Offline Transports
1. **Wi-Fi / LAN:** `ws://<PC_LAN_IP>:8765` (with optional UDP `8766` auto-discovery).
2. **USB Cable (ADB Reverse):** `ws://127.0.0.1:8765` via `adb reverse tcp:8765 tcp:8765` (lowest latency, no firewall/router needed).
3. **USB Tethering:** `ws://<USB_TETHER_IP>:8765` over Android `Remote NDIS` interface.

---

## 3. Component Specifications

### 3.1 Native Windows Desktop App (`desktop/`)
- **Artifact:** `desktop/dist/ETS2WheelBridge.exe` (~32 MB), packaged via PyInstaller (`--onefile --windowed --icon=desktop\assets\ets2_wheel.ico`).
- **Stack:** Python 3.14, Tkinter, `pystray`, `Pillow`.
- **Visual Design:** Cozy flat-matte dark UI matching the mobile app (`#16181f` bg, `#20242e` panel, `#2c3240` keys + mint/coral/butter/sky/lavender/peach accents) with dark Win10/11 title bar.
- **Features:**
  - One-click **Start / Stop Bridge** and **Auto-Start** toggle.
  - **Copy IP** buttons for Wi-Fi / LAN, USB Tether, and USB ADB (`127.0.0.1`).
  - **Setup USB (ADB)** button executing `adb reverse tcp:8765 tcp:8765`.
  - **Allow Firewall** button triggering a UAC prompt for inbound TCP `8765` and UDP `8766` across Domain/Private/Public profiles.
  - **Telemetry Plugin** installer dialog copying `scs-telemetry.dll` into `<ETS2>\bin\win_x64\plugins\`.
  - **Live Input Monitor:** real-time Steer, Brake, Gas, Clutch bars plus Speed, Gear, and Fuel readout.
  - **Collapsible Activity Log** and **minimize-to-system-tray** support.
  - **Persistent settings:** `%APPDATA%\ETS2WheelBridge\settings.json`.
- **Build Script:** `scripts\build-windows-app.ps1` (supports `-CreateShortcut`).

### 3.2 Modular Python PC Bridge (`server/ets2_bridge/`)
- **Dependencies:** `websockets>=14.0`, `vgamepad>=0.1.0`, `pynput>=1.7.7`.
- **Modules:**
  - `config.py` — `BridgeConfig` defaults (`host="0.0.0.0"`, `port=8765`, `discovery_port=8766`, `watchdog_ms=1500`, `steer_smoothing_rate=22.0`, `pedal_smoothing_rate=50.0`, `enable_telemetry=True`, `telemetry_hz=15.0`).
  - `gamepad.py` — ViGEmBus `VX360Gamepad` adapter + `DryRunGamepadAdapter`, quantized update deduplication, and 4 analog axes:
    - Left Stick X → Steering (`-1.0` to `+1.0`)
    - Right Trigger → Gas (`0.0` to `1.0`)
    - Left Trigger → Brake (`0.0` to `1.0`)
    - Right Stick Y → Optional Clutch (`0.0` to `1.0`, isolated from steering)
  - `keyboard.py` & `hotkeys.py` — `pynput` adapter supporting 32 actions including Numpad VK codes (`num0`–`num9`), deduplicating duplicate keydowns, and providing `release_gears()` and `release_all()`.
  - `network.py` — Physical/tether adapter discovery (filtering virtual adapters), UDP `8766` discovery responder, and `adb reverse` helper.
  - `protocol.py` — Strict JSON parser/validator (`ProtocolError` codes, finite numeric checks, boolean exclusion) and typed outbound builders.
  - `server.py` — Async WebSocket server, `~125Hz` (`8ms`) monotonic axis interpolator (`steer_smoothing_rate=22.0`, `pedal_smoothing_rate=50.0`, `0.0005` hold epsilon, `dt <= 0.05s`), `1500ms` watchdog failsafe, and CLI parser (`--no-telemetry`, `--dry-run`, `--allow-dry-run`, `--usb`, etc.).
  - `telemetry.py` — Zero-dependency stdlib `OpenFileMappingW` + `mmap` reader for `Local\SCSTelemetry` (`RenCloud/scs-sdk-plugin` v1.12, verified `scs-telemetry-common.hpp` offsets including `config_f` at `704`, `truck_f` at `948`, `truck_b` at `1566`, `shifterType` at `3196`, `trailer[0].attached` at `6080`). Broadcasts diff-only snapshots at `15Hz` with graceful fallback when the DLL is absent.

### 3.3 Offline Android APK (`app/`)
- **Identity:** App ID `com.ets2controller.app`, short App Name `CabWheel`, full App Name `CabWheel Controller`, Version `3.0.0`.
- **Stack:** Capacitor `9.2`, Vite `8`, TypeScript, Vitest.
- **Offline & Rendering Guarantees:**
  - `0` external URLs, `0` `backdrop-filter` rules.
  - Single `requestAnimationFrame` loop issuing GPU-only `transform` updates; automatically pauses `rAF` when backgrounded.
  - `contain: layout style paint` on high-frequency regions.
  - O(1) 2-bucket rolling TX rate counter + snapshot deduplication.
  - Global `error` / `unhandledrejection` diagnostic banner.
- **Capacitor Config (`app/capacitor.config.json`):**
  ```json
  {
    "appId": "com.ets2controller.app",
    "appName": "CabWheel Controller",
    "webDir": "dist",
    "backgroundColor": "#090c10",
    "server": {
      "androidScheme": "http",
      "cleartext": true
    }
  }
  ```
  `androidScheme: "http"` is mandatory on Capacitor 9 so WebView permits local `ws://` connections without HTTPS mixed-content blocking.
- **Native Android Layer (`MainActivity.java`, `styles.xml`, `values-v28/styles.xml`, `AndroidManifest.xml`):**
  - Sticky immersive fullscreen (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`).
  - Edge-to-edge display cutout handling (`shortEdges`).
  - `android:screenOrientation="sensorLandscape"`.
  - Native `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON`.
  - `OVER_SCROLL_NEVER`, `settings.setTextZoom(100)`, disabled zoom and long-press.
  - Explicit `android:hardwareAccelerated="true"` and `android:usesCleartextTraffic="true"`.
  - Double-back exit guard (`1500ms` window).
  - Capacitor plugins: `@capacitor/haptics`, `@capawesome/capacitor-keep-awake`, `@capawesome/capacitor-screen-orientation`.
- **App Icon Pipeline:** Figma-style geometric flat SVG (`app/assets/icon.svg`, `icon-512.png`) converted by `scripts/generate_icons.py` into 4× supersampled Pillow PNGs across all 5 Android densities (`mdpi` → `xxxhdpi`, adaptive foreground + legacy square/round) with `#16181f` adaptive background.

---

## 4. Communication Protocol (JSON over WebSocket)

### Client → Server Messages

#### Analog State (`state`, ~60Hz max + snapshot deduplication)
```json
{
  "type": "state",
  "steer": -0.35,
  "gas": 0.72,
  "brake": 0.0,
  "clutch": 0.0,
  "seq": 42
}
```
- `steer`: float clamped to `[-1.0, 1.0]`
- `gas`: float clamped to `[0.0, 1.0]`
- `brake`: float clamped to `[0.0, 1.0]`
- `clutch`: optional float clamped to `[0.0, 1.0]` (defaults to `0.0`)
- `seq`: optional integer sequence number

#### Button Event (`btn`, immediate)
```json
{
  "type": "btn",
  "action": "left_blinker",
  "pressed": true
}
```

#### Heartbeat Ping (`ping`, every `100ms`)
```json
{ "type": "ping", "t": 1730000000000 }
```

#### Handshake (`hello`)
```json
{ "type": "hello", "client": "ets2-wheel", "version": "3.0.0", "mode": "all-in-one" }
```

### Server → Client Messages
- **`status`:** `connected`, `gamepad_ready`, `gamepad_backend`, `keyboard_backend`, `dry_run`, `watchdog_ms`, `message`, `client_count`, `telemetry_active`.
- **`pong`:** `{ "type": "pong", "t": <echo>, "server_time": <epoch_ms> }`.
- **`watchdog_reset`:** emitted when no input arrives for `watchdog_ms` (`1500ms` default) and controls are neutralized.
- **`error`:** `{ "type": "error", "code": "...", "message": "..." }`.
- **`telemetry` (diff-only, `15Hz` max):** `active`, `paused`, `speed_kmh`, `speed_ms`, `speed_limit_kmh`, `rpm`, `rpm_max`, `gear`, `gear_dashboard`, `gear_label`, `fuel_l`, `fuel_cap_l`, `fuel_pct`, `fuel_range_km`, `fuel_warning`, `engine_on`, `electric_on`, `park_brake`, `cruise_on`, `cruise_kmh`, `blinker_left`, `blinker_right`, `blinker_left_active`, `blinker_right_active`, `hazards`, `lights_parking`, `lights_beam_low`, `lights_beam_high`, `beacon`, `wipers`, `engine_brake`, `retarder_level`, `diff_lock`, `axle_lift`, `trailer_attached`, `air_warning`, `battery_warning`, `water_temp_warning`.

---

## 5. Complete 32-Action ETS2 Hotkey Mapping

| Group | Action ID | ETS2 Function | Default Key | Mode |
|---|---|---|---|---|
| Original (12) | `left_blinker` | Left Indicator | `[` | Tap |
| Original (12) | `right_blinker` | Right Indicator | `]` | Tap |
| Original (12) | `hazards` | Hazard Lights | `f` | Tap |
| Original (12) | `lights` | Headlights Cycle | `l` | Tap |
| Original (12) | `high_beam` | High Beams | `k` | Tap |
| Original (12) | `wipers` | Wipers Cycle | `p` | Tap |
| Original (12) | `engine` | Engine Start/Stop | `e` | Tap |
| Original (12) | `handbrake` | Parking Brake | `space` | Tap |
| Original (12) | `cruise` | Cruise Control | `c` | Tap |
| Original (12) | `horn` | Air Horn | `n` | Hold |
| Original (12) | `cam_in` | Interior Camera | `1` | Tap |
| Original (12) | `cam_out` | Chase Camera | `2` | Tap |
| Sequential / Sim (10) | `shift_up` | Shift Up (Sequential) | `shift` | Tap |
| Sequential / Sim (10) | `shift_down` | Shift Down (Sequential) | `ctrl` | Tap |
| Sequential / Sim (10) | `engine_brake` | Engine Brake Toggle | `b` | Tap |
| Sequential / Sim (10) | `retarder_up` | Retarder Increase | `;` | Tap |
| Sequential / Sim (10) | `retarder_down` | Retarder Decrease | `'` | Tap |
| Sequential / Sim (10) | `diff_lock` | Differential Lock | `v` | Tap |
| Sequential / Sim (10) | `trailer_attach` | Attach / Detach Trailer | `t` | Tap |
| Sequential / Sim (10) | `beacon` | Warning Beacon | `o` | Tap |
| Sequential / Sim (10) | `axle_lift` | Lift / Drop Axle | `u` | Tap |
| Sequential / Sim (10) | `cruise_res` | Cruise Control Resume | `r` | Tap |
| H-Shifter (10) | `gear_r` | H-Shifter Reverse | `num0` | Hold |
| H-Shifter (10) | `gear_1` | H-Shifter Gear 1 | `num1` | Hold |
| H-Shifter (10) | `gear_2` | H-Shifter Gear 2 | `num2` | Hold |
| H-Shifter (10) | `gear_3` | H-Shifter Gear 3 | `num3` | Hold |
| H-Shifter (10) | `gear_4` | H-Shifter Gear 4 | `num4` | Hold |
| H-Shifter (10) | `gear_5` | H-Shifter Gear 5 | `num5` | Hold |
| H-Shifter (10) | `gear_6` | H-Shifter Gear 6 | `num6` | Hold |
| H-Shifter (10) | `range_toggle` | Range Selector (Hi/Lo) | `num7` | Tap |
| H-Shifter (10) | `splitter_toggle` | Splitter Selector (Hi/Lo) | `num8` | Tap |
| H-Shifter (10) | `gear_n` | H-Shifter Neutral | `num9` | Tap |

---

## 6. UI / UX Specification (Landscape Cockpit)

- **Design Language:** Cute, flat, solid, borderless matte aesthetic (zero wireframe outline-soup), matching the desktop bridge palette.
- **Layouts:**
  - **`All-in-One` (Default):** 1-screen cockpit — bottom-left steering wheel with big `52px` blind-touch Left/Right blinker pills immediately atop it, center switch panel, right-top dedicated Transmission box, right-bottom analog pedals + optional Clutch.
  - Optional alternative layouts: **`Classic`**, **`Manual`**, and **`Wheel`**.
- **Transmission Modes (Separate from Layout):**
  - **`H-Shifter`:** 6-speed + R + N gate, Range/Splitter toggles, Hold/Tap mode.
  - **`Sequential`:** `+` / `−` paddles.
  - **`Auto`:** `R` / `N` / `D`.
- **Steering Modes & Feel:**
  - **`Gyro`:** `dt`-normalized `dampValue`, `0.35°` noise floor, progressive response curve.
  - **`Wheel`:** Rotary or Swipe L/R interaction, `26px` inner radius guard, grab deadband, `0.35°` micro-jitter hold lock, rim-ratio damping, `140ms` re-grip pause, `ResizeObserver` recache, configurable `180°–900°` lock, gentler auto-center.
  - **`Slider`:** Precision horizontal touch bar.
  - **1-Tap Presets:** `Highway`, `Balanced`, `Responsive`.
- **Mini Telemetry Cluster:**
  - Speed (`km/h` or `mph`), speed limit pill (coral alert when speeding), gear, cruise badge, fuel bar + range, RPM bar, warning dots (`AIR` / `BATT` / `TEMP`).
  - Dynamic synced indicators: blinkers, hazards, beacon, engine, park, lights, high beam, wipers, cruise, engine brake, diff lock, axle lift, and trailer (gracefully falling back to local CSS blinking/latched toggles when `scs-telemetry.dll` is not installed).

---

## 7. Project Folder Structure

```text
controller/
├── desktop/
│   ├── main.py
│   ├── app.py
│   ├── bridge_runner.py
│   ├── settings_store.py
│   ├── ETS2WheelBridge.spec
│   ├── assets/
│   │   ├── ets2_wheel.ico
│   │   └── icon-512.png
│   └── dist/
│       └── ETS2WheelBridge.exe
├── server/
│   ├── server.py
│   ├── requirements.txt
│   ├── pyproject.toml
│   ├── ets2_bridge/
│   │   ├── config.py
│   │   ├── gamepad.py
│   │   ├── hotkeys.py
│   │   ├── keyboard.py
│   │   ├── network.py
│   │   ├── protocol.py
│   │   ├── server.py
│   │   └── telemetry.py
│   └── tests/                         # 56 pytest tests
├── app/
│   ├── package.json                   # v3.0.0, Capacitor 9.2, Vite 8, TS, Vitest
│   ├── capacitor.config.json          # androidScheme: "http", cleartext: true
│   ├── index.html
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── assets/
│   │   ├── icon.svg
│   │   └── icon-512.png
│   ├── src/
│   │   ├── main.ts
│   │   ├── core/                      # input-math, protocol, storage, transport
│   │   ├── input/                     # buttons, pedals, steering, wheel
│   │   ├── native/                    # bridge.ts (Capacitor plugin init)
│   │   ├── styles/                    # main.css (offline matte flat design)
│   │   ├── ui/                        # cockpit, connection/settings modals, icons, shifter, wheel
│   │   └── __tests__/                 # 44 Vitest tests
│   ├── dist/                          # Built offline web bundle
│   └── android/                       # Capacitor Android project (app-debug.apk)
├── scripts/
│   ├── build-windows-app.ps1
│   ├── build-apk.ps1
│   ├── generate_icons.py
│   ├── install-telemetry-plugin.ps1
│   ├── setup-firewall.ps1
│   ├── start-server.ps1
│   └── start-usb.ps1
├── README.md
├── ets2_phone_controller_master_plan.md
└── ai_execution_guide_prompt_sequence.md
```

---

## 8. Verification Baseline (v3.0)
- **Backend tests:** `pytest server/tests -v` — **56 tests**
- **Frontend tests:** `npx vitest run` (in `app/`) — **44 tests**
- **Frontend typecheck & bundle:** `npm run build` (`tsc --noEmit && vite build`)
- **Desktop binary:** `desktop/dist/ETS2WheelBridge.exe` (~32 MB, windowed)
- **Android APK:** `app/android/app/build/outputs/apk/debug/app-debug.apk`
