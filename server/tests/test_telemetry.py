"""Unit and integration tests for SCS Telemetry reader and WebSocket broadcast."""

from __future__ import annotations

import asyncio
import ctypes
import json
import mmap
import struct
from typing import Any

import pytest
from websockets.asyncio.client import connect

from ets2_bridge.config import BridgeConfig
from ets2_bridge.gamepad import DryRunGamepadAdapter
from ets2_bridge.keyboard import DryRunKeyboardAdapter
from ets2_bridge.protocol import build_status, build_telemetry
from ets2_bridge.server import ETS2BridgeServer, build_arg_parser
from ets2_bridge.telemetry import (
    OFF_AIR_PRESSURE_EMERGENCY,
    OFF_AIR_PRESSURE_WARNING,
    OFF_BATTERY_VOLTAGE_WARNING,
    OFF_BLINKER_LEFT_ACTIVE,
    OFF_BLINKER_LEFT_ON,
    OFF_BLINKER_RIGHT_ACTIVE,
    OFF_BLINKER_RIGHT_ON,
    OFF_CRUISE_CONTROL,
    OFF_CRUISE_CONTROL_SPEED,
    OFF_DIFF_LOCK,
    OFF_ELECTRIC_ENABLED,
    OFF_ENGINE_ENABLED,
    OFF_ENGINE_RPM,
    OFF_ENGINE_RPM_MAX,
    OFF_FUEL,
    OFF_FUEL_CAPACITY,
    OFF_FUEL_RANGE,
    OFF_FUEL_WARNING,
    OFF_GEAR,
    OFF_GEAR_DASHBOARD,
    OFF_LIFT_AXLE,
    OFF_LIGHTS_BEACON,
    OFF_LIGHTS_BEAM_HIGH,
    OFF_LIGHTS_BEAM_LOW,
    OFF_LIGHTS_HAZARD,
    OFF_LIGHTS_PARKING,
    OFF_MOTOR_BRAKE,
    OFF_PARK_BRAKE,
    OFF_PAUSED,
    OFF_RETARDER_BRAKE,
    OFF_SDK_ACTIVE,
    OFF_SHIFTER_TYPE,
    OFF_SPEED,
    OFF_SPEED_LIMIT,
    OFF_TRAILER0_ATTACHED,
    OFF_WATER_TEMP_WARNING,
    OFF_WIPERS,
    SCS_MMF_SIZE,
    SCSTelemetryReader,
    TelemetrySnapshot,
    format_gear,
    parse_scs_telemetry_buffer,
)


def _pack_bool(buf: bytearray, offset: int, value: bool) -> None:
    buf[offset] = 1 if value else 0


def _pack_f32(buf: bytearray, offset: int, value: float) -> None:
    struct.pack_into("<f", buf, offset, value)


def _pack_i32(buf: bytearray, offset: int, value: int) -> None:
    struct.pack_into("<i", buf, offset, value)


def _pack_u32(buf: bytearray, offset: int, value: int) -> None:
    struct.pack_into("<I", buf, offset, value)


def _build_realistic_buffer() -> bytearray:
    buf = bytearray(SCS_MMF_SIZE)
    _pack_bool(buf, OFF_SDK_ACTIVE, True)
    _pack_bool(buf, OFF_PAUSED, False)

    _pack_u32(buf, OFF_RETARDER_BRAKE, 2)
    _pack_i32(buf, OFF_GEAR, 9)
    _pack_i32(buf, OFF_GEAR_DASHBOARD, 9)

    _pack_f32(buf, OFF_FUEL_CAPACITY, 800.0)
    _pack_f32(buf, OFF_ENGINE_RPM_MAX, 2100.0)
    _pack_f32(buf, OFF_SPEED, 22.5)  # 81.0 km/h
    _pack_f32(buf, OFF_ENGINE_RPM, 1345.4)
    _pack_f32(buf, OFF_CRUISE_CONTROL_SPEED, 22.2222)  # 80.0 km/h
    _pack_f32(buf, OFF_FUEL, 540.0)
    _pack_f32(buf, OFF_FUEL_RANGE, 1620.3)
    _pack_f32(buf, OFF_SPEED_LIMIT, 25.0)  # 90 km/h

    _pack_bool(buf, OFF_PARK_BRAKE, True)
    _pack_bool(buf, OFF_MOTOR_BRAKE, True)
    _pack_bool(buf, OFF_AIR_PRESSURE_WARNING, False)
    _pack_bool(buf, OFF_AIR_PRESSURE_EMERGENCY, True)
    _pack_bool(buf, OFF_FUEL_WARNING, True)
    _pack_bool(buf, OFF_WATER_TEMP_WARNING, True)
    _pack_bool(buf, OFF_BATTERY_VOLTAGE_WARNING, True)
    _pack_bool(buf, OFF_ELECTRIC_ENABLED, True)
    _pack_bool(buf, OFF_ENGINE_ENABLED, True)
    _pack_bool(buf, OFF_WIPERS, True)
    _pack_bool(buf, OFF_BLINKER_LEFT_ACTIVE, True)
    _pack_bool(buf, OFF_BLINKER_RIGHT_ACTIVE, False)
    _pack_bool(buf, OFF_BLINKER_LEFT_ON, True)
    _pack_bool(buf, OFF_BLINKER_RIGHT_ON, True)
    _pack_bool(buf, OFF_LIGHTS_PARKING, True)
    _pack_bool(buf, OFF_LIGHTS_BEAM_LOW, True)
    _pack_bool(buf, OFF_LIGHTS_BEAM_HIGH, True)
    _pack_bool(buf, OFF_LIGHTS_BEACON, True)
    _pack_bool(buf, OFF_LIGHTS_HAZARD, True)
    _pack_bool(buf, OFF_CRUISE_CONTROL, True)
    _pack_bool(buf, OFF_DIFF_LOCK, True)
    _pack_bool(buf, OFF_LIFT_AXLE, True)

    shifter = b"hshifter\x00"
    buf[OFF_SHIFTER_TYPE : OFF_SHIFTER_TYPE + len(shifter)] = shifter

    _pack_bool(buf, OFF_TRAILER0_ATTACHED, True)
    return buf


