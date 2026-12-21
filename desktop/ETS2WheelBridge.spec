# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all

datas = [('C:/Users/User/Desktop/controller/desktop/assets', 'assets')]
binaries = []
hiddenimports = ['websockets', 'websockets.asyncio.server', 'pynput.keyboard._win32', 'pynput.mouse._win32', 'pystray._win32', 'ets2_bridge.server', 'ets2_bridge.telemetry', 'ets2_bridge.gamepad', 'ets2_bridge.keyboard', 'ets2_bridge.hotkeys', 'ets2_bridge.network', 'ets2_bridge.protocol', 'ets2_bridge.config']
tmp_ret = collect_all('vgamepad')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['C:/Users/User/Desktop/controller/desktop/main.py'],
    pathex=['C:/Users/User/Desktop/controller', 'C:/Users/User/Desktop/controller/server'],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='ETS2WheelBridge',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['C:/Users/User/Desktop/controller/desktop/assets/ets2_wheel.ico'],
)
