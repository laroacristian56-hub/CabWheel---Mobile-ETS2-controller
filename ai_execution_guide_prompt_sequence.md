# AI Execution Guide: CabWheel Controller v3.0

Reference guide and verification checklist reflecting the finished **CabWheel Controller v3.0** architecture. Use this alongside [ets2_phone_controller_master_plan.md](file:///c:/Users/User/Desktop/controller/ets2_phone_controller_master_plan.md) when reproducing, auditing, or extending the project.

---

## Core Engineering Constraints
1. **100% Offline:** Zero external URLs, zero cloud dependencies, zero `backdrop-filter` in the mobile bundle.
2. **Smooth, Fail-Safe Windows Bridge:**
   - Async `websockets` server (`TCP 8765`, optional UDP discovery `8766`).
   - `~125Hz` (`8ms`) monotonic axis interpolator (`steer_smoothing_rate=22.0`, `pedal_smoothing_rate=50.0`, `0.0005` hold epsilon, `dt <= 0.05s`) with quantized `vgamepad` update deduplication.
   - `1500ms` default watchdog paired with `100ms` client heartbeats — resets all axes (`steer=0`, `gas=0`, `brake=0`, `clutch=0`) and releases all held keys on disconnect or timeout.
   - Optional analog Clutch mapped to **Right Stick Y** (isolated from Left Stick X steering).
3. **Zero-Terminal Desktop UX:** Bundle the bridge into `desktop/dist/ETS2WheelBridge.exe` (~32 MB) using Python 3.14 + Tkinter + `pystray` + `Pillow` + PyInstaller (`--onefile --windowed`).
4. **Native Android Experience:** Capacitor 9.2 + Vite 8 + TypeScript with `androidScheme: "http"` and `cleartext: true` (mandatory on Capacitor 9 to allow local `ws://` traffic).

---

## Architecture & Build Sequence

### Phase 1: Modular Python PC Bridge (`server/ets2_bridge/`)
- Dependencies in `server/requirements.txt`: `websockets>=14.0`, `vgamepad>=0.1.0`, `pynput>=1.7.7`.
- Implement modules:
  - `config.py`: `BridgeConfig` (`watchdog_ms=1500`, `steer_smoothing_rate=22.0`, `pedal_smoothing_rate=50.0`, `telemetry_hz=15.0`).
  - `gamepad.py`: `VX360Gamepad` + `DryRunGamepadAdapter` with quantized update deduplication (Left Stick X = steer, Right Trigger = gas, Left Trigger = brake, Right Stick Y = clutch).
  - `keyboard.py` & `hotkeys.py`: 32 ETS2 hotkeys (original 12 + 10 sequential/truck sim + 10 H-Shifter/Range/Splitter using Numpad VK codes `num0`–`num9`), duplicate keydown guard, `release_gears()`, `release_all()`.
  - `network.py`: Physical/USB tether IPv4 discovery (filtering virtual adapters), UDP `8766` responder, and `adb reverse` helper.
  - `protocol.py`: Typed parser/validator for `state` (incl. optional `clutch` and `seq`), `btn`, `ping`, `hello`; builders for `status` (incl. `telemetry_active`), `pong`, `telemetry`, `watchdog_reset`, `error`.
  - `telemetry.py`: Zero-dependency stdlib `OpenFileMappingW` + `mmap` reader for `Local\SCSTelemetry` (`RenCloud/scs-sdk-plugin` v1.12, verified `scs-telemetry-common.hpp` offsets including `truck_f` at byte `948`). Diff-only `15Hz` broadcast, graceful fallback when `scs-telemetry.dll` is missing, `--no-telemetry` flag to disable.
  - `server.py`: Async WebSocket server, `~125Hz` (`8ms`) interpolator loop, watchdog timer, and CLI (`server/server.py`).

### Phase 2: Native Windows Desktop App (`desktop/`)
- Entrypoint `desktop/main.py`, UI in `desktop/app.py`, runner/OS helpers in `desktop/bridge_runner.py`, settings persistence in `desktop/settings_store.py` (`%APPDATA%\ETS2WheelBridge\settings.json`).
- Cozy flat-matte dark UI matching the phone app (`#16181f` / `#20242e` / `#2c3240` + mint/coral/butter/sky/lavender/peach accents) with dark Win10/11 title bar.
- Controls & tools:
  - One-click **Start / Stop Bridge** and **Auto-Start**.
  - **Copy IP** for Wi-Fi / LAN, USB Tether, and USB ADB (`127.0.0.1`).
  - **Setup USB (ADB)** (`adb reverse tcp:8765 tcp:8765`).
  - **Allow Firewall** (UAC prompt for TCP `8765` + UDP `8766`, Domain/Private/Public).
  - **Telemetry Plugin** installer dialog (`scs-telemetry.dll` → `<ETS2>\bin\win_x64\plugins\`).
  - Live input monitor (Steer / Brake / Gas / Clutch + Speed / Gear / Fuel), collapsible Activity Log, minimize-to-system-tray.
- Package via `scripts\build-windows-app.ps1` (PyInstaller `--onefile --windowed --icon=desktop\assets\ets2_wheel.ico`, optional `-CreateShortcut`).

### Phase 3: Offline Android App (`app/`, Capacitor 9.2 + Vite 8 + TypeScript)
- Identity: `com.ets2controller.app`, short name `CabWheel`, full name `CabWheel Controller`, Version `3.0.0`.
- `app/capacitor.config.json`:
  - `"backgroundColor": "#090c10"`
  - `"server": { "androidScheme": "http", "cleartext": true }`
- Performance & reliability:
  - `0` external URLs, `0` `backdrop-filter`, `contain: layout style paint`.
  - Single `requestAnimationFrame` loop issuing GPU-only `transform` updates; pauses when backgrounded.
  - `100ms` heartbeat pings, O(1) 2-bucket rolling TX rate counter, snapshot deduplication, and global `error`/`unhandledrejection` banner.
- UI & controls:
  - Flat, solid, borderless design.
  - Default **`All-in-One`** 1-screen cockpit (bottom-left wheel with big `52px` blind-touch Left/Right blinker pills atop it, center switch panel, right-top dedicated Transmission box, right-bottom pedals + optional Clutch). Optional `Classic`, `Manual`, and `Wheel` layouts.
  - Separate transmission types: `H-Shifter` (6-speed + R + N gate, Range/Splitter, Hold/Tap mode), `Sequential` (`+`/`−` paddles), `Auto` (`R`/`N`/`D`).
  - 3 steering modes: `Gyro` (`dt`-normalized `dampValue`, `0.35°` noise floor, progressive curve), `Wheel` (Rotary or Swipe L/R, `26px` inner radius guard, grab deadband, `0.35°` micro-jitter hold lock, rim-ratio damping, `140ms` re-grip pause, `ResizeObserver` recache, `180°–900°` lock, gentler auto-center), `Slider`, plus `Highway` / `Balanced` / `Responsive` presets.
  - Mini telemetry cluster (speed `km/h`/`mph`, speed limit pill coral when speeding, gear, cruise badge, fuel bar + range, RPM bar, `AIR`/`BATT`/`TEMP` warning dots) and auto-synced indicators with local CSS fallback.

### Phase 4: Native Android Polish & Icon Pipeline
- Run `python scripts/generate_icons.py` to generate 4× supersampled Pillow PNGs from `app/assets/` (`icon.svg` / `icon-512.png`) across all 5 Android densities (`mdpi` → `xxxhdpi`, adaptive foreground + legacy square/round, `#16181f` adaptive background).
- Native config in `MainActivity.java`, `styles.xml`, `values-v28/styles.xml`, `AndroidManifest.xml`:
  - Sticky immersive fullscreen (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`).
  - Display cutouts (`shortEdges`) + `sensorLandscape`.
  - Native `FLAG_KEEP_SCREEN_ON`, `OVER_SCROLL_NEVER`, `textZoom(100)`, disabled zoom/long-press.
  - Explicit `hardwareAccelerated="true"`, `usesCleartextTraffic="true"`, and `1500ms` double-back exit guard.

### Phase 5: Scripts Suite (`scripts/`)
Ensure all 7 scripts remain in sync:
- `build-windows-app.ps1`
- `build-apk.ps1`
- `generate_icons.py`
- `install-telemetry-plugin.ps1`
- `setup-firewall.ps1`
- `start-server.ps1`
- `start-usb.ps1`

---

## Final Verification Checklist
1. **Backend Tests:**
   ```powershell
   pytest server/tests -v
   ```
   Expected: **56 tests** passing.
2. **Frontend Tests & Production Build:**
   ```powershell
   cd app
   npx vitest run
   npm run build
   ```
   Expected: **44 tests** passing and clean `tsc --noEmit && vite build` output in `app/dist/`.
3. **Icons & Android APK:**
   ```powershell
   python scripts\generate_icons.py
   .\scripts\build-apk.ps1 -Offline -Install
   ```
   Verify `app/capacitor.config.json` has `"androidScheme": "http"` and `"cleartext": true`, and confirm `app/android/app/build/outputs/apk/debug/app-debug.apk` installs and connects over local `ws://`.
4. **Windows Desktop App:**
   ```powershell
   .\scripts\build-windows-app.ps1 -CreateShortcut
   ```
   Launch `desktop/dist/ETS2WheelBridge.exe` (~32 MB), click **Start Bridge**, verify tray icon, **Allow Firewall**, **Setup USB (ADB)**, **Copy IP**, and optional **Telemetry Plugin** dialog (`scs-telemetry.dll`).
5. **Virtual Controller (`joy.cpl`) & ETS2:**
   - Confirm **Controller (XBOX 360 For Windows)** appears in `joy.cpl`.
   - Verify Left Stick X (Steer), Right Trigger (Gas), Left Trigger (Brake), and optional Right Stick Y (Clutch) respond smoothly and neutralize on disconnect (`1500ms` watchdog).
   - In ETS2: **Keyboard + XInput Gamepad**, **`0%` deadzone**, **`0%` non-linearity**, **Steering autocenter OFF** when using Gyro/App auto-center, `num0`–`num8` for H-Shifter + Range/Splitter, and confirm live telemetry sync when `scs-telemetry.dll` is installed (or clean local fallback when absent).
