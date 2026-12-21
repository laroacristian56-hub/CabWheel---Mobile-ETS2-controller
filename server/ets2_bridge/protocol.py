"""Typed JSON protocol parser, validator, and outbound message builders."""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass
from typing import Any, Union

from .hotkeys import ACTION_NAMES


class ProtocolError(ValueError):
    """Raised when an incoming WebSocket message violates the protocol."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class StateMessage:
    """Normalized analog driving state."""

    steer: float
    gas: float
    brake: float
    clutch: float = 0.0
    camera: float = 0.0
    seq: int | None = None


@dataclass(frozen=True, slots=True)
class ButtonMessage:
    """Discrete ETS2 hotkey button event."""

    action: str
    pressed: bool


@dataclass(frozen=True, slots=True)
class PingMessage:
    """Latency measurement ping packet."""

    t: float | int


@dataclass(frozen=True, slots=True)
class HelloMessage:
    """Client handshake / capability identification packet."""

    client: str = "unknown"
    version: str = "unknown"
    mode: str = "unknown"


IncomingMessage = Union[StateMessage, ButtonMessage, PingMessage, HelloMessage]


def _clamp(value: float, low: float, high: float) -> float:
    if value < low:
        return low
    if value > high:
        return high
    return value


def _parse_finite_number(raw: Any, field: str) -> float:
    # bool is a subclass of int in Python; reject explicitly.
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ProtocolError(
            "invalid_field_type",
            f"Field '{field}' must be a finite number, got {type(raw).__name__}.",
        )
    value = float(raw)
    if not math.isfinite(value):
        raise ProtocolError(
            "non_finite_value",
            f"Field '{field}' must be finite (no NaN/Infinity).",
        )
    return value


def _parse_optional_int(raw: Any, field: str) -> int | None:
    if raw is None:
        return None
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise ProtocolError(
            "invalid_field_type",
            f"Field '{field}' must be an integer, got {type(raw).__name__}.",
        )
    return raw


def _parse_optional_str(raw: Any, field: str, default: str = "unknown") -> str:
    if raw is None:
        return default
    if not isinstance(raw, str):
        raise ProtocolError(
            "invalid_field_type",
            f"Field '{field}' must be a string, got {type(raw).__name__}.",
        )
    return raw


def parse_message(raw: str | bytes) -> IncomingMessage:
    """Decode and validate an incoming JSON message string or bytes."""
    if isinstance(raw, bytes):
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ProtocolError("invalid_encoding", "Message must be valid UTF-8.") from exc
    elif isinstance(raw, str):
        text = raw
    else:
        raise ProtocolError(
            "invalid_message_type",
            f"Message must be text or UTF-8 bytes, got {type(raw).__name__}.",
        )

    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ProtocolError("invalid_json", f"Invalid JSON payload: {exc.msg}.") from exc

    if not isinstance(payload, dict):
        raise ProtocolError("invalid_payload", "Message JSON root must be an object.")

    msg_type = payload.get("type")
    if not isinstance(msg_type, str):
        raise ProtocolError("missing_type", "Message must include a string 'type' field.")

    if msg_type == "state":
        for required in ("steer", "gas", "brake"):
            if required not in payload:
                raise ProtocolError(
                    "missing_field", f"State message missing required field '{required}'."
                )
        steer = _clamp(_parse_finite_number(payload["steer"], "steer"), -1.0, 1.0)
        gas = _clamp(_parse_finite_number(payload["gas"], "gas"), 0.0, 1.0)
        brake = _clamp(_parse_finite_number(payload["brake"], "brake"), 0.0, 1.0)
        raw_clutch = payload.get("clutch")
        clutch = (
            0.0
            if raw_clutch is None
            else _clamp(_parse_finite_number(raw_clutch, "clutch"), 0.0, 1.0)
        )
        raw_camera = payload.get("camera")
        camera = (
            0.0
            if raw_camera is None
            else _clamp(_parse_finite_number(raw_camera, "camera"), -1.0, 1.0)
        )
        seq = _parse_optional_int(payload.get("seq"), "seq")
        return StateMessage(
            steer=steer,
            gas=gas,
            brake=brake,
            clutch=clutch,
            camera=camera,
            seq=seq,
        )

    if msg_type == "btn":
        action = payload.get("action")
        if not isinstance(action, str):
            raise ProtocolError(
                "invalid_field_type", "Button message 'action' must be a string."
            )
        if action not in ACTION_NAMES:
            raise ProtocolError(
                "unknown_action",
                f"Unknown button action '{action}'.",
            )
        pressed = payload.get("pressed")
        if not isinstance(pressed, bool):
            raise ProtocolError(
                "invalid_field_type",
                "Button message 'pressed' must be a boolean.",
            )
        return ButtonMessage(action=action, pressed=pressed)

    if msg_type == "ping":
        if "t" not in payload:
            raise ProtocolError("missing_field", "Ping message missing required field 't'.")
        t_raw = payload["t"]
        # Validate numeric & finite while preserving int/float representation.
        _parse_finite_number(t_raw, "t")
        return PingMessage(t=t_raw)

    if msg_type == "hello":
        return HelloMessage(
            client=_parse_optional_str(payload.get("client"), "client"),
            version=_parse_optional_str(payload.get("version"), "version"),
            mode=_parse_optional_str(payload.get("mode"), "mode"),
        )

    raise ProtocolError("unknown_type", f"Unknown message type '{msg_type}'.")


def build_pong(t: float | int, server_time_ms: int | None = None) -> str:
    """Build an outbound ``pong`` JSON packet."""
    ts = int(time.time() * 1000) if server_time_ms is None else server_time_ms
    return json.dumps({"type": "pong", "t": t, "server_time": ts})


def build_status(
    *,
    connected: bool,
    gamepad_ready: bool,
    gamepad_backend: str,
    keyboard_backend: str,
    dry_run: bool,
    watchdog_ms: int,
    message: str,
    client_count: int,
    telemetry_active: bool = False,
) -> str:
    """Build an outbound ``status`` JSON packet."""
    return json.dumps(
        {
            "type": "status",
            "connected": connected,
            "gamepad_ready": gamepad_ready,
            "gamepad_backend": gamepad_backend,
            "keyboard_backend": keyboard_backend,
            "dry_run": dry_run,
            "watchdog_ms": watchdog_ms,
            "message": message,
            "client_count": client_count,
            "telemetry_active": telemetry_active,
        }
    )


def build_telemetry(snapshot_dict: dict[str, Any]) -> str:
    """Build an outbound ``telemetry`` JSON packet."""
    if snapshot_dict.get("type") == "telemetry":
        return json.dumps(snapshot_dict)
    payload = dict(snapshot_dict)
    payload["type"] = "telemetry"
    return json.dumps(payload)


def build_error(code: str, message: str) -> str:
    """Build an outbound ``error`` JSON packet."""
    return json.dumps({"type": "error", "code": code, "message": message})


def build_watchdog_reset(watchdog_ms: int) -> str:
    """Build an outbound notification emitted when the safety watchdog trips."""
    return json.dumps(
        {
            "type": "watchdog_reset",
            "watchdog_ms": watchdog_ms,
            "message": f"No input received for {watchdog_ms}ms; controls reset to neutral.",
        }
    )
