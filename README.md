# CabWheel Controller v3.0

Turn your Android phone into a low-latency, **100% offline** steering wheel, analog pedal set, H-shifter/sequential transmission, real-time telemetry dashboard, and 32-action truck button box for **Euro Truck Simulator 2 (ETS2)** on Windows.

- **Zero terminal required on Windows** — double-click `desktop\dist\ETS2WheelBridge.exe` (~32 MB native desktop app) with system-tray support, one-click USB/Firewall/Telemetry setup, and live input monitoring.
- **100% offline** — zero internet, zero external URLs, zero cloud services. Works over **Wi-Fi / LAN**, **USB Cable (ADB Reverse)**, or **USB Tethering**.
- **Silky analog controls** — Xbox 360 Controller emulation via **ViGEmBus** (`vgamepad`) with a `~125Hz` (`8ms`) monotonic axis interpolator that eliminates Wi-Fi burst stutter.
- **Optional analog Clutch** on **Right Stick Y** (isolated from steering).
- **Live ETS2 telemetry** — zero-dependency shared-memory reader for `Local\SCSTelemetry` (`RenCloud/scs-sdk-plugin` v1.12, diff-only `15Hz` broadcast) driving a mini dashboard cluster and auto-synced cab indicators.
- **32 ETS2 hotkeys** via `pynput` (including Numpad VK codes `num0`–`num9` for H-Shifter & Range/Splitter).
- **Standalone offline Android APK** (`CabWheel`, full name `CabWheel Controller`, v3.0.0, Capacitor 9.2 + Vite 8 + TypeScript) — sticky immersive fullscreen, `sensorLandscape`, native wake-lock, haptics, and flat matte borderless UI.

---

## Quick Start (Recommended — Windows Desktop App)

> **No PowerShell or terminal steps required!**

### 1. One-Time Driver Requirement
Install the official **ViGEmBus** Windows driver (by Nefarius) and reboot Windows if prompted.
Verify it in **Device Manager → System devices** → **Virtual Gamepad Emulation Bus**.

*(Optional, for live speed/gear/fuel/indicator sync)*: install `scs-telemetry.dll` using the **Telemetry Plugin** button inside the desktop app.

### 2. Launch `ETS2WheelBridge.exe`
Double-click:

```text
desktop\dist\ETS2WheelBridge.exe
```

Inside the flat-matte dark desktop window:
1. Click **Start Bridge** (or enable **Auto-Start** so it starts automatically next time).
2. Choose your connection method:
   - **Wi-Fi / LAN:** Click **Allow Firewall** once (UAC prompt adds inbound rules for TCP `8765` + UDP `8766` on Domain/Private/Public), then click **Copy IP** next to your Wi-Fi/LAN address.
   - **USB Cable (ADB Reverse — lowest latency, 100% offline):** Plug in your phone with USB Debugging enabled, click **Setup USB (ADB)** (`adb reverse tcp:8765 tcp:8765`), and use `127.0.0.1` on the phone.
   - **USB Tethering:** Enable USB Tethering on Android, click **Copy IP** next to the USB Tether adapter address.
