# CabWheel Controller

CabWheel Controller turns an Android phone into a configurable controller for **Euro Truck Simulator 2 (ETS2) on Windows**. Use the phone as a steering wheel, pedal set, camera control, shifter, and truck button panel, with optional live telemetry.

The Android app sends input over a local WebSocket connection to the Windows bridge. The bridge exposes a virtual Xbox 360 controller and sends configured keyboard actions to ETS2. You can connect over a local Wi-Fi/LAN network, USB with Android Debug Bridge (ADB) reverse forwarding, or USB tethering.

## Features

- **Steering:** touch wheel or slider steering, with optional gyro steering.
- **Pedals:** touch controls for throttle and brake, with optional analog clutch on the right stick's vertical axis.
- **Camera:** a wide horizontal slider controls in-cab camera look left and right. Releasing the slider returns the camera control to center and sends the configured center action.
- **Transmission:** sequential shifting, automatic transmission controls, and an H-shifter with range and splitter buttons.
- **Truck controls:** configurable in-app buttons for common ETS2 keyboard actions.
- **Live input and telemetry:** the Windows app can show controller input and, when the ETS2 telemetry plugin is installed, game telemetry and cab indicators.
- **Three local connection options:** Wi-Fi/LAN, USB ADB reverse, and USB tethering.
- **Windows desktop utility:** start and monitor the bridge, configure startup, set up USB forwarding and firewall rules, and install the optional telemetry plugin.
- **Android app:** immersive landscape interface with wake lock and haptics.

## Requirements

### To play

- A Windows PC running Euro Truck Simulator 2.
- An Android phone with CabWheel Controller installed.
- The Windows CabWheel bridge running on the PC.
- The **ViGEmBus** virtual gamepad driver installed on Windows. The bridge uses it to present an Xbox 360 controller to ETS2.
- A local Wi-Fi/LAN connection, or a USB connection configured for ADB reverse or USB tethering.

### To build from source

- Windows PowerShell.
- Python 3.10 or later and pip.
- Node.js and npm.
- Android SDK with Android Build Tools and Java/JDK for the APK build. The Android Gradle wrapper is included.
- PyInstaller dependencies installed from server/requirements.txt for the Windows executable build.

## Download and install

