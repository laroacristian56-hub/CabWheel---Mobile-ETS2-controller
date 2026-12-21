"""Async WebSocket-to-ViGEmBus/Keyboard bridge server for ETS2."""

from __future__ import annotations

import argparse
import asyncio
import logging
import math
import signal
import sys
import time
from typing import Any

from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.exceptions import ConnectionClosed

from .config import BridgeConfig
from .gamepad import GamepadAdapter, GamepadUnavailableError, create_gamepad_adapter
from .hotkeys import HOTKEYS, HotkeyController
from .keyboard import KeyboardAdapter, KeyboardUnavailableError, create_keyboard_adapter
from .network import (
    AdbResult,
    DiscoveryResponder,
    InterfaceInfo,
    get_local_interfaces,
    setup_adb_reverse,
)
from .protocol import (
    ButtonMessage,
    HelloMessage,
    PingMessage,
    ProtocolError,
    StateMessage,
    build_error,
    build_pong,
    build_status,
    build_telemetry,
    build_watchdog_reset,
    parse_message,
)
from .telemetry import SCSTelemetryReader, TelemetrySnapshot

logger = logging.getLogger(__name__)

_SMOOTH_INTERVAL_S = 0.008  # ~125 Hz axis interpolation while connected
_SMOOTH_SNAP_EPSILON = 0.0005
_MIN_TAP_HOLD_S = 0.055  # Keep tap keys down >=55ms so ETS2 never misses fast taps
_NEUTRAL_AXES: tuple[float, float, float, float, float] = (0.0, 0.0, 0.0, 0.0, 0.0)


def _step_axis(current: float, target: float, rate: float, dt: float) -> float:
    """Step ``current`` toward ``target`` using dt-independent exponential smoothing."""
    diff = target - current
    if abs(diff) < _SMOOTH_SNAP_EPSILON or rate == 0.0:
        return target
    alpha = 1.0 - math.exp(-rate * dt)
    nxt = current + diff * alpha
    if abs(target - nxt) < _SMOOTH_SNAP_EPSILON:
        return target
    return nxt


