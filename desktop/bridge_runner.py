"""Thread-safe controller wrapping ETS2BridgeServer for the Windows desktop GUI."""

from __future__ import annotations

import asyncio
import ctypes
import logging
import os
import shutil
import subprocess
import sys
import threading
import webbrowser
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

# Ensure repo `server/` is importable both in source mode and PyInstaller builds.
_THIS_DIR = Path(__file__).resolve().parent
_SERVER_DIR = _THIS_DIR.parent / "server"
if _SERVER_DIR.is_dir() and str(_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(_SERVER_DIR))

from ets2_bridge.config import BridgeConfig
from ets2_bridge.network import AdbResult, InterfaceInfo, get_local_interfaces, setup_adb_reverse
from ets2_bridge.server import ETS2BridgeServer
from ets2_bridge.telemetry import SCSTelemetryReader

from .settings_store import DesktopSettings

logger = logging.getLogger("ets2_bridge.desktop")

ETS2_PLUGIN_URL = "https://github.com/RenCloud/scs-sdk-plugin/releases"

COMMON_ETS2_PATHS = (
    r"D:\Games\Euro Truck Simulator 2",
    r"C:\Program Files (x86)\Steam\steamapps\common\Euro Truck Simulator 2",
    r"C:\Program Files\Steam\steamapps\common\Euro Truck Simulator 2",
    r"D:\SteamLibrary\steamapps\common\Euro Truck Simulator 2",
    r"E:\SteamLibrary\steamapps\common\Euro Truck Simulator 2",
    r"C:\Games\Euro Truck Simulator 2",
)


@dataclass(slots=True)
class LiveSnapshot:
    running: bool = False
    starting: bool = False
    port: int = 8765
    phone_connected: bool = False
    gamepad_backend: str = "-"
    gamepad_ready: bool = False
    dry_run: bool = False
    telemetry_active: bool = False
    steer: float = 0.0
    gas: float = 0.0
    brake: float = 0.0
    clutch: float = 0.0
    speed_kmh: float = 0.0
    gear_label: str = "N"
    fuel_pct: float = 0.0
    keyboard_backend: str = "-"
    keyboard_blocked: bool = False
    last_button_label: str = ""
    last_error: str = ""


class _QueueLogHandler(logging.Handler):
    def __init__(self, target: deque[str], lock: threading.Lock) -> None:
        super().__init__()
        self._target = target
        self._lock = lock
        self.setFormatter(logging.Formatter("%(asctime)s  %(message)s", datefmt="%H:%M:%S"))

    def emit(self, record: logging.LogRecord) -> None:
        try:
            msg = self.format(record)
        except Exception:
            msg = record.getMessage()
        with self._lock:
            self._target.append(msg)


class BridgeRunner:
    """Runs ETS2BridgeServer on a background asyncio thread."""

    def __init__(self, on_log: Callable[[], None] | None = None) -> None:
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._stop_event: asyncio.Event | None = None
        self._server: ETS2BridgeServer | None = None
        self._telemetry_preview_reader: SCSTelemetryReader | None = None
        self._running = False
        self._starting = False
        self._last_error = ""
        self._logs: deque[str] = deque(maxlen=250)
        self._on_log = on_log

        self._log_handler = _QueueLogHandler(self._logs, self._lock)
        root_logger = logging.getLogger("ets2_bridge")
        root_logger.setLevel(logging.INFO)
        root_logger.addHandler(self._log_handler)

    def append_log(self, text: str) -> None:
        record = logging.LogRecord("ets2_bridge.desktop", logging.INFO, "", 0, text, (), None)
        self._log_handler.emit(record)
        if self._on_log:
            try:
                self._on_log()
            except Exception:
                pass

    def get_logs(self) -> list[str]:
        with self._lock:
            return list(self._logs)

    def clear_logs(self) -> None:
        with self._lock:
            self._logs.clear()

    def is_running(self) -> bool:
        with self._lock:
            return self._running or self._starting

    def start(self, settings: DesktopSettings) -> None:
        with self._lock:
            if self._running or self._starting:
                return
            self._starting = True
            self._last_error = ""

        self._thread = threading.Thread(
            target=self._run_thread,
            args=(settings,),
            name="ets2-bridge-loop",
            daemon=True,
        )
        self._thread.start()

    def stop(self, timeout: float = 3.0) -> None:
        with self._lock:
            loop = self._loop
            stop_evt = self._stop_event
            thread = self._thread

        if loop is not None and stop_evt is not None and not loop.is_closed():
            loop.call_soon_threadsafe(stop_evt.set)

        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout)

    def get_snapshot(self, default_port: int = 8765) -> LiveSnapshot:
        with self._lock:
            srv = self._server
            running = self._running
            starting = self._starting
            last_error = self._last_error

        if srv is None:
            return LiveSnapshot(
                running=running,
                starting=starting,
                port=default_port,
                last_error=last_error,
            )

        axes = getattr(srv, "_current_axes", (0.0, 0.0, 0.0, 0.0))
        telem_active = bool(getattr(srv, "_telemetry_active", False))
        speed_kmh = 0.0
        gear_label = "N"
        fuel_pct = 0.0

        t = getattr(srv, "latest_telemetry", None)
        if t is not None and t.active:
            speed_kmh = t.speed_kmh
            fuel_pct = t.fuel_pct
            gear_label = t.to_dict().get("gear_label", "N")

        last_btn = getattr(srv, "last_button_event", None)
        last_btn_label = f"{last_btn[0]} ({last_btn[1]})" if last_btn else ""
        kb_backend = getattr(srv.keyboard, "backend_name", "-")
        kb_blocked = bool(getattr(srv, "keyboard_blocked", False))

        return LiveSnapshot(
            running=running,
            starting=starting,
            port=srv.port,
            phone_connected=srv.client_count > 0,
            gamepad_backend=srv.gamepad.backend_name,
            gamepad_ready=srv.gamepad.ready,
            dry_run=srv.gamepad.dry_run,
            telemetry_active=telem_active,
            steer=float(axes[0]),
            gas=float(axes[1]),
            brake=float(axes[2]),
            clutch=float(axes[3]),
            speed_kmh=speed_kmh,
            gear_label=str(gear_label),
            fuel_pct=fuel_pct,
            keyboard_backend=str(kb_backend),
            keyboard_blocked=kb_blocked,
            last_button_label=last_btn_label,
            last_error=last_error,
        )

    def _run_thread(self, settings: DesktopSettings) -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        stop_evt = asyncio.Event()

        with self._lock:
            self._loop = loop
            self._stop_event = stop_evt

        async def runner() -> None:
            cfg = BridgeConfig(
                host="0.0.0.0",
                port=settings.port,
                watchdog_ms=settings.watchdog_ms,
                dry_run=settings.dry_run,
                allow_dry_run=settings.allow_dry_run,
                enable_keyboard=True,
                enable_adb_reverse=False,
                enable_discovery=settings.enable_discovery,
                enable_telemetry=settings.enable_telemetry,
                steer_smoothing_rate=settings.steer_smoothing_rate,
                pedal_smoothing_rate=settings.pedal_smoothing_rate,
            )
            srv = ETS2BridgeServer(cfg)
            try:
                await srv.start()
            except Exception:
                await srv.stop()
                raise
            with self._lock:
                self._server = srv
                self._running = True
                self._starting = False
            self.append_log(
                f"Bridge started on port {srv.port} ({srv.gamepad.backend_name})"
            )
            try:
                await stop_evt.wait()
            finally:
                self.append_log("Stopping bridge and resetting controls…")
                await srv.stop()

        try:
            loop.run_until_complete(runner())
        except Exception as exc:
            msg = str(exc).splitlines()[0] if str(exc) else type(exc).__name__
            with self._lock:
                self._last_error = msg
            self.append_log(f"Bridge error: {msg}")
        finally:
            with self._lock:
                self._server = None
                self._running = False
                self._starting = False
                self._loop = None
                self._stop_event = None
            try:
                loop.close()
            except Exception:
                pass
            self.append_log("Bridge stopped.")


