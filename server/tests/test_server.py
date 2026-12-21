"""End-to-end async WebSocket integration tests for ETS2BridgeServer."""

from __future__ import annotations

import asyncio
import json

import pytest
from websockets.asyncio.client import connect

from ets2_bridge.config import BridgeConfig
from ets2_bridge.gamepad import DryRunGamepadAdapter, GamepadState, ViGEmGamepadAdapter
from ets2_bridge.keyboard import DryRunKeyboardAdapter
from ets2_bridge.server import ETS2BridgeServer, build_arg_parser


class _RecordingGamepadAdapter(DryRunGamepadAdapter):
    def __init__(self) -> None:
        super().__init__()
        self.history: list[GamepadState] = []

    def apply_state(
        self, steer: float, gas: float, brake: float, clutch: float = 0.0, camera: float = 0.0
    ) -> None:
        super().apply_state(steer, gas, brake, clutch, camera)
        self.history.append(self.last_state)


def _make_server(
    watchdog_ms: int = 1500,
    steer_smoothing_rate: float = 0.0,
    pedal_smoothing_rate: float = 0.0,
) -> tuple[ETS2BridgeServer, DryRunGamepadAdapter, DryRunKeyboardAdapter]:
    gp = DryRunGamepadAdapter()
    kb = DryRunKeyboardAdapter()
    cfg = BridgeConfig(
        host="127.0.0.1",
        port=0,
        watchdog_ms=watchdog_ms,
        steer_smoothing_rate=steer_smoothing_rate,
        pedal_smoothing_rate=pedal_smoothing_rate,
        dry_run=True,
        enable_discovery=False,
        enable_adb_reverse=False,
        enable_telemetry=False,
    )
    server = ETS2BridgeServer(cfg, gamepad=gp, keyboard=kb)
    return server, gp, kb


def test_hello_state_btn_ping_and_disconnect_failsafe() -> None:
    async def run() -> None:
        server, gp, kb = _make_server(watchdog_ms=1000)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                # Initial status pushed on connect
                initial = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert initial["type"] == "status"
                assert initial["connected"] is True
                assert initial["gamepad_ready"] is False
                assert initial["dry_run"] is True
                assert initial["gamepad_backend"] == "dry-run"
                assert initial["keyboard_backend"] == "dry-run"
                assert initial["client_count"] == 1

                # Hello handshake reply
                await ws.send(
                    json.dumps(
                        {
                            "type": "hello",
                            "client": "ets2-apk",
                            "version": "1.0.0",
                            "mode": "gyro",
                        }
                    )
                )
                hello_reply = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert hello_reply["type"] == "status"
                assert hello_reply["connected"] is True
                assert hello_reply["client_count"] == 1

                # Ping -> pong
                await ws.send(json.dumps({"type": "ping", "t": 12345}))
                pong = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert pong["type"] == "pong"
                assert pong["t"] == 12345
                assert isinstance(pong["server_time"], int)

                # Invalid message yields structured error without dropping connection
                await ws.send("{bad json")
                err = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert err["type"] == "error"
                assert err["code"] == "invalid_json"

                # State clamping
                await ws.send(
                    json.dumps({"type": "state", "steer": 1.75, "gas": 0.8, "brake": -0.5, "seq": 7})
                )
                # Button press (hold horn + tap blinker left open to test disconnect release)
                await ws.send(json.dumps({"type": "btn", "action": "horn", "pressed": True}))
                await ws.send(json.dumps({"type": "btn", "action": "left_blinker", "pressed": True}))
                await asyncio.sleep(0.05)

                assert gp.last_state == GamepadState(steer=1.0, gas=0.8, brake=0.0)
                assert kb.currently_held == {"n", "["}

            # After client disconnects, failsafe MUST reset axes and release held keys
            await asyncio.sleep(0.08)
            assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0)
            assert kb.currently_held == set()
            assert server.client_count == 0
        finally:
            await server.stop()

    asyncio.run(run())