def test_parse_scs_telemetry_buffer_exact_offsets() -> None:
    buf = _build_realistic_buffer()
    snap = parse_scs_telemetry_buffer(buf)

    assert snap.active is True
    assert snap.paused is False
    assert snap.speed_kmh == 81.0
    assert snap.speed_ms == 22.5
    assert snap.speed_limit_kmh == 90.0
    assert snap.rpm == 1345.0
    assert snap.rpm_max == 2100.0
    assert snap.gear == 9
    assert snap.gear_dashboard == 9
    assert snap.shifter_type == "hshifter"

    assert snap.fuel_l == 540.0
    assert snap.fuel_cap_l == 800.0
    assert snap.fuel_pct == 67.5
    assert snap.fuel_range_km == 1620.0
    assert snap.fuel_warning is True

    assert snap.engine_on is True
    assert snap.electric_on is True
    assert snap.park_brake is True
    assert snap.cruise_on is True
    assert snap.cruise_kmh == 80.0

    assert snap.blinker_left is True
    assert snap.blinker_right is True
    assert snap.blinker_left_active is True
    assert snap.blinker_right_active is False
    assert snap.hazards is True

    assert snap.lights_parking is True
    assert snap.lights_beam_low is True
    assert snap.lights_beam_high is True
    assert snap.beacon is True
    assert snap.wipers is True

    assert snap.engine_brake is True
    assert snap.retarder_level == 2
    assert snap.diff_lock is True
    assert snap.axle_lift is True
    assert snap.trailer_attached is True

    assert snap.air_warning is True
    assert snap.battery_warning is True
    assert snap.water_temp_warning is True

    payload = snap.to_dict()
    assert payload["type"] == "telemetry"
    assert payload["gear_label"] == "9"
    assert payload["speed_limit_kmh"] == 90
    assert payload["rpm"] == 1345
    assert payload["fuel_range_km"] == 1620


def test_parse_scs_reverse_zero_fuel_cap_and_nan_safety() -> None:
    buf = bytearray(SCS_MMF_SIZE)
    _pack_f32(buf, OFF_SPEED, -5.0)
    _pack_f32(buf, OFF_SPEED_LIMIT, -2.0)
    _pack_f32(buf, OFF_ENGINE_RPM, float("nan"))
    _pack_f32(buf, OFF_FUEL_CAPACITY, 0.0)
    _pack_f32(buf, OFF_FUEL, 50.0)
    _pack_i32(buf, OFF_GEAR, -1)
    _pack_i32(buf, OFF_GEAR_DASHBOARD, -1)
    _pack_bool(buf, OFF_AIR_PRESSURE_WARNING, True)

    snap = parse_scs_telemetry_buffer(buf)
    assert snap.speed_kmh == 18.0
    assert snap.speed_ms == -5.0
    assert snap.speed_limit_kmh == 0.0
    assert snap.rpm == 0.0
    assert snap.fuel_pct == 0.0
    assert snap.air_warning is True
    assert snap.to_dict()["gear_label"] == "R1"


def test_parse_scs_buffer_too_small_raises() -> None:
    with pytest.raises(ValueError, match="too small"):
        parse_scs_telemetry_buffer(bytearray(1024))