class ETS2BridgeServer:
    """Async WebSocket server bridging phone inputs to ETS2 on Windows."""

    def __init__(
        self,
        config: BridgeConfig,
        *,
        gamepad: GamepadAdapter | None = None,
        keyboard: KeyboardAdapter | None = None,
        telemetry_reader: Any | None = None,
    ) -> None:
        self.config = config
        self.gamepad: GamepadAdapter = (
            gamepad
            if gamepad is not None
            else create_gamepad_adapter(
                dry_run=config.dry_run,
                allow_dry_run=config.allow_dry_run,
            )
        )
        self.keyboard: KeyboardAdapter = (
            keyboard
            if keyboard is not None
            else create_keyboard_adapter(
                enabled=config.enable_keyboard,
                dry_run=self.gamepad.dry_run,
            )
        )
        self.hotkeys = HotkeyController(self.keyboard)
        self.telemetry_reader: Any | None = (
            telemetry_reader
            if telemetry_reader is not None
            else (SCSTelemetryReader() if config.enable_telemetry else None)
        )

        self._server: Server | None = None
        self._discovery: DiscoveryResponder | None = None
        self._port: int = config.port
        self._active_ws: ServerConnection | None = None
        self._last_activity: float = 0.0
        self._watchdog_tripped: bool = False
        self._telemetry_active: bool = False
        self._latest_telemetry: TelemetrySnapshot | None = None
        self._adb_results: list[AdbResult] = []
        self._interfaces: list[InterfaceInfo] = []
        self._closed: bool = False
        self._connection_lock = asyncio.Lock()
        self._target_axes: tuple[float, float, float, float, float] = _NEUTRAL_AXES
        self._current_axes: tuple[float, float, float, float, float] = _NEUTRAL_AXES
        self._tap_press_times: dict[str, float] = {}
        self._pending_releases: dict[str, asyncio.TimerHandle] = {}
        self._last_button_event: tuple[str, str, float] | None = None

    @property
    def port(self) -> int:
        """Actual bound WebSocket port (useful when started with ``port=0``)."""
        return self._port

    @property
    def client_count(self) -> int:
        return 1 if self._active_ws is not None else 0

    @property
    def latest_telemetry(self) -> TelemetrySnapshot | None:
        """Most recent telemetry snapshot cached by the background loop."""
        return self._latest_telemetry

    @property
    def last_button_event(self) -> tuple[str, str, float] | None:
        """Most recent dispatched button press as ``(action, key, monotonic_ts)``."""
        return self._last_button_event

    @property
    def keyboard_blocked(self) -> bool:
        """True if the most recent keyboard injection was blocked/failed (e.g. UIPI)."""
        return bool(getattr(self.keyboard, "last_send_failed", False))

    def _status_payload(self, *, connected: bool, message: str | None = None) -> str:
        return build_status(
            connected=connected,
            gamepad_ready=self.gamepad.ready,
            gamepad_backend=self.gamepad.backend_name,
            keyboard_backend=self.keyboard.backend_name,
            dry_run=self.gamepad.dry_run,
            watchdog_ms=self.config.watchdog_ms,
            message=message if message is not None else self.gamepad.status_message,
            client_count=self.client_count,
            telemetry_active=self._telemetry_active,
        )

    def _cancel_pending_releases(self) -> None:
        for handle in self._pending_releases.values():
            try:
                handle.cancel()
            except Exception:
                pass
        self._pending_releases.clear()
        self._tap_press_times.clear()

    def _release_tap_action(self, action: str) -> None:
        self._pending_releases.pop(action, None)
        self._tap_press_times.pop(action, None)
        self.hotkeys.handle_button(action, False)

    def _dispatch_button(self, action: str, pressed: bool) -> bool:
        """Dispatch button events with a minimum hold window for ``tap`` actions."""
        spec = HOTKEYS.get(action)
        if spec is None:
            return self.hotkeys.handle_button(action, pressed)

        if pressed:
            pending = self._pending_releases.pop(action, None)
            if pending is not None:
                pending.cancel()
            dispatched = self.hotkeys.handle_button(action, True)
            if spec.mode == "tap" and dispatched:
                self._tap_press_times[action] = time.monotonic()
            if dispatched:
                self._last_button_event = (action, spec.key, time.monotonic())
            return dispatched

        # Release path
        if spec.mode == "tap":
            press_t = self._tap_press_times.get(action)
            if press_t is not None:
                remaining = _MIN_TAP_HOLD_S - (time.monotonic() - press_t)
                if remaining > 0.002:
                    if action not in self._pending_releases:
                        loop = asyncio.get_running_loop()
                        self._pending_releases[action] = loop.call_later(
                            remaining, self._release_tap_action, action
                        )
                    return False
                self._tap_press_times.pop(action, None)
            pending = self._pending_releases.pop(action, None)
            if pending is not None:
                pending.cancel()

        return self.hotkeys.handle_button(action, False)

    def _failsafe_reset(self, reason: str) -> None:
        """Reset all analog axes to neutral and release every held hotkey."""
        self._cancel_pending_releases()
        self._target_axes = _NEUTRAL_AXES
        self._current_axes = _NEUTRAL_AXES
        released = self.hotkeys.release_all()
        try:
            self.gamepad.reset()
        except Exception:
            logger.exception("Failed to reset gamepad during failsafe (%s)", reason)
        if released:
            logger.info("Failsafe (%s): released held keys %s", reason, released)
        else:
            logger.debug("Failsafe (%s): axes reset to neutral", reason)

    async def start(self) -> None:
        """Start the WebSocket server and optional offline discovery / ADB reverse."""
        if self._server is not None:
            return

        self._interfaces = get_local_interfaces()

        try:
            self._server = await serve(
                self._handle_client,
                self.config.host,
                self.config.port,
                ping_interval=20,
                ping_timeout=20,
                max_size=65536,
                compression=None,  # Lower latency for small real-time JSON packets
            )

            # Resolve actual bound port (supports port=0 in tests).
            sockets = getattr(self._server, "sockets", None) or []
            if sockets:
                sockname = sockets[0].getsockname()
                if sockname:
                    self._port = int(sockname[1])

            if self.config.enable_adb_reverse:
                self._adb_results = await asyncio.to_thread(setup_adb_reverse, self._port)

            if self.config.enable_discovery:
                self._discovery = DiscoveryResponder(
                    ws_port=self._port,
                    discovery_port=self.config.discovery_port,
                    host=self.config.host,
                )
                await self._discovery.start()
        except Exception:
            await self.stop()
            raise

    async def stop(self) -> None:
        """Gracefully close active clients, discovery, server, and reset controls."""
        if self._closed:
            return
        self._closed = True

        if self._discovery is not None:
            self._discovery.stop()
            self._discovery = None

        active = self._active_ws
        if active is not None:
            try:
                await active.close(code=1001, reason="Server shutting down")
            except Exception:
                pass

        if self._server is not None:
            self._server.close()
            try:
                await self._server.wait_closed()
            except Exception:
                pass
            self._server = None

        self._failsafe_reset("server shutdown")
        if self.telemetry_reader is not None:
            try:
                self.telemetry_reader.close()
            except Exception:
                logger.exception("Failed to close telemetry reader")
        try:
            self.gamepad.close()
        except Exception:
            logger.exception("Failed to close gamepad backend")

    async def _send_safe(
        self,
        ws: ServerConnection,
        payload: str,
        *,
        timeout_s: float | None = None,
    ) -> bool:
        try:
            if timeout_s is not None:
                await asyncio.wait_for(ws.send(payload), timeout=timeout_s)
            else:
                await ws.send(payload)
            return True
        except ConnectionClosed:
            return False
        except asyncio.TimeoutError:
            logger.debug("Send timed out after %.2fs; dropping frame", timeout_s or 0.0)
            return False
        except Exception as exc:
            logger.debug("Send failed: %s", exc)
            return False

    async def _watchdog_loop(self, ws: ServerConnection) -> None:
        """Reset axes and keys if input goes silent past ``watchdog_ms``."""
        timeout_s = self.config.watchdog_ms / 1000.0
        poll_s = min(0.05, max(0.01, timeout_s / 4.0))

        while True:
            await asyncio.sleep(poll_s)
            if self._active_ws is not ws:
                return
            idle_s = time.monotonic() - self._last_activity
            if idle_s >= timeout_s and not self._watchdog_tripped:
                self._watchdog_tripped = True
                logger.warning(
                    "Watchdog triggered after %.0fms of silence; resetting controls.",
                    idle_s * 1000.0,
                )
                self._failsafe_reset("watchdog timeout")
                await self._send_safe(ws, build_watchdog_reset(self.config.watchdog_ms))

    async def _smooth_loop(self, ws: ServerConnection) -> None:
        """Smoothly interpolate analog axes at ~125 Hz while a client is connected."""
        steer_rate = self.config.steer_smoothing_rate
        pedal_rate = self.config.pedal_smoothing_rate
        last_t = time.monotonic()

        while True:
            await asyncio.sleep(_SMOOTH_INTERVAL_S)
            if self._active_ws is not ws:
                return

            now = time.monotonic()
            dt = min(0.05, max(0.0, now - last_t))
            last_t = now

            target = self._target_axes
            current = self._current_axes
            if current == target:
                continue

            nxt = (
                _step_axis(current[0], target[0], steer_rate, dt),
                _step_axis(current[1], target[1], pedal_rate, dt),
                _step_axis(current[2], target[2], pedal_rate, dt),
                _step_axis(current[3], target[3], pedal_rate, dt),
                _step_axis(current[4], target[4], steer_rate, dt),
            )
            if nxt != current:
                self._current_axes = nxt
                self.gamepad.apply_state(*nxt)

    async def _telemetry_loop(self, ws: ServerConnection) -> None:
        """Broadcast changed ETS2 telemetry snapshots while a client is connected."""
        reader = self.telemetry_reader
        if reader is None or self.config.telemetry_hz <= 0:
            return
        interval_s = 1.0 / self.config.telemetry_hz
        last_payload: dict[str, Any] | None = None

        while self._active_ws is ws:
            try:
                snap = reader.read()
            except Exception as exc:
                logger.debug("Telemetry reader error: %s", exc)
                snap = None

            if snap is not None:
                self._latest_telemetry = snap
                self._telemetry_active = bool(snap.active)
                payload = snap.to_dict()
                if payload != last_payload:
                    if await self._send_safe(ws, build_telemetry(payload), timeout_s=0.15):
                        last_payload = payload
            else:
                self._latest_telemetry = None
                self._telemetry_active = False
                last_payload = None

            await asyncio.sleep(interval_s)

    async def _handle_client(self, ws: ServerConnection) -> None:
        peer = getattr(ws, "remote_address", ("unknown", 0))
        peer_label = f"{peer[0]}:{peer[1]}" if isinstance(peer, tuple) else str(peer)

        async with self._connection_lock:
            previous = self._active_ws
            if previous is not None and previous is not ws:
                logger.info("Replacing previous controller connection with %s", peer_label)
                self._failsafe_reset("client replaced")
                try:
                    await previous.close(code=1012, reason="Replaced by newer controller")
                except Exception:
                    pass
            self._active_ws = ws
            self._last_activity = time.monotonic()
            self._watchdog_tripped = False

        logger.info("Controller connected: %s", peer_label)
        direct_passthrough = (
            self.config.steer_smoothing_rate == 0.0
            and self.config.pedal_smoothing_rate == 0.0
        )
        watchdog_task: asyncio.Task[None] | None = None
        if self.config.watchdog_ms > 0:
            watchdog_task = asyncio.create_task(self._watchdog_loop(ws))
        smooth_task: asyncio.Task[None] | None = None
        if not direct_passthrough:
            smooth_task = asyncio.create_task(self._smooth_loop(ws))
        telemetry_task: asyncio.Task[None] | None = None
        if (
            self.config.enable_telemetry
            and self.config.telemetry_hz > 0
            and self.telemetry_reader is not None
        ):
            telemetry_task = asyncio.create_task(self._telemetry_loop(ws))

        try:
            await self._send_safe(ws, self._status_payload(connected=True))

            async for raw_message in ws:
                try:
                    msg = parse_message(raw_message)
                except ProtocolError as exc:
                    logger.debug("Invalid packet from %s: [%s] %s", peer_label, exc.code, exc.message)
                    await self._send_safe(ws, build_error(exc.code, exc.message))
                    continue

                self._last_activity = time.monotonic()

                if isinstance(msg, StateMessage):
                    self._watchdog_tripped = False
                    axes = (msg.steer, msg.gas, msg.brake, msg.clutch, msg.camera)
                    self._target_axes = axes
                    if direct_passthrough:
                        self._current_axes = axes
                        self.gamepad.apply_state(*axes)
                elif isinstance(msg, ButtonMessage):
                    self._watchdog_tripped = False
                    dispatched = self._dispatch_button(msg.action, msg.pressed)
                    if self.config.verbose and dispatched:
                        logger.debug(
                            "BTN %s -> %s", msg.action, "DOWN" if msg.pressed else "UP"
                        )
                elif isinstance(msg, PingMessage):
                    await self._send_safe(ws, build_pong(msg.t))
                elif isinstance(msg, HelloMessage):
                    logger.info(
                        "Client hello from %s: client=%s version=%s mode=%s",
                        peer_label,
                        msg.client,
                        msg.version,
                        msg.mode,
                    )
                    await self._send_safe(ws, self._status_payload(connected=True))

        except ConnectionClosed:
            logger.info("Controller disconnected (%s): code=%s", peer_label, ws.close_code)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Unexpected error in client handler for %s", peer_label)
        finally:
            for task in (telemetry_task, smooth_task, watchdog_task):
                if task is not None:
                    task.cancel()
                    try:
                        await task
                    except (asyncio.CancelledError, Exception):
                        pass

            if self._active_ws is ws:
                self._failsafe_reset(f"disconnect {peer_label}")
                self._active_ws = None
                self._watchdog_tripped = False
                self._telemetry_active = False
                self._latest_telemetry = None

    def build_banner(self) -> str:
        """Render a clear offline startup banner listing all connection URLs."""
        mode_label = "DRY-RUN" if self.gamepad.dry_run else "LIVE"
        discovery_status = (
            f"UDP port {self._discovery.port}"
            if self._discovery is not None and self._discovery.running
            else "disabled"
        )
        watchdog_label = (
            f"{self.config.watchdog_ms}ms"
            if self.config.watchdog_ms > 0
            else "disabled"
        )
        smoothing_label = (
            "disabled (raw pass-through)"
            if self.config.steer_smoothing_rate == 0.0
            and self.config.pedal_smoothing_rate == 0.0
            else f"steer={self.config.steer_smoothing_rate:g}/s, pedals={self.config.pedal_smoothing_rate:g}/s (~125Hz)"
        )
        telemetry_label = (
            f"enabled ({self.config.telemetry_hz:g}Hz)"
            if self.config.enable_telemetry
            and self.config.telemetry_hz > 0
            and self.telemetry_reader is not None
            else "disabled"
        )

        lines = [
            "=" * 64,
            "  ETS2 Phone Controller — Windows PC Bridge",
            "=" * 64,
            f"  Mode       : {mode_label}",
            f"  Gamepad    : {self.gamepad.backend_name} "
            f"(ready={self.gamepad.ready})",
            f"  Keyboard   : {self.keyboard.backend_name}",
            f"  Listen     : {self.config.host}:{self._port}",
            f"  Watchdog   : {watchdog_label}",
            f"  Smoothing  : {smoothing_label}",
            f"  Telemetry  : {telemetry_label}",
            f"  Discovery  : {discovery_status}",
            "-" * 64,
            "  Connection URLs (100% offline local network):",
        ]

        wifi_ifaces = [i for i in self._interfaces if i.kind == "wifi"]
        usb_ifaces = [i for i in self._interfaces if i.kind == "usb_tether"]
        eth_ifaces = [i for i in self._interfaces if i.kind == "ethernet"]

        if wifi_ifaces:
            lines.append("  [Wi-Fi / LAN]")
            for iface in wifi_ifaces:
                lines.append(f"    ws://{iface.ip}:{self._port}   ({iface.name})")

        if usb_ifaces:
            lines.append("  [USB Tethering]")
            for iface in usb_ifaces:
                lines.append(f"    ws://{iface.ip}:{self._port}   ({iface.name})")

        if eth_ifaces:
            lines.append("  [Ethernet]")
            for iface in eth_ifaces:
                lines.append(f"    ws://{iface.ip}:{self._port}   ({iface.name})")

        if not (wifi_ifaces or usb_ifaces or eth_ifaces):
            lines.append("  [LAN]")
            lines.append(f"    (No LAN IPv4 detected — check ipconfig / Wi-Fi / USB tether)")

        lines.append("  [USB Cable (ADB reverse)]")
        lines.append(f"    ws://127.0.0.1:{self._port}")
        if self._adb_results:
            for res in self._adb_results:
                prefix = "OK" if res.ok else "INFO"
                lines.append(f"    ADB [{prefix}]: {res.message}")

        lines.append("-" * 64)
        lines.append(f"  Status: {self.gamepad.status_message}")
        lines.append("  Press Ctrl+C to stop (controls auto-reset on exit).")
        lines.append("=" * 64)
        return "\n".join(lines)

    async def serve_forever(self) -> None:
        """Start the server, print the banner, and run until interrupted."""
        await self.start()
        print(self.build_banner(), flush=True)

        stop_event = asyncio.Event()
        loop = asyncio.get_running_loop()

        def _request_stop() -> None:
            stop_event.set()

        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, _request_stop)
            except (NotImplementedError, RuntimeError):
                # Windows event loops don't always support add_signal_handler.
                pass

        try:
            await stop_event.wait()
        except (KeyboardInterrupt, asyncio.CancelledError):
            pass
        finally:
            await self.stop()