3. Optional: click **Telemetry Plugin** to copy `scs-telemetry.dll` into `<ETS2>\bin\win_x64\plugins\`.
4. Watch the **Live Input Monitor** (Steer / Brake / Gas / Clutch + Speed / Gear / Fuel) to verify input before launching ETS2.
5. Minimize to the Windows **system tray** while playing. Settings persist in `%APPDATA%\ETS2WheelBridge\settings.json`.

*(A collapsible **Activity Log** is built in for quick troubleshooting.)*

### 3. Open **CabWheel** on Your Phone
1. Install `app\android\app\build\outputs\apk\debug\app-debug.apk` on your Android device.
2. Open **CabWheel**, enter the PC IP (or `127.0.0.1` for USB ADB), and tap **Connect**.
3. Wait for the status badge to turn green (**CONNECTED**).

---

## 1. Architecture Overview (v3.0)

```text
+--------------------------------------+     WebSocket JSON (Offline)     +-----------------------------------------+
|  Android APK (CabWheel v3.0.0)       | ===============================> |  Windows Desktop App & Bridge           |
|  - Capacitor 9.2 + Vite 8 + TS       |     state (~60Hz) + btn +        |  - ETS2WheelBridge.exe (Tkinter+pystray)|
|  - Default All-in-One Cockpit        |     100ms heartbeat ping         |  - server/ets2_bridge/ (asyncio)        |
|  - Gyro / Wheel / Slider Steering    |                                  |  - WebSocket TCP 8765 + UDP disc. 8766  |
|  - Multi-touch Pedals + Clutch       | <=============================== |  - ~125Hz (8ms) Axis Interpolator       |
|  - H-Shifter / Sequential / Auto     |     status + pong + 15Hz         |  - 1500ms Safety Watchdog               |
|  - Mini Telemetry Cluster & Synced   |     diff-only telemetry          |  - vgamepad (ViGEmBus Xbox 360)         |
|    Cab Indicators (local fallback)   |                                  |  - pynput (32 ETS2 hotkeys, num0-num9)  |
|  - Native Immersive Fullscreen,      |                                  |  - telemetry.py (OpenFileMappingW+mmap) |
|    WakeLock, Haptics, sensorLandscape|                                  +--------------------+--------------------+
+------------------+-------------------+                                                       |
                   |                                                                           v
                   |  3 Offline Transports:                               +-----------------------------------------+
                   |   1. Wi-Fi / LAN     (ws://<PC_LAN_IP>:8765)         |  Euro Truck Simulator 2 (Windows)       |
                   |   2. USB Cable / ADB (ws://127.0.0.1:8765)           |  - Left Stick X  -> Steering            |
                   |   3. USB Tethering   (ws://<USB_TETHER_IP>:8765)     |  - Right Trigger -> Gas / Throttle      |
                   +----------------------------------------------------> |  - Left Trigger  -> Brake / Reverse     |
                                                                          |  - Right Stick Y -> Clutch (optional)   |
                                                                          |  - Keyboard      -> 32 Truck Hotkeys    |
                                                                          |  - Local\SCSTelemetry -> Live Dashboard |
                                                                          +-----------------------------------------+
```

### Key v3.0 Highlights
- **Smooth `~125Hz` (`8ms`) Axis Interpolation:** Server-side monotonic interpolator (`steer_smoothing_rate=22.0`, `pedal_smoothing_rate=50.0`, `0.0005` hold epsilon, `dt <= 0.05s`) with quantized `vgamepad` update deduplication removes Wi-Fi burst stutter.
- **Reliable Watchdog:** `1500ms` default watchdog paired with `100ms` client heartbeats prevents false wheel snap-offs while safely resetting all axes and releasing held keys on disconnect or freeze.
- **Zero-Dependency ETS2 Telemetry:** `server/ets2_bridge/telemetry.py` reads `Local\SCSTelemetry` (`RenCloud/scs-sdk-plugin` v1.12, verified `scs-telemetry-common.hpp` offsets including `truck_f` at byte `948`) using Python stdlib `OpenFileMappingW` + `mmap`. Broadcasts diffs at `15Hz` and gracefully falls back when `scs-telemetry.dll` is not installed.
- **100% Offline, Performance-Tuned APK:** Zero external URLs, zero `backdrop-filter`, GPU-only `transform` updates via a single `requestAnimationFrame` loop (pauses when backgrounded), `contain: layout style paint`, O(1) 2-bucket rolling TX rate counter, snapshot deduplication, and global `error`/`unhandledrejection` banner.
- **Flat, Matte, Borderless Cockpit UI:**
  - **Default `All-in-One` layout:** bottom-left steering wheel with big `52px` blind-touch Left/Right blinker pills right atop it, center switch panel, right-top dedicated Transmission box, right-bottom pedals + optional Clutch. Optional **`Classic`**, **`Manual`**, and **`Wheel`** layouts.
  - **3 Transmission Types:** `H-Shifter` (6-speed + R + N gate, Range/Splitter, Hold/Tap mode), `Sequential` (`+`/`−` paddles), and `Auto` (`R`/`N`/`D`).
  - **3 Steering Modes:** `Gyro` (`dt`-normalized `dampValue`, `0.35°` noise floor, progressive curve), `Wheel` (Rotary or Swipe L/R, `26px` inner radius guard, grab deadband, `0.35°` micro-jitter hold lock, rim-ratio damping, `140ms` re-grip pause, `ResizeObserver` recache, `180°–900°` lock, gentler auto-center), and `Slider`.
  - **1-Tap Presets:** `Highway`, `Balanced`, `Responsive`.
  - **Mini Telemetry Cluster:** Speed (`km/h` / `mph`), speed limit pill (coral when speeding), gear, cruise badge, fuel bar + range, RPM bar, and warning dots (`AIR` / `BATT` / `TEMP`). Indicators (blinkers, hazards, beacon, engine, park, lights, high beam, wipers, cruise, engine brake, diff lock, axle lift, trailer) auto-sync to live ETS2 states with local CSS blinking/latched fallback.
- **Native Android Polish:** Sticky immersive fullscreen (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`), edge-to-edge display cutouts (`shortEdges`), `sensorLandscape`, native `FLAG_KEEP_SCREEN_ON`, `OVER_SCROLL_NEVER`, `textZoom(100)`, disabled zoom/long-press, explicit `hardwareAccelerated="true"`, and a `1500ms` double-back exit guard.
- **Custom Geometric App Icon:** Figma-style flat vector icon (`app/assets/icon.svg`, `icon-512.png`) rendered to 4× supersampled Pillow PNGs across all 5 Android densities (`mdpi` → `xxxhdpi`, adaptive foreground + legacy square/round, `#16181f` adaptive background) and bundled as `desktop\assets\ets2_wheel.ico`.

---

## 2. Project Layout

```text
controller/
├── desktop/
│   ├── main.py                      # Entry point for ETS2WheelBridge.exe
│   ├── app.py                       # Tkinter + pystray flat-matte dark UI
│   ├── bridge_runner.py             # Bridge lifecycle, USB/Firewall/Telemetry helpers
│   ├── settings_store.py            # Persistent %APPDATA%\ETS2WheelBridge\settings.json
│   ├── ETS2WheelBridge.spec         # PyInstaller spec
│   ├── assets/
│   │   ├── ets2_wheel.ico           # Multi-size Windows app icon
│   │   └── icon-512.png
│   └── dist/
│       └── ETS2WheelBridge.exe      # Standalone windowed executable (~32 MB)
├── server/
│   ├── server.py                    # CLI entrypoint
│   ├── requirements.txt             # websockets, vgamepad, pynput
│   ├── pyproject.toml               # Package metadata & pytest config
│   ├── ets2_bridge/                 # Modular async bridge package
│   │   ├── config.py                # BridgeConfig dataclass (1500ms watchdog, smoothing, telemetry)
│   │   ├── gamepad.py               # ViGEmBus VX360Gamepad + dry-run adapter + update dedup
│   │   ├── hotkeys.py               # 32 ETS2 hotkey specs & safe release controller
│   │   ├── keyboard.py              # pynput adapter (incl. Numpad VK codes num0-num9)
│   │   ├── network.py               # Interface discovery, UDP 8766 responder, ADB reverse helper
│   │   ├── protocol.py              # Typed JSON parser/validator & outbound packet builders
│   │   ├── server.py                # WebSocket server, ~125Hz interpolator, watchdog, CLI
│   │   └── telemetry.py             # Stdlib OpenFileMappingW + mmap Local\SCSTelemetry reader
│   └── tests/                       # 56 pytest unit/integration tests
├── app/
│   ├── package.json                 # Capacitor 9.2, Vite 8, TypeScript, Vitest (v3.0.0)
│   ├── capacitor.config.json        # androidScheme: "http", cleartext: true, #090c10
│   ├── assets/
│   │   ├── icon.svg                 # Figma-style geometric flat app icon source
│   │   └── icon-512.png
│   ├── src/                         # core/, input/, native/, styles/, ui/, __tests__/ (44 tests)
│   ├── dist/                        # 100% offline production bundle
│   └── android/                     # Capacitor Android project (outputs app-debug.apk)
├── scripts/
│   ├── build-windows-app.ps1        # Build ETS2WheelBridge.exe (-CreateShortcut optional)
│   ├── build-apk.ps1                # Build Android APK (-Offline, -Install optional)
│   ├── generate_icons.py            # Generate 4× supersampled Android mipmap PNGs
│   ├── install-telemetry-plugin.ps1 # Auto-detect ETS2 & copy scs-telemetry.dll
│   ├── setup-firewall.ps1           # Idempotent TCP 8765 / UDP 8766 firewall rules
│   ├── start-server.ps1             # CLI launcher for server\server.py
│   └── start-usb.ps1                # CLI launcher with ADB reverse + --usb
├── README.md
├── ets2_phone_controller_master_plan.md
└── ai_execution_guide_prompt_sequence.md
```

---

## 3. Euro Truck Simulator 2 Configuration

### Verify the Virtual Xbox 360 Controller (`joy.cpl`)
1. Start the bridge (click **Start Bridge** in `ETS2WheelBridge.exe`).
2. Press `Win + R`, run `joy.cpl`, and confirm **Controller (XBOX 360 For Windows)** appears.
3. Open **Properties → Test**:
   - Steer left/right → **X Axis** moves smoothly.
   - Slide **Gas** / **Brake** → triggers respond smoothly and return to `0` on release.
   - Enable optional **Clutch** → **Right Stick Y** responds independently of steering.
   - Disconnect the phone → all axes reset to neutral and held keys are released automatically.

### Recommended ETS2 Control Settings
Go to **Options → Controls** in Euro Truck Simulator 2:
1. Set controller mode to **Keyboard + XInput Gamepad**.
2. **Axis assignments & calibration:**
   - **Steering axis:** Left Stick X — **`0%` deadzone**, **`0%` non-linearity** (the phone app provides progressive curves and jitter filtering).
   - **Steering autocenter:** set **OFF** in ETS2 if using Gyro or the app's own Wheel auto-center so they don't fight each other.
   - **Acceleration axis:** Right Trigger — **`0%` deadzone**.
   - **Brake axis:** Left Trigger — **`0%` deadzone**.
   - **Clutch axis (optional):** Right Stick Y — **`0%` deadzone** (when using H-Shifter with analog clutch enabled).
3. **H-Shifter mapping:** Bind ETS2's Shifter Position 1–6 / Reverse to Numpad `num1`–`num6` and `num0`, Range toggle to `num7`, and Splitter toggle to `num8`.

### Complete 32-Action ETS2 Hotkey Table

#### Original 12 Controls
| Action ID | ETS2 Function | Default Key | Input Mode |
|---|---|---|---|
| `left_blinker` | Left Indicator | `[` | Tap |
| `right_blinker` | Right Indicator | `]` | Tap |
| `hazards` | Hazard Lights | `f` | Tap |
| `lights` | Headlights Cycle | `l` | Tap |
| `high_beam` | High Beams | `k` | Tap |
| `wipers` | Wipers Cycle | `p` | Tap |
| `engine` | Engine Start/Stop | `e` | Tap |
| `handbrake` | Parking Brake | `space` | Tap |
| `cruise` | Cruise Control | `c` | Tap |
| `horn` | Air Horn | `n` | Hold |
| `cam_in` | Interior Camera | `1` | Tap |
| `cam_out` | Chase Camera | `2` | Tap |

#### Sequential & Truck Sim Controls (10)
| Action ID | ETS2 Function | Default Key | Input Mode |
|---|---|---|---|
| `shift_up` | Shift Up (Sequential) | `shift` | Tap |
| `shift_down` | Shift Down (Sequential) | `ctrl` | Tap |
| `engine_brake` | Engine Brake Toggle | `b` | Tap |
| `retarder_up` | Retarder Increase | `;` | Tap |
| `retarder_down` | Retarder Decrease | `'` | Tap |
| `diff_lock` | Differential Lock | `v` | Tap |
| `trailer_attach` | Attach / Detach Trailer | `t` | Tap |
| `beacon` | Warning Beacon | `o` | Tap |
| `axle_lift` | Lift / Drop Axle | `u` | Tap |
| `cruise_res` | Cruise Control Resume | `r` | Tap |

#### H-Shifter & Range/Splitter Controls (10 — Numpad VK codes)
| Action ID | ETS2 Function | Default Key | Input Mode |
|---|---|---|---|
| `gear_r` | H-Shifter Reverse | `num0` | Hold |
| `gear_1` | H-Shifter Gear 1 | `num1` | Hold |
| `gear_2` | H-Shifter Gear 2 | `num2` | Hold |
| `gear_3` | H-Shifter Gear 3 | `num3` | Hold |
| `gear_4` | H-Shifter Gear 4 | `num4` | Hold |
| `gear_5` | H-Shifter Gear 5 | `num5` | Hold |
| `gear_6` | H-Shifter Gear 6 | `num6` | Hold |
| `range_toggle` | Range Selector (Hi/Lo) | `num7` | Tap |
| `splitter_toggle` | Splitter Selector (Hi/Lo) | `num8` | Tap |
| `gear_n` | H-Shifter Neutral | `num9` | Tap |

---

## 4. Connection Modes (All 100% Offline)

- **Wi-Fi / LAN (`ws://<PC_LAN_IP>:8765`):** Connect PC and phone to the same router (no internet required). Use the physical Wi-Fi/Ethernet IPv4 address — ignore virtual adapters like WSL, Hyper-V, VirtualBox, or VMware.
- **USB Cable / ADB Reverse (`ws://127.0.0.1:8765`):** Lowest latency, zero router/firewall needed. Enable **USB Debugging** on Android, click **Setup USB (ADB)** in `ETS2WheelBridge.exe` (or run `.\scripts\start-usb.ps1`), and enter `127.0.0.1` in the phone app.
- **USB Tethering (`ws://<USB_TETHER_IP>:8765`):** Enable **USB tethering** on Android (mobile data can be off) and connect to the `Remote NDIS` adapter's IPv4 address shown in the desktop app or `ipconfig`.

---

## 5. Optional: Advanced / Developer CLI, Building & Testing

You only need the terminal if you are modifying source code, rebuilding executables/APKs, or running headless.

### Running the Python Bridge via CLI
Install Python dependencies (`websockets>=14.0`, `vgamepad>=0.1.0`, `pynput>=1.7.7`):

```powershell
pip install -r server\requirements.txt
```

Launch directly or via helper scripts:

```powershell
python server\server.py
.\scripts\start-server.ps1
.\scripts\start-usb.ps1
```

Key CLI flags for `server\server.py`:
- `--host` (default: `0.0.0.0`), `--port` (default: `8765`)
- `--usb` — run `adb reverse tcp:<port> tcp:<port>` for connected devices
- `--watchdog-ms` (default: `1500`; `0` disables)
- `--steer-smoothing` (default: `22.0`), `--pedal-smoothing` (default: `50.0`)
- `--no-discovery` / `--discovery-port` (default: `8766`)
- `--no-keyboard`, `--no-telemetry`
- `--dry-run`, `--allow-dry-run`, `--verbose` (`-v`)

### Helper Scripts (`scripts/`)
| Script | Purpose |
|---|---|
| `build-windows-app.ps1` | Builds `desktop\dist\ETS2WheelBridge.exe` via PyInstaller (`-CreateShortcut` adds a Desktop shortcut) |
| `build-apk.ps1` | Runs `npm run build`, `npx --no-install cap sync android`, and `gradlew assembleDebug` (`-Offline`, `-Install`) |
| `generate_icons.py` | Renders 4× supersampled Android mipmap PNGs (`mdpi` → `xxxhdpi`, adaptive + legacy) from `app/assets/` |
| `install-telemetry-plugin.ps1` | Auto-detects ETS2 install path and copies `scs-telemetry.dll` into `<ETS2>\bin\win_x64\plugins\` |
| `setup-firewall.ps1` | Idempotent inbound firewall rules for TCP `8765` and UDP `8766` (`-IncludePublic`, `-SkipUdp`) |
| `start-server.ps1` | PowerShell wrapper for `server\server.py` |
| `start-usb.ps1` | Sets up `adb reverse tcp:8765 tcp:8765` and runs `server\server.py --usb` |

### Building the Windows App
```powershell
.\scripts\build-windows-app.ps1 -CreateShortcut
```
Uses Python 3.14 + Tkinter + `pystray` + `Pillow` + PyInstaller (`--onefile --windowed --icon=desktop\assets\ets2_wheel.ico`).

### Building the Android APK & Icons
```powershell
python scripts\generate_icons.py
.\scripts\build-apk.ps1 -Offline -Install
```
Output APK: `app\android\app\build\outputs\apk\debug\app-debug.apk`.

### Automated Tests & Production Build
- **Backend (`56` tests):**
  ```powershell
  pytest server/tests -v
  ```
- **Frontend (`44` tests + typecheck/build):**
  ```powershell
  cd app
  npx vitest run
  npm run build
  ```
  (`npm run build` runs `tsc --noEmit && vite build`.)

---

## 6. Troubleshooting

- **Local `ws://` blocked on Android 9+:** Confirm `app/capacitor.config.json` has `"androidScheme": "http"` and `"cleartext": true` (required on Capacitor 9 so WebView allows `ws://` without HTTPS mixed-content blocking), and `AndroidManifest.xml` has `android:usesCleartextTraffic="true"`.
- **Wi-Fi connection blocked:** Click **Allow Firewall** in `ETS2WheelBridge.exe` (or run `.\scripts\setup-firewall.ps1` elevated). If your router enables AP/Client Isolation, switch to **USB Cable (ADB Reverse)** or **USB Tethering**.
- **ViGEmBus missing:** Install the official ViGEmBus driver and reboot. Use `--dry-run` / `--allow-dry-run` for driverless UI testing.
- **No live telemetry / indicators not syncing:** Ensure `scs-telemetry.dll` (`RenCloud/scs-sdk-plugin` v1.12) is installed in `<ETS2>\bin\win_x64\plugins\` via the **Telemetry Plugin** button or `.\scripts\install-telemetry-plugin.ps1`. Without it, the app falls back cleanly to local CSS indicator state.
- **ADB shows `unauthorized` / `offline`:** Unlock the phone and accept the **Allow USB debugging?** prompt, check that you are using a data-capable USB cable, or re-run **Setup USB (ADB)** after replugging.
- **Gyro feels tilted off-center:** Hold your phone in your natural driving position and tap the recenter button. Switch to **Wheel** or **Slider** steering mode anytime from settings.
- **Wrong IP selected:** Never use virtual adapters (`vEthernet (WSL)`, Hyper-V, VirtualBox, VMware). Use your physical Wi-Fi/Ethernet IP, USB Tether IP, or `127.0.0.1` over ADB.
# CabWheel---Mobile-ETS2-controller