def test_format_gear_variants() -> None:
    assert format_gear(0, 0) == "N"
    assert format_gear(-1, -1, "arcade") == "R"
    assert format_gear(-1, -1, "hshifter") == "R1"
    assert format_gear(-2, -2, "hshifter") == "R2"
    assert format_gear(12, 12) == "12"
    assert format_gear(5, 0) == "5"


def test_reader_returns_none_when_mapping_absent(monkeypatch: pytest.MonkeyPatch) -> None:
    mmap_called = False

    def fake_open(access: int, inherit: bool, name: str) -> int:
        assert name == "Local\\SCSTelemetry"
        return 0

    def fake_mmap(*args: Any, **kwargs: Any) -> Any:
        nonlocal mmap_called
        mmap_called = True
        raise AssertionError("mmap.mmap must not be called when OpenFileMappingW returns 0")

    monkeypatch.setattr(ctypes.windll.kernel32, "OpenFileMappingW", fake_open)
    monkeypatch.setattr(mmap, "mmap", fake_mmap)

    reader = SCSTelemetryReader()
    assert reader.read() is None
    assert reader.is_open is False
    assert mmap_called is False
    reader.close()


def test_config_and_protocol_telemetry_helpers() -> None:
    cfg = BridgeConfig(enable_telemetry=True, telemetry_hz=15.0)
    assert cfg.enable_telemetry is True
    assert cfg.telemetry_hz == 15.0

    with pytest.raises(ValueError, match="telemetry_hz"):
        BridgeConfig(telemetry_hz=-1.0)
    with pytest.raises(ValueError, match="telemetry_hz"):
        BridgeConfig(telemetry_hz=float("nan"))

    args = build_arg_parser().parse_args(["--no-telemetry"])
    assert args.no_telemetry is True

    status = json.loads(
        build_status(
            connected=True,
            gamepad_ready=True,
            gamepad_backend="dry-run",
            keyboard_backend="dry-run",
            dry_run=True,
            watchdog_ms=1500,
            message="ok",
            client_count=1,
            telemetry_active=True,
        )
    )
    assert status["telemetry_active"] is True

    telem = json.loads(build_telemetry({"speed_kmh": 72.5}))
    assert telem == {"type": "telemetry", "speed_kmh": 72.5}


class _FakeTelemetryReader:
    def __init__(self, snapshots: list[TelemetrySnapshot | None]) -> None:
        self._snapshots = list(snapshots)
        self._idx = 0
        self.closed = False

    @property
    def is_open(self) -> bool:
        return not self.closed

    def read(self) -> TelemetrySnapshot | None:
        if not self._snapshots:
            return None
        val = self._snapshots[min(self._idx, len(self._snapshots) - 1)]
        self._idx += 1
        return val

    def close(self) -> None:
        self.closed = True


def test_server_broadcasts_telemetry_diff_only() -> None:
    buf1 = _build_realistic_buffer()
    snap1 = parse_scs_telemetry_buffer(buf1)

    buf2 = _build_realistic_buffer()
    _pack_f32(buf2, OFF_SPEED, 25.0)  # 90.0 km/h
    snap2 = parse_scs_telemetry_buffer(buf2)

    # Same snap1 twice -> server must skip the duplicate and only push snap2 next.
    fake_reader = _FakeTelemetryReader([snap1, snap1, snap2, snap2])

    async def run() -> None:
        cfg = BridgeConfig(
            host="127.0.0.1",
            port=0,
            watchdog_ms=0,
            steer_smoothing_rate=0.0,
            pedal_smoothing_rate=0.0,
            dry_run=True,
            enable_discovery=False,
            enable_adb_reverse=False,
            enable_telemetry=True,
            telemetry_hz=50.0,
        )
        server = ETS2BridgeServer(
            cfg,
            gamepad=DryRunGamepadAdapter(),
            keyboard=DryRunKeyboardAdapter(),
            telemetry_reader=fake_reader,
        )
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                status = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert status["type"] == "status"

                msg1 = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert msg1["type"] == "telemetry"
                assert msg1["speed_kmh"] == 81.0

                msg2 = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert msg2["type"] == "telemetry"
                assert msg2["speed_kmh"] == 90.0
                assert server.latest_telemetry is not None
                assert server.latest_telemetry.speed_kmh == 90.0

                # No further duplicate packet should arrive while snap2 repeats.
                with pytest.raises(asyncio.TimeoutError):
                    await asyncio.wait_for(ws.recv(), timeout=0.12)
        finally:
            await server.stop()

        assert server.latest_telemetry is None
        assert fake_reader.closed is True

    asyncio.run(run())