def test_watchdog_resets_axes_and_keys_on_silence() -> None:
    async def run() -> None:
        server, gp, kb = _make_server(watchdog_ms=150)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                initial = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
                assert initial["type"] == "status"

                await ws.send(json.dumps({"type": "state", "steer": -0.6, "gas": 0.9, "brake": 0.0}))
                await ws.send(json.dumps({"type": "btn", "action": "horn", "pressed": True}))
                await asyncio.sleep(0.04)

                assert gp.last_state == GamepadState(steer=-0.6, gas=0.9, brake=0.0)
                assert kb.currently_held == {"n"}

                # Stay silent past watchdog_ms; expect watchdog_reset notification & reset
                notice = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.5))
                assert notice["type"] == "watchdog_reset"
                assert notice["watchdog_ms"] == 150
                assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0)
                assert kb.currently_held == set()
        finally:
            await server.stop()

    asyncio.run(run())


def test_new_client_replaces_stale_client_safely() -> None:
    async def run() -> None:
        server, gp, kb = _make_server(watchdog_ms=1000)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            ws1 = await connect(url)
            try:
                await asyncio.wait_for(ws1.recv(), timeout=2.0)  # status
                await ws1.send(json.dumps({"type": "state", "steer": 0.5, "gas": 1.0, "brake": 0.0}))
                await ws1.send(json.dumps({"type": "btn", "action": "horn", "pressed": True}))
                await asyncio.sleep(0.04)
                assert kb.currently_held == {"n"}

                ws2 = await connect(url)
                try:
                    status2 = json.loads(await asyncio.wait_for(ws2.recv(), timeout=2.0))
                    assert status2["type"] == "status"
                    # Previous client's held keys were released when replaced
                    assert kb.currently_held == set()

                    # New client drives; old client's cleanup must NOT reset ws2's state
                    await ws2.send(
                        json.dumps({"type": "state", "steer": -0.25, "gas": 0.4, "brake": 0.1})
                    )
                    await asyncio.sleep(0.08)
                    assert gp.last_state == GamepadState(steer=-0.25, gas=0.4, brake=0.1)
                finally:
                    await ws2.close()
            finally:
                await ws1.close()
        finally:
            await server.stop()

    asyncio.run(run())


def test_clutch_and_held_gear_reset_on_disconnect_and_watchdog() -> None:
    async def run() -> None:
        server, gp, kb = _make_server(watchdog_ms=150)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                await asyncio.wait_for(ws.recv(), timeout=2.0)  # status

                # Drive with clutch pressed and gear_3 held
                await ws.send(
                    json.dumps(
                        {
                            "type": "state",
                            "steer": 0.25,
                            "gas": 0.6,
                            "brake": 0.1,
                            "clutch": 1.4,
                        }
                    )
                )
                await ws.send(json.dumps({"type": "btn", "action": "gear_3", "pressed": True}))
                await ws.send(json.dumps({"type": "btn", "action": "shift_up", "pressed": True}))
                await asyncio.sleep(0.04)

                assert gp.last_state == GamepadState(steer=0.25, gas=0.6, brake=0.1, clutch=1.0)
                assert kb.currently_held == {"num3", "shift"}

                # Watchdog resets clutch to 0.0 and releases held gear key
                notice = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.5))
                assert notice["type"] == "watchdog_reset"
                assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0, clutch=0.0)
                assert kb.currently_held == set()

                # Press clutch and gear_r again, then disconnect
                await ws.send(
                    json.dumps(
                        {
                            "type": "state",
                            "steer": -0.3,
                            "gas": 0.2,
                            "brake": 0.0,
                            "clutch": 0.85,
                        }
                    )
                )
                await ws.send(json.dumps({"type": "btn", "action": "gear_r", "pressed": True}))
                await asyncio.sleep(0.04)
                assert gp.last_state == GamepadState(steer=-0.3, gas=0.2, brake=0.0, clutch=0.85)
                assert kb.currently_held == {"num0"}

            await asyncio.sleep(0.08)
            assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0, clutch=0.0)
            assert kb.currently_held == set()
        finally:
            await server.stop()

    asyncio.run(run())


