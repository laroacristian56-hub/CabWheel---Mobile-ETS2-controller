"""Unit tests for the JSON wire protocol parser and builders."""

from __future__ import annotations

import json
import math

import pytest

from ets2_bridge.hotkeys import ACTION_NAMES
from ets2_bridge.protocol import (
    ButtonMessage,
    HelloMessage,
    PingMessage,
    ProtocolError,
    StateMessage,
    build_error,
    build_pong,
    build_status,
    build_watchdog_reset,
    parse_message,
)


def test_parse_state_valid_and_clamps() -> None:
    msg = parse_message(
        json.dumps({"type": "state", "steer": -1.8, "gas": 2.5, "brake": -0.3, "seq": 42})
    )
    assert msg == StateMessage(steer=-1.0, gas=1.0, brake=0.0, clutch=0.0, seq=42)


def test_parse_state_clutch_optional_none_and_clamped() -> None:
    msg_default = parse_message(
        json.dumps({"type": "state", "steer": 0.1, "gas": 0.2, "brake": 0.3})
    )
    assert msg_default == StateMessage(steer=0.1, gas=0.2, brake=0.3, clutch=0.0, seq=None)

    msg_none = parse_message(
        json.dumps({"type": "state", "steer": 0.1, "gas": 0.2, "brake": 0.3, "clutch": None})
    )
    assert msg_none == StateMessage(steer=0.1, gas=0.2, brake=0.3, clutch=0.0, seq=None)

    msg_val = parse_message(
        json.dumps({"type": "state", "steer": 0.0, "gas": 0.0, "brake": 0.0, "clutch": 0.75})
    )
    assert msg_val == StateMessage(steer=0.0, gas=0.0, brake=0.0, clutch=0.75, seq=None)

    msg_high = parse_message(
        json.dumps({"type": "state", "steer": 0.0, "gas": 0.0, "brake": 0.0, "clutch": 1.9})
    )
    assert msg_high == StateMessage(steer=0.0, gas=0.0, brake=0.0, clutch=1.0, seq=None)

    msg_low = parse_message(
        json.dumps({"type": "state", "steer": 0.0, "gas": 0.0, "brake": 0.0, "clutch": -0.4})
    )
    assert msg_low == StateMessage(steer=0.0, gas=0.0, brake=0.0, clutch=0.0, seq=None)


def test_parse_state_accepts_utf8_bytes_and_ints() -> None:
    msg = parse_message(b'{"type":"state","steer":0,"gas":1,"brake":0}')
    assert msg == StateMessage(steer=0.0, gas=1.0, brake=0.0, clutch=0.0, seq=None)


@pytest.mark.parametrize(
    "payload",
    [
        '{"type":"state","steer":NaN,"gas":0.0,"brake":0.0}',
        '{"type":"state","steer":Infinity,"gas":0.0,"brake":0.0}',
        '{"type":"state","steer":-Infinity,"gas":0.0,"brake":0.0}',
        '{"type":"state","steer":true,"gas":0.0,"brake":0.0}',
        '{"type":"state","steer":0.0,"gas":false,"brake":0.0}',
        '{"type":"state","steer":"0.5","gas":0.0,"brake":0.0}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"clutch":NaN}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"clutch":Infinity}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"clutch":true}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"clutch":"0.5"}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"seq":true}',
        '{"type":"state","steer":0.0,"gas":0.0,"brake":0.0,"seq":1.5}',
        '{"type":"state","steer":0.0,"gas":0.0}',
    ],
)
def test_parse_state_rejects_bad_values(payload: str) -> None:
    with pytest.raises(ProtocolError):
        parse_message(payload)


def test_parse_btn_all_valid_actions() -> None:
    assert len(ACTION_NAMES) == 33
    for action in sorted(ACTION_NAMES):
        msg = parse_message(json.dumps({"type": "btn", "action": action, "pressed": True}))
        assert msg == ButtonMessage(action=action, pressed=True)
        msg_up = parse_message(json.dumps({"type": "btn", "action": action, "pressed": False}))
        assert msg_up == ButtonMessage(action=action, pressed=False)


@pytest.mark.parametrize(
    "payload",
    [
        '{"type":"btn","action":"unknown_btn","pressed":true}',
        '{"type":"btn","action":"horn","pressed":1}',
        '{"type":"btn","action":"horn","pressed":"true"}',
        '{"type":"btn","action":123,"pressed":true}',
    ],
)
def test_parse_btn_rejects_invalid(payload: str) -> None:
    with pytest.raises(ProtocolError):
        parse_message(payload)


def test_parse_ping_and_build_pong() -> None:
    msg = parse_message('{"type":"ping","t":12345.5}')
    assert msg == PingMessage(t=12345.5)

    pong = json.loads(build_pong(msg.t, server_time_ms=999999))
    assert pong == {"type": "pong", "t": 12345.5, "server_time": 999999}


def test_parse_ping_rejects_nan_and_bool() -> None:
    with pytest.raises(ProtocolError):
        parse_message('{"type":"ping","t":true}')
    with pytest.raises(ProtocolError):
        parse_message(f'{{"type":"ping","t":{math.nan}}}')


def test_parse_hello_defaults_and_fields() -> None:
    msg = parse_message('{"type":"hello"}')
    assert msg == HelloMessage(client="unknown", version="unknown", mode="unknown")

    msg2 = parse_message(
        '{"type":"hello","client":"android-apk","version":"1.0.0","mode":"gyro"}'
    )
    assert msg2 == HelloMessage(client="android-apk", version="1.0.0", mode="gyro")


def test_parse_malformed_json_and_root() -> None:
    for bad in ("{not json", "[]", '"hello"', "123", "{}"):
        with pytest.raises(ProtocolError):
            parse_message(bad)


def test_outbound_builders() -> None:
    status = json.loads(
        build_status(
            connected=True,
            gamepad_ready=False,
            gamepad_backend="dry-run",
            keyboard_backend="dry-run",
            dry_run=True,
            watchdog_ms=500,
            message="ok",
            client_count=1,
        )
    )
    assert status["type"] == "status"
    assert status["connected"] is True
    assert status["gamepad_ready"] is False
    assert status["dry_run"] is True
    assert status["watchdog_ms"] == 500
    assert status["client_count"] == 1

    err = json.loads(build_error("bad", "nope"))
    assert err == {"type": "error", "code": "bad", "message": "nope"}

    wd = json.loads(build_watchdog_reset(500))
    assert wd["type"] == "watchdog_reset"
    assert wd["watchdog_ms"] == 500
