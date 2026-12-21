"""Zero-dependency Windows SCS Telemetry shared-memory reader.

Offsets follow upstream ``RenCloud/scs-sdk-plugin`` v1.12
(``scs-telemetry-common.hpp``) with standard MSVC packing.
"""

from __future__ import annotations

import ctypes
import logging
import math
import mmap
import struct
import sys
import threading
from ctypes import wintypes
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)

SCS_MMF_NAME = "Local\\SCSTelemetry"
SCS_MMF_SIZE = 32 * 1024
FILE_MAP_READ = 0x0004

# ---------------------------------------------------------------------------
# Verified byte offsets from RenCloud/scs-sdk-plugin v1.12 (scsTelemetryMap_s)
# ---------------------------------------------------------------------------

# Zone 1 (0..39): control flags & timestamps
OFF_SDK_ACTIVE = 0  # bool
OFF_PAUSED = 4  # bool

# Zone 2 (40..499): unsigned ints
OFF_RETARDER_BRAKE = 108  # uint32 (truck_ui.retarderBrake)

# Zone 3 (500..699): signed ints
OFF_GEAR = 504  # int32 (truck_i.gear)
OFF_GEAR_DASHBOARD = 508  # int32 (truck_i.gearDashboard)

# Zone 4 (700..1499): floats
# common_f @ 700 (4 bytes); config_f @ 704 (61 floats = 244 bytes, incl. unitMass)
OFF_FUEL_CAPACITY = 704  # float (config_f.fuelCapacity)
OFF_ENGINE_RPM_MAX = 740  # float (config_f.engineRpmMax)
# truck_f @ 704 + 244 = 948
OFF_SPEED = 948  # float (truck_f.speed, m/s signed)
OFF_ENGINE_RPM = 952  # float (truck_f.engineRpm)
OFF_CRUISE_CONTROL_SPEED = 988  # float (truck_f.cruiseControlSpeed, m/s)
OFF_FUEL = 1000  # float (truck_f.fuel, L)
OFF_FUEL_RANGE = 1008  # float (truck_f.fuelRange, km)
OFF_SPEED_LIMIT = 1068  # float (truck_f.speedLimit, m/s)

# Zone 5 (1500..1639): bools
# config_b @ 1500 (66 bytes); truck_b @ 1500 + 66 = 1566
OFF_PARK_BRAKE = 1566  # bool
OFF_MOTOR_BRAKE = 1567  # bool (engine brake)
OFF_AIR_PRESSURE_WARNING = 1568  # bool
OFF_AIR_PRESSURE_EMERGENCY = 1569  # bool
OFF_FUEL_WARNING = 1570  # bool
OFF_WATER_TEMP_WARNING = 1573  # bool
OFF_BATTERY_VOLTAGE_WARNING = 1574  # bool
OFF_ELECTRIC_ENABLED = 1575  # bool
OFF_ENGINE_ENABLED = 1576  # bool
OFF_WIPERS = 1577  # bool
OFF_BLINKER_LEFT_ACTIVE = 1578  # bool
OFF_BLINKER_RIGHT_ACTIVE = 1579  # bool
OFF_BLINKER_LEFT_ON = 1580  # bool
OFF_BLINKER_RIGHT_ON = 1581  # bool
OFF_LIGHTS_PARKING = 1582  # bool
OFF_LIGHTS_BEAM_LOW = 1583  # bool
OFF_LIGHTS_BEAM_HIGH = 1584  # bool
OFF_LIGHTS_BEACON = 1585  # bool
OFF_LIGHTS_HAZARD = 1588  # bool
OFF_CRUISE_CONTROL = 1589  # bool
# After truck_wheelOnGround[16] (1590..1605) and shifterToggle[2] (1606..1607)
OFF_DIFF_LOCK = 1608  # bool
OFF_LIFT_AXLE = 1609  # bool

# Zone 9 (2300..3999): strings
OFF_SHIFTER_TYPE = 3196  # char[16] (2300 + 14 * 64)
SHIFTER_TYPE_LEN = 16