def test_vigem_adapter_maps_clutch_to_right_stick_y(monkeypatch) -> None:
    import sys
    import types

    calls: list[tuple] = []

    class FakeVX360Gamepad:
        def left_joystick_float(self, *, x_value_float: float, y_value_float: float) -> None:
            calls.append(("left_joystick_float", x_value_float, y_value_float))

        def right_joystick_float(self, *, x_value_float: float, y_value_float: float) -> None:
            calls.append(("right_joystick_float", x_value_float, y_value_float))

        def right_trigger_float(self, *, value_float: float) -> None:
            calls.append(("right_trigger_float", value_float))

        def left_trigger_float(self, *, value_float: float) -> None:
            calls.append(("left_trigger_float", value_float))

        def update(self) -> None:
            calls.append(("update",))

    fake_vg = types.ModuleType("vgamepad")
    fake_vg.VX360Gamepad = FakeVX360Gamepad  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "vgamepad", fake_vg)

    adapter = ViGEmGamepadAdapter()
    calls.clear()

    adapter.apply_state(0.4, 0.7, 0.2, 0.9)
    assert calls == [
        ("left_joystick_float", 0.4, 0.0),
        ("right_trigger_float", 0.7),
        ("left_trigger_float", 0.2),
        ("right_joystick_float", 0.0, 0.9),
        ("update",),
    ]

    calls.clear()
    adapter.reset()
    assert calls == [
        ("left_joystick_float", 0.0, 0.0),
        ("right_trigger_float", 0.0),
        ("left_trigger_float", 0.0),
        ("right_joystick_float", 0.0, 0.0),
        ("update",),
    ]


def test_default_config_and_cli_watchdog_and_validation() -> None:
    cfg = BridgeConfig()
    assert cfg.watchdog_ms == 1500
    assert cfg.steer_smoothing_rate == 22.0
    assert cfg.pedal_smoothing_rate == 50.0

    args = build_arg_parser().parse_args([])
    assert args.watchdog_ms == 1500
    assert args.steer_smoothing == 22.0
    assert args.pedal_smoothing == 50.0

    with pytest.raises(ValueError):
        BridgeConfig(steer_smoothing_rate=-1.0)
    with pytest.raises(ValueError):
        BridgeConfig(pedal_smoothing_rate=-0.1)
    with pytest.raises(ValueError):
        BridgeConfig(steer_smoothing_rate=float("nan"))
    with pytest.raises(ValueError):
        BridgeConfig(pedal_smoothing_rate=float("inf"))


def test_smooth_interpolator_converges_without_overshoot_and_resets_immediately() -> None:
    async def run() -> None:
        gp = _RecordingGamepadAdapter()
        kb = DryRunKeyboardAdapter()
        cfg = BridgeConfig(
            host="127.0.0.1",
            port=0,
            watchdog_ms=250,
            steer_smoothing_rate=22.0,
            pedal_smoothing_rate=50.0,
            dry_run=True,
            enable_discovery=False,
            enable_adb_reverse=False,
            enable_telemetry=False,
        )
        server = ETS2BridgeServer(cfg, gamepad=gp, keyboard=kb)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                await asyncio.wait_for(ws.recv(), timeout=2.0)  # initial status

                # Step input should smoothly ramp without jumping straight to 1.0 or overshooting
                await ws.send(
                    json.dumps({"type": "state", "steer": 1.0, "gas": 1.0, "brake": 0.0, "clutch": 0.0})
                )
                await asyncio.sleep(0.03)
                assert 0.0 < gp.last_state.steer < 0.99
                assert 0.0 < gp.last_state.gas <= 1.0

                # Keep connection alive past watchdog while letting smoothing converge
                for _ in range(9):
                    await asyncio.sleep(0.05)
                    await ws.send(json.dumps({"type": "ping", "t": 1}))

                assert len(gp.history) >= 5
                steers = [s.steer for s in gp.history]
                gases = [s.gas for s in gp.history]
                # Monotonically non-decreasing and zero overshoot
                assert all(0.0 <= v <= 1.0 for v in steers)
                assert all(0.0 <= v <= 1.0 for v in gases)
                assert all(a <= b for a, b in zip(steers, steers[1:]))
                assert all(a <= b for a, b in zip(gases, gases[1:]))
                # Snapped cleanly to exact target
                assert gp.last_state == GamepadState(steer=1.0, gas=1.0, brake=0.0, clutch=0.0)

                # Pedal converges faster than steering (rate 50 vs 22)
                gp.history.clear()
                await ws.send(
                    json.dumps({"type": "state", "steer": 0.0, "gas": 0.0, "brake": 1.0, "clutch": 0.0})
                )
                await asyncio.sleep(0.04)
                assert 0.0 < gp.last_state.steer < 1.0
                assert gp.last_state.brake > (1.0 - gp.last_state.steer)

                # Watchdog failsafe must reset immediately without smoothing lag or drift back
                notice = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.5))
                while notice["type"] == "pong":
                    notice = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.5))
                assert notice["type"] == "watchdog_reset"
                assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0, clutch=0.0)
                assert server._target_axes == (0.0, 0.0, 0.0, 0.0, 0.0)
                assert server._current_axes == (0.0, 0.0, 0.0, 0.0, 0.0)
                resets_after_wd = gp.reset_count
                updates_after_wd = gp.update_count
                await asyncio.sleep(0.06)
                assert gp.last_state == GamepadState(steer=0.0, gas=0.0, brake=0.0, clutch=0.0)
                assert gp.update_count == updates_after_wd
                assert gp.reset_count == resets_after_wd
        finally:
            await server.stop()

    asyncio.run(run())


