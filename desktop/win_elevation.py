"""Windows elevation detection & safe UAC relaunch helpers for CabWheel Controller."""

from __future__ import annotations

import ctypes
import subprocess
import sys
from ctypes import wintypes

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_TOKEN_QUERY = 0x0008
_TOKEN_ELEVATION = 20


def is_process_admin() -> bool:
    """Return True if the current process has Administrator privileges."""
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def _registry_has_ets2_runasadmin() -> bool:
    if sys.platform != "win32":
        return False
    try:
        import winreg
    except Exception:
        return False

    subkey = r"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers"
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(hive, subkey) as key:
                idx = 0
                while True:
                    try:
                        name, value, _ = winreg.EnumValue(key, idx)
                    except OSError:
                        break
                    idx += 1
                    if "eurotrucks2.exe" in str(name).lower() and "RUNASADMIN" in str(value).upper():
                        return True
        except OSError:
            continue
    return False


def _is_pid_elevated(pid: int) -> bool:
    kernel32 = ctypes.windll.kernel32
    advapi32 = ctypes.windll.advapi32
    proc = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not proc:
        # Access denied when inspecting another user/elevated process from non-admin.
        return True
    try:
        token = wintypes.HANDLE()
        if not advapi32.OpenProcessToken(proc, _TOKEN_QUERY, ctypes.byref(token)):
            return False
        try:
            elevation = wintypes.DWORD(0)
            size = wintypes.DWORD(ctypes.sizeof(elevation))
            if advapi32.GetTokenInformation(
                token,
                _TOKEN_ELEVATION,
                ctypes.byref(elevation),
                size,
                ctypes.byref(size),
            ):
                return bool(elevation.value)
            return False
        finally:
            kernel32.CloseHandle(token)
    finally:
        kernel32.CloseHandle(proc)


def _running_ets2_is_elevated() -> bool:
    if sys.platform != "win32":
        return False
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        out = subprocess.check_output(
            [
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "(Get-Process eurotrucks2 -ErrorAction SilentlyContinue).Id",
            ],
            stderr=subprocess.DEVNULL,
            creationflags=flags,
            timeout=2.0,
            text=True,
        ).strip()
        for line in out.splitlines():
            line = line.strip()
            if line.isdigit() and _is_pid_elevated(int(line)):
                return True
    except Exception:
        return False
    return False


def detect_ets2_requires_admin() -> bool:
    """Return True if ETS2 is configured for ``RUNASADMIN`` or currently running elevated."""
    if sys.platform != "win32":
        return False
    return _registry_has_ets2_runasadmin() or _running_ets2_is_elevated()


def relaunch_as_admin() -> bool:
    """Relaunch the current desktop app (source or PyInstaller EXE) with UAC elevation."""
    if sys.platform != "win32":
        return False
    try:
        if getattr(sys, "frozen", False):
            exe = sys.executable
            params = ""
        else:
            exe = sys.executable
            script = sys.argv[0]
            params = f'"{script}"'
        rc = ctypes.windll.shell32.ShellExecuteW(None, "runas", exe, params, None, 1)
        return rc > 32
    except Exception:
        return False