# Zone 14 (6000..21619): trailers (scsTrailer_t[10], each 1560 bytes)
# trailer[0].con_b = 64 bytes (6000..6063), com_b.wheelOnGround[16] = 16 bytes (6064..6079)
OFF_TRAILER0_ATTACHED = 6080  # bool

MIN_BUFFER_SIZE = OFF_TRAILER0_ATTACHED + 1


def _finite_float(value: float, default: float = 0.0) -> float:
    return value if math.isfinite(value) else default


def _unpack_bool(buf: bytes | bytearray | memoryview, offset: int) -> bool:
    return bool(buf[offset])


def _unpack_f32(buf: bytes | bytearray | memoryview, offset: int) -> float:
    return _finite_float(struct.unpack_from("<f", buf, offset)[0])


def _unpack_i32(buf: bytes | bytearray | memoryview, offset: int) -> int:
    return struct.unpack_from("<i", buf, offset)[0]


def _unpack_u32(buf: bytes | bytearray | memoryview, offset: int) -> int:
    return struct.unpack_from("<I", buf, offset)[0]


def _unpack_cstr(buf: bytes | bytearray | memoryview, offset: int, length: int) -> str:
    raw = bytes(buf[offset : offset + length])
    nul = raw.find(b"\x00")
    if nul >= 0:
        raw = raw[:nul]
    return raw.decode("utf-8", errors="ignore").strip()


def format_gear(gear: int, gear_dashboard: int, shifter_type: str = "") -> str:
    """Format SCS gear values into a concise dashboard string (e.g. R, R1, N, 1..12)."""
    display = gear_dashboard if gear_dashboard != 0 else gear
    if display == 0:
        return "N"
    if display < 0:
        if abs(display) == 1 and shifter_type.strip().lower() == "arcade":
            return "R"
        return f"R{abs(display)}"
    return str(display)