def build_arg_parser() -> argparse.ArgumentParser:
    """Create the CLI argument parser for ``server.py``."""
    parser = argparse.ArgumentParser(
        description="ETS2 Phone Controller Windows PC WebSocket Bridge",
    )
    parser.add_argument(
        "--host",
        default="0.0.0.0",
        help="Bind host address (default: 0.0.0.0)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8765,
        help="WebSocket listen port (default: 8765)",
    )
    parser.add_argument(
        "--usb",
        action="store_true",
        help="Attempt 'adb reverse tcp:<port> tcp:<port>' for connected Android devices",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run without ViGEmBus / pynput using in-memory mock adapters",
    )
    parser.add_argument(
        "--allow-dry-run",
        action="store_true",
        help="Automatically fall back to dry-run mode if ViGEmBus is missing",
    )
    parser.add_argument(
        "--watchdog-ms",
        type=int,
        default=1500,
        help="Idle failsafe timeout in ms (0 disables watchdog; default: 1500)",
    )
    parser.add_argument(
        "--steer-smoothing",
        type=float,
        default=22.0,
        help="Steering exponential smoothing rate per second (0 disables; default: 22.0)",
    )
    parser.add_argument(
        "--pedal-smoothing",
        type=float,
        default=50.0,
        help="Pedal/clutch exponential smoothing rate per second (0 disables; default: 50.0)",
    )
    parser.add_argument(
        "--no-discovery",
        action="store_true",
        help="Disable offline UDP auto-discovery responder (port 8766)",
    )
    parser.add_argument(
        "--discovery-port",
        type=int,
        default=8766,
        help="UDP discovery listener port (default: 8766)",
    )
    parser.add_argument(
        "--no-keyboard",
        action="store_true",
        help="Disable keyboard hotkey injection",
    )
    parser.add_argument(
        "--no-telemetry",
        action="store_true",
        help="Disable SCS shared-memory telemetry broadcasting",
    )
    parser.add_argument(
        "--verbose",
        "-v",
        action="store_true",
        help="Enable debug logging",
    )
    return parser


def _configure_logging(verbose: bool) -> None:
    level = logging.DEBUG if verbose else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )


def cli_main(argv: list[str] | None = None) -> int:
    """CLI entry point returning a process exit code."""
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    _configure_logging(args.verbose)

    config = BridgeConfig(
        host=args.host,
        port=args.port,
        watchdog_ms=args.watchdog_ms,
        steer_smoothing_rate=args.steer_smoothing,
        pedal_smoothing_rate=args.pedal_smoothing,
        dry_run=args.dry_run,
        allow_dry_run=args.allow_dry_run,
        enable_keyboard=not args.no_keyboard,
        enable_adb_reverse=args.usb,
        enable_discovery=not args.no_discovery,
        discovery_port=args.discovery_port,
        enable_telemetry=not args.no_telemetry,
        verbose=args.verbose,
    )

    try:
        server = ETS2BridgeServer(config)
    except (GamepadUnavailableError, KeyboardUnavailableError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    try:
        asyncio.run(server.serve_forever())
    except KeyboardInterrupt:
        return 0
    return 0
