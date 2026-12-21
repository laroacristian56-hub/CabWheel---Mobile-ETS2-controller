"""Persistent JSON settings store for the CabWheel Controller desktop app."""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass(slots=True)
class DesktopSettings:
    port: int = 8765
    watchdog_ms: int = 1500
    steer_smoothing_rate: float = 22.0
    pedal_smoothing_rate: float = 50.0
    dry_run: bool = False
    allow_dry_run: bool = True
    enable_telemetry: bool = True
    enable_discovery: bool = True
    auto_start: bool = True
    minimize_to_tray: bool = False


def _settings_path() -> Path:
    appdata = os.environ.get("APPDATA") or str(Path.home())
    folder = Path(appdata) / "ETS2WheelBridge"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / "settings.json"


def _clamp_int(val: object, default: int, lo: int, hi: int) -> int:
    try:
        num = int(val)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, num))


def _clamp_float(val: object, default: float, lo: float, hi: float) -> float:
    try:
        num = float(val)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, num))


def load_settings() -> DesktopSettings:
    path = _settings_path()
    if not path.exists():
        return DesktopSettings()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return DesktopSettings()
        return DesktopSettings(
            port=_clamp_int(raw.get("port"), 8765, 1024, 65535),
            watchdog_ms=_clamp_int(raw.get("watchdog_ms"), 1500, 0, 10000),
            steer_smoothing_rate=_clamp_float(raw.get("steer_smoothing_rate"), 22.0, 0.0, 100.0),
            pedal_smoothing_rate=_clamp_float(raw.get("pedal_smoothing_rate"), 50.0, 0.0, 120.0),
            dry_run=bool(raw.get("dry_run", False)),
            allow_dry_run=bool(raw.get("allow_dry_run", True)),
            enable_telemetry=bool(raw.get("enable_telemetry", True)),
            enable_discovery=bool(raw.get("enable_discovery", True)),
            auto_start=bool(raw.get("auto_start", True)),
            minimize_to_tray=bool(raw.get("minimize_to_tray", False)),
        )
    except Exception:
        return DesktopSettings()


def save_settings(settings: DesktopSettings) -> None:
    path = _settings_path()
    try:
        path.write_text(json.dumps(asdict(settings), indent=2), encoding="utf-8")
    except Exception:
        pass