@dataclass(frozen=True, slots=True)
class TelemetrySnapshot:
    """Parsed snapshot of live ETS2/ATS telemetry from shared memory."""

    active: bool
    paused: bool
    speed_kmh: float
    speed_limit_kmh: float
    rpm: float
    rpm_max: float
    gear: int
    gear_dashboard: int
    fuel_l: float
    fuel_cap_l: float
    fuel_pct: float
    fuel_range_km: float
    fuel_warning: bool
    engine_on: bool
    electric_on: bool
    park_brake: bool
    cruise_on: bool
    cruise_kmh: float
    blinker_left: bool
    blinker_right: bool
    blinker_left_active: bool
    blinker_right_active: bool
    hazards: bool
    lights_parking: bool
    lights_beam_low: bool
    lights_beam_high: bool
    beacon: bool
    wipers: bool
    engine_brake: bool
    retarder_level: int
    diff_lock: bool
    axle_lift: bool
    trailer_attached: bool
    air_warning: bool
    battery_warning: bool
    water_temp_warning: bool
    speed_ms: float = 0.0
    shifter_type: str = ""

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a compact rounded JSON-ready dict with ``type='telemetry'``."""
        return {
            "type": "telemetry",
            "active": self.active,
            "paused": self.paused,
            "speed_kmh": round(self.speed_kmh, 1),
            "speed_ms": round(self.speed_ms, 2),
            "speed_limit_kmh": int(round(self.speed_limit_kmh)),
            "rpm": int(round(self.rpm)),
            "rpm_max": int(round(self.rpm_max)),
            "gear": self.gear,
            "gear_dashboard": self.gear_dashboard,
            "gear_label": format_gear(self.gear, self.gear_dashboard, self.shifter_type),
            "fuel_l": round(self.fuel_l, 1),
            "fuel_cap_l": round(self.fuel_cap_l, 1),
            "fuel_pct": round(self.fuel_pct, 1),
            "fuel_range_km": int(round(self.fuel_range_km)),
            "fuel_warning": self.fuel_warning,
            "engine_on": self.engine_on,
            "electric_on": self.electric_on,
            "park_brake": self.park_brake,
            "cruise_on": self.cruise_on,
            "cruise_kmh": round(self.cruise_kmh, 1),
            "blinker_left": self.blinker_left,
            "blinker_right": self.blinker_right,
            "blinker_left_active": self.blinker_left_active,
            "blinker_right_active": self.blinker_right_active,
            "hazards": self.hazards,
            "lights_parking": self.lights_parking,
            "lights_beam_low": self.lights_beam_low,
            "lights_beam_high": self.lights_beam_high,
            "beacon": self.beacon,
            "wipers": self.wipers,
            "engine_brake": self.engine_brake,
            "retarder_level": self.retarder_level,
            "diff_lock": self.diff_lock,
            "axle_lift": self.axle_lift,
            "trailer_attached": self.trailer_attached,
            "air_warning": self.air_warning,
            "battery_warning": self.battery_warning,
            "water_temp_warning": self.water_temp_warning,
        }


def parse_scs_telemetry_buffer(buf: bytes | bytearray | memoryview) -> TelemetrySnapshot:
    """Parse a raw ``Local\\SCSTelemetry`` buffer into a :class:`TelemetrySnapshot`."""
    if len(buf) < MIN_BUFFER_SIZE:
        raise ValueError(
            f"Telemetry buffer too small: expected at least {MIN_BUFFER_SIZE} bytes, got {len(buf)}"
        )

    speed_ms = _unpack_f32(buf, OFF_SPEED)
    speed_kmh = round(abs(speed_ms) * 3.6, 1)
    speed_limit_ms = _unpack_f32(buf, OFF_SPEED_LIMIT)
    speed_limit_kmh = round(max(0.0, speed_limit_ms * 3.6), 0)
    cruise_ms = _unpack_f32(buf, OFF_CRUISE_CONTROL_SPEED)
    cruise_kmh = round(max(0.0, cruise_ms * 3.6), 1)

    rpm = round(max(0.0, _unpack_f32(buf, OFF_ENGINE_RPM)), 0)
    rpm_max = round(max(0.0, _unpack_f32(buf, OFF_ENGINE_RPM_MAX)), 0)

    fuel_l = round(max(0.0, _unpack_f32(buf, OFF_FUEL)), 1)
    fuel_cap_l = round(max(0.0, _unpack_f32(buf, OFF_FUEL_CAPACITY)), 1)
    fuel_pct = round(max(0.0, min(100.0, (fuel_l / fuel_cap_l) * 100.0)), 1) if fuel_cap_l > 0.0 else 0.0
    fuel_range_km = round(max(0.0, _unpack_f32(buf, OFF_FUEL_RANGE)), 0)

    gear = _unpack_i32(buf, OFF_GEAR)
    gear_dashboard = _unpack_i32(buf, OFF_GEAR_DASHBOARD)
    retarder_level = int(_unpack_u32(buf, OFF_RETARDER_BRAKE))
    shifter_type = _unpack_cstr(buf, OFF_SHIFTER_TYPE, SHIFTER_TYPE_LEN)

    air_warning = _unpack_bool(buf, OFF_AIR_PRESSURE_WARNING) or _unpack_bool(
        buf, OFF_AIR_PRESSURE_EMERGENCY
    )

    return TelemetrySnapshot(
        active=_unpack_bool(buf, OFF_SDK_ACTIVE),
        paused=_unpack_bool(buf, OFF_PAUSED),
        speed_kmh=speed_kmh,
        speed_ms=round(speed_ms, 2),
        speed_limit_kmh=speed_limit_kmh,
        rpm=rpm,
        rpm_max=rpm_max,
        gear=gear,
        gear_dashboard=gear_dashboard,
        shifter_type=shifter_type,
        fuel_l=fuel_l,
        fuel_cap_l=fuel_cap_l,
        fuel_pct=fuel_pct,
        fuel_range_km=fuel_range_km,
        fuel_warning=_unpack_bool(buf, OFF_FUEL_WARNING),
        engine_on=_unpack_bool(buf, OFF_ENGINE_ENABLED),
        electric_on=_unpack_bool(buf, OFF_ELECTRIC_ENABLED),
        park_brake=_unpack_bool(buf, OFF_PARK_BRAKE),
        cruise_on=_unpack_bool(buf, OFF_CRUISE_CONTROL),
        cruise_kmh=cruise_kmh,
        blinker_left=_unpack_bool(buf, OFF_BLINKER_LEFT_ON),
        blinker_right=_unpack_bool(buf, OFF_BLINKER_RIGHT_ON),
        blinker_left_active=_unpack_bool(buf, OFF_BLINKER_LEFT_ACTIVE),
        blinker_right_active=_unpack_bool(buf, OFF_BLINKER_RIGHT_ACTIVE),
        hazards=_unpack_bool(buf, OFF_LIGHTS_HAZARD),
        lights_parking=_unpack_bool(buf, OFF_LIGHTS_PARKING),
        lights_beam_low=_unpack_bool(buf, OFF_LIGHTS_BEAM_LOW),
        lights_beam_high=_unpack_bool(buf, OFF_LIGHTS_BEAM_HIGH),
        beacon=_unpack_bool(buf, OFF_LIGHTS_BEACON),
        wipers=_unpack_bool(buf, OFF_WIPERS),
        engine_brake=_unpack_bool(buf, OFF_MOTOR_BRAKE),
        retarder_level=retarder_level,
        diff_lock=_unpack_bool(buf, OFF_DIFF_LOCK),
        axle_lift=_unpack_bool(buf, OFF_LIFT_AXLE),
        trailer_attached=_unpack_bool(buf, OFF_TRAILER0_ATTACHED),
        air_warning=air_warning,
        battery_warning=_unpack_bool(buf, OFF_BATTERY_VOLTAGE_WARNING),
        water_temp_warning=_unpack_bool(buf, OFF_WATER_TEMP_WARNING),
    )


class SCSTelemetryReader:
    """Safe read-only reader for the Windows ``Local\\SCSTelemetry`` shared memory."""

    def __init__(self, name: str = SCS_MMF_NAME, size: int = SCS_MMF_SIZE) -> None:
        self.name = name
        self.size = size
        self._mmap: mmap.mmap | None = None
        self._lock = threading.Lock()

    @property
    def is_open(self) -> bool:
        with self._lock:
            return self._mmap is not None

    def open(self) -> bool:
        """Open existing SCS telemetry mapping without creating a new empty one."""
        with self._lock:
            return self._open_unlocked()

    def _open_unlocked(self) -> bool:
        if self._mmap is not None:
            return True
        if sys.platform != "win32":
            return False

        kernel32 = ctypes.windll.kernel32
        open_fn = kernel32.OpenFileMappingW
        close_fn = kernel32.CloseHandle
        try:
            open_fn.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
            open_fn.restype = wintypes.HANDLE
            close_fn.argtypes = [wintypes.HANDLE]
            close_fn.restype = wintypes.BOOL
        except AttributeError:
            pass

        handle = open_fn(FILE_MAP_READ, False, self.name)
        if not handle:
            return False

        try:
            # Keep the probe handle open while mmap acquires its own view/reference
            # so we never race creation of a zeroed mapping.
            self._mmap = mmap.mmap(-1, self.size, tagname=self.name, access=mmap.ACCESS_READ)
            return True
        except OSError as exc:
            logger.debug("Failed to map %s: %s", self.name, exc)
            self._mmap = None
            return False
        finally:
            try:
                close_fn(handle)
            except Exception:
                pass

    def read(self) -> TelemetrySnapshot | None:
        """Return the latest telemetry snapshot, or ``None`` if unavailable."""
        with self._lock:
            if self._mmap is None and not self._open_unlocked():
                return None
            mm = self._mmap
            if mm is None:
                return None
            try:
                mm.seek(0)
                raw = mm.read(self.size)
                return parse_scs_telemetry_buffer(raw)
            except (OSError, ValueError) as exc:
                logger.debug("Telemetry read failed for %s: %s", self.name, exc)
                self._close_unlocked()
                return None

    def close(self) -> None:
        """Release the underlying memory mapping if open."""
        with self._lock:
            self._close_unlocked()

    def _close_unlocked(self) -> None:
        mm = self._mmap
        self._mmap = None
        if mm is not None:
            try:
                mm.close()
            except Exception:
                pass