Prebuilt files are generated locally by the build scripts and are not stored in this repository. To build them, see [Build from source](#build-from-source).

### Windows bridge

1. Build the Windows application using scripts/build-windows-app.ps1.
2. Install ViGEmBus if it is not already installed.
3. Run desktop/dist/ETS2WheelBridge.exe.
4. Select **Start Bridge**. Use **Auto-Start** if you want the bridge to start automatically on later launches.

The desktop app can be minimized to the system tray. Its settings are saved in the current Windows user's application data directory.

### Android app

1. Build the APK using scripts/build-apk.ps1.
2. Install the resulting app/android/app/build/outputs/apk/debug/app-debug.apk on the phone. For example, with an authorized Android device connected and ADB available, run:
   
       adb install -r app/android/app/build/outputs/apk/debug/app-debug.apk

3. Open **CabWheel**, enter the PC address and port, and connect.

## Connect the phone to the PC

Start the bridge on Windows before connecting from the phone. The bridge listens on TCP port **8765** for the WebSocket control connection. UDP port **8766** is used for local discovery.

### Wi-Fi or LAN

Connect both devices to the same local network. In the desktop app, use the displayed PC LAN address (or **Copy IP**) as the phone's server address. Allow the bridge through Windows Firewall on the network profile you use. The desktop app's firewall setup may request Windows administrator approval.

### USB cable with ADB reverse

This option carries the connection over USB and does not need a router or internet connection.

1. Enable **Developer options** and **USB debugging** on Android.
2. Connect the phone to the PC with a data-capable cable and accept the debugging prompt.
3. In the desktop app, choose **Setup USB (ADB)**, or run scripts/start-usb.ps1.
4. Enter **127.0.0.1** as the server address in CabWheel.

### USB tethering

Enable USB tethering in Android's network settings, then use the USB network address shown by the Windows desktop app as the server address in CabWheel.

## Configure ETS2

In ETS2's controller settings, enable the virtual Xbox controller and bind the axes to the controls you want. The default mapping is:

| Virtual controller input | CabWheel function | Suggested ETS2 binding |
| --- | --- | --- |
| Left stick X | Steering | Steering axis |
| Right trigger | Throttle | Acceleration axis |
| Left trigger | Brake | Brake axis |
| Right stick X | Camera slider | Look left/right axis |
| Right stick Y | Optional clutch | Clutch axis |

The camera slider returns its virtual axis to neutral on release and taps the app's **Interior Camera** action (default keyboard key **1**) to restore the forward cab view. Make sure that action is bound in ETS2. ETS2's own camera settings can also affect how quickly the view settles at center.

CabWheel's button panel sends keyboard actions. Make sure ETS2's key bindings match the actions you use in the app. Avoid assigning the same key to unrelated game functions.

## Build from source

Run commands from the repository root in PowerShell.

### Build the Android APK

    .\scripts\build-apk.ps1

The script builds the web app, syncs Capacitor's Android project, and invokes the Gradle build. Add **-Install** to install the APK on a connected, authorized Android device if supported by the script.

You can also build only the web app:

    Set-Location app
    npm ci
    npm run build

### Build the Windows desktop executable

    .\scripts\build-windows-app.ps1

The script prepares the Python environment and packages the desktop bridge with PyInstaller. The executable is written to desktop/dist/ETS2WheelBridge.exe.

To run the Python bridge directly during development:

    python -m pip install -r server/requirements.txt
    python server/server.py

The standalone server supports command-line options; run python server/server.py --help to see the available options.

## Repository layout

    app/                         Capacitor, TypeScript, and Vite Android app
      src/                       UI, input handling, transport, and protocol
      android/                   Native Android project and Gradle wrapper
    desktop/                     Windows desktop UI and executable packaging config
    server/                      Python WebSocket bridge and ETS2 integrations
      ets2_bridge/               Gamepad, hotkeys, networking, config, telemetry
      tests/                     Automated Python tests
    scripts/                     Windows build, setup, and utility scripts
    README.md                    Project documentation

## Troubleshooting

- **Phone cannot connect:** confirm the bridge is running, check the PC address and port, and allow inbound TCP 8765 through Windows Firewall for the active network profile. On ADB, confirm adb devices lists the phone and the reverse rule is active.
- **No controller appears in ETS2:** install ViGEmBus, restart Windows if its installer requests it, and check that the bridge reports a connected virtual gamepad.
- **Controls connect but do not affect the game:** select the virtual Xbox controller in ETS2 and bind its axes. Check that ETS2 is receiving keyboard input for button actions.
- **Camera does not move or return:** bind the virtual right-stick X axis to ETS2 camera look and bind the app's Interior Camera action (default key 1) to the game's forward cab view. The slider returns the axis to neutral on release and sends that key action; the game's camera settings can also affect the return.
- **Telemetry is blank:** telemetry is optional. Install the plugin from the desktop app, check that it is in ETS2's bin/win_x64/plugins directory, then restart the game.
- **USB ADB is unavailable:** use a data cable, enable USB debugging, unlock the phone, and accept its authorization prompt. USB tethering or Wi-Fi/LAN are alternatives.

## Privacy and network use

CabWheel is designed to send controller and optional telemetry data between the phone and PC over the selected local connection. It does not require a cloud service for normal operation. Network firewall rules and USB debugging are managed by Windows/Android and should be configured for devices and networks you trust.

## Contributing

Bug reports and improvements are welcome. Include your Windows and Android versions, connection method, steps to reproduce, and relevant logs with reports. Do not include private IP information, personal settings files, or credentials.

## License and authorship

No license has been declared for this repository. Until a license is added, you do not have an explicit grant to redistribute or modify the project. Author credit has not been specified in this README.