def test_start_failure_closes_gamepad_to_prevent_leaks() -> None:
    async def run() -> None:
        server1, _, _ = _make_server(watchdog_ms=0)
        await server1.start()
        try:
            gp2 = DryRunGamepadAdapter()
            kb2 = DryRunKeyboardAdapter()
            cfg2 = BridgeConfig(
                host="127.0.0.1",
                port=server1.port,  # Force bind collision
                watchdog_ms=0,
                dry_run=True,
                enable_discovery=False,
                enable_adb_reverse=False,
                enable_telemetry=False,
            )
            server2 = ETS2BridgeServer(cfg2, gamepad=gp2, keyboard=kb2)
            with pytest.raises(OSError):
                await server2.start()
            assert gp2.closed is True
        finally:
            await server1.stop()

    asyncio.run(run())


def test_tap_action_holds_minimum_duration_while_hold_releases_immediately() -> None:
    async def run() -> None:
        server, _, kb = _make_server(watchdog_ms=0)
        await server.start()
        try:
            url = f"ws://127.0.0.1:{server.port}"
            async with connect(url) as ws:
                await asyncio.wait_for(ws.recv(), timeout=2.0)  # status

                # Ultra-fast tap on 'engine' must stay held >= ~55ms
                await ws.send(json.dumps({"type": "btn", "action": "engine", "pressed": True}))
                await ws.send(json.dumps({"type": "btn", "action": "engine", "pressed": False}))
                await asyncio.sleep(0.015)
                assert "e" in kb.currently_held
                assert server.last_button_event is not None
                assert server.last_button_event[0] == "engine"
                assert server.last_button_event[1] == "e"

                # Wait past minimum tap hold window -> released automatically
                await asyncio.sleep(0.08)
                assert "e" not in kb.currently_held

                # Hold action ('horn') releases immediately without delay
                await ws.send(json.dumps({"type": "btn", "action": "horn", "pressed": True}))
                await asyncio.sleep(0.015)
                assert "n" in kb.currently_held
                await ws.send(json.dumps({"type": "btn", "action": "horn", "pressed": False}))
                await asyncio.sleep(0.015)
                assert "n" not in kb.currently_held

                # Failsafe reset cancels pending delayed tap releases immediately
                await ws.send(json.dumps({"type": "btn", "action": "shift_up", "pressed": True}))
                await ws.send(json.dumps({"type": "btn", "action": "shift_up", "pressed": False}))
                await asyncio.sleep(0.01)
                assert "shift" in kb.currently_held
                server._failsafe_reset("test")
                assert "shift" not in kb.currently_held
                assert len(server._pending_releases) == 0
        finally:
            await server.stop()

    asyncio.run(run())