def list_connection_interfaces() -> list[InterfaceInfo]:
    try:
        return get_local_interfaces()
    except Exception:
        return []


def run_usb_adb_setup(port: int) -> list[AdbResult]:
    return setup_adb_reverse(port)


def open_firewall_elevation(port: int, discovery_port: int = 8766) -> tuple[bool, str]:
    """Request UAC elevation to add inbound Windows Firewall rules for TCP/UDP."""
    if sys.platform != "win32":
        return False, "Firewall rules are only supported on Windows."

    ps_cmd = (
        f"$tcp = 'ETS2 Phone Controller (WebSocket TCP {port})'; "
        f"$udp = 'ETS2 Phone Controller (LAN Discovery UDP {discovery_port})'; "
        "Remove-NetFirewallRule -DisplayName $tcp -ErrorAction SilentlyContinue; "
        "Remove-NetFirewallRule -DisplayName $udp -ErrorAction SilentlyContinue; "
        f"New-NetFirewallRule -DisplayName $tcp -Direction Inbound -Action Allow -Protocol TCP -LocalPort {port} -Profile Domain,Private,Public | Out-Null; "
        f"New-NetFirewallRule -DisplayName $udp -Direction Inbound -Action Allow -Protocol UDP -LocalPort {discovery_port} -Profile Domain,Private,Public | Out-Null"
    )
    try:
        rc = ctypes.windll.shell32.ShellExecuteW(
            None,
            "runas",
            "powershell.exe",
            f'-NoProfile -WindowStyle Hidden -Command "{ps_cmd}"',
            None,
            0,
        )
        if rc > 32:
            return True, f"Firewall prompt launched for TCP {port} & UDP {discovery_port}."
        return False, "Administrator permission was cancelled or denied."
    except Exception as exc:
        return False, f"Failed to launch firewall setup: {exc}"


def find_ets2_install_dir() -> Path | None:
    for candidate in COMMON_ETS2_PATHS:
        p = Path(candidate)
        if p.is_dir():
            return p
    return None


def is_telemetry_plugin_installed(ets2_dir: Path | None = None) -> bool:
    target = ets2_dir or find_ets2_install_dir()
    if target is None:
        return False
    return (target / "bin" / "win_x64" / "plugins" / "scs-telemetry.dll").is_file()


def install_telemetry_dll(dll_path: str, ets2_dir: Path | None = None) -> tuple[bool, str]:
    target = ets2_dir or find_ets2_install_dir()
    if target is None:
        return False, "Could not auto-detect ETS2 folder."
    src = Path(dll_path)
    if not src.is_file():
        return False, "Selected DLL file does not exist."
    plugins_dir = target / "bin" / "win_x64" / "plugins"
    try:
        plugins_dir.mkdir(parents=True, exist_ok=True)
        dest = plugins_dir / "scs-telemetry.dll"
        shutil.copy2(src, dest)
        return True, f"Installed scs-telemetry.dll to {plugins_dir}. Restart ETS2 to activate."
    except Exception as exc:
        return False, f"Failed to install DLL: {exc}"


def open_telemetry_download_page() -> None:
    webbrowser.open(ETS2_PLUGIN_URL)


def check_hidden_subprocess_flags() -> int:
    return getattr(subprocess, "CREATE_NO_WINDOW", 0)
