"""Configuration model for the ETS2 bridge server."""

from __future__ import annotations

from dataclasses import dataclass
import math


@dataclass(slots=True)
class BridgeConfig:
    """Runtime configuration for :class:`ETS2BridgeServer`."""

    host: str = "0.0.0.0"
    port: int = 8765
    watchdog_ms: int = 1500
    steer_smoothing_rate: float = 22.0
    pedal_smoothing_rate: float = 50.0
    dry_run: bool = False
    allow_dry_run: bool = False
    enable_keyboard: bool = True
    enable_adb_reverse: bool = False
    enable_discovery: bool = True
    discovery_port: int = 8766
    enable_telemetry: bool = True
    telemetry_hz: float = 15.0
    verbose: bool = False

    def __post_init__(self) -> None:
        if not (0 <= self.port <= 65535):
            raise ValueError(f"port must be between 0 and 65535, got {self.port}")
        if not (0 <= self.discovery_port <= 65535):
            raise ValueError(
                f"discovery_port must be between 0 and 65535, got {self.discovery_port}"
            )
        if self.watchdog_ms < 0:
            raise ValueError(f"watchdog_ms must be >= 0, got {self.watchdog_ms}")
        if not math.isfinite(self.steer_smoothing_rate) or self.steer_smoothing_rate < 0:
            raise ValueError(
                f"steer_smoothing_rate must be finite and >= 0, got {self.steer_smoothing_rate}"
            )
        if not math.isfinite(self.pedal_smoothing_rate) or self.pedal_smoothing_rate < 0:
            raise ValueError(
                f"pedal_smoothing_rate must be finite and >= 0, got {self.pedal_smoothing_rate}"
            )
        if not math.isfinite(self.telemetry_hz) or self.telemetry_hz < 0:
            raise ValueError(
                f"telemetry_hz must be finite and >= 0, got {self.telemetry_hz}"
            )
