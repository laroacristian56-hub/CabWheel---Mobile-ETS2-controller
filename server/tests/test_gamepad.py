"""Unit tests for ViGEmGamepadAdapter quantized change-detection."""

from __future__ import annotations

import sys
import types
from dataclasses import dataclass, field

import pytest

from ets2_bridge.gamepad import ViGEmGamepadAdapter


@dataclass
class _FakeVX360Gamepad:
    left_joy_calls: list[tuple[float, float]] = field(default_factory=list)
    right_joy_calls: list[tuple[float, float]] = field(default_factory=list)
    left_trig_calls: list[float] = field(default_factory=list)
    right_trig_calls: list[float] = field(default_factory=list)
    update_count: int = 0
    fail_next_update: bool = False

    def left_joystick_float(self, x_value_float: float, y_value_float: float) -> None:
        self.left_joy_calls.append((x_value_float, y_value_float))

    def right_joystick_float(self, x_value_float: float, y_value_float: float) -> None:
        self.right_joy_calls.append((x_value_float, y_value_float))

    def left_trigger_float(self, value_float: float) -> None:
        self.left_trig_calls.append(value_float)

    def right_trigger_float(self, value_float: float) -> None:
        self.right_trig_calls.append(value_float)

    def update(self) -> None:
        if self.fail_next_update:
            self.fail_next_update = False
            raise RuntimeError("transient ViGEmBus error")
        self.update_count += 1


def _make_adapter(monkeypatch: pytest.MonkeyPatch) -> tuple[ViGEmGamepadAdapter, _FakeVX360Gamepad]:
    fake_pad = _FakeVX360Gamepad()
    fake_vg = types.SimpleNamespace(VX360Gamepad=lambda: fake_pad)
    monkeypatch.setitem(sys.modules, "vgamepad", fake_vg)
    adapter = ViGEmGamepadAdapter()
    return adapter, fake_pad


def test_init_resets_and_skips_identical_neutral_heartbeat(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    adapter, pad = _make_adapter(monkeypatch)
    assert pad.update_count == 1
    assert adapter._last_quantized == (0, 0, 0, 0)

    # Identical neutral state and sub-LSB jitter round to (0, 0, 0, 0).
    adapter.apply_state(0.0, 0.0, 0.0, 0.0)
    adapter.apply_state(1e-6, 1e-4, 1e-4, -1e-6)
    assert pad.update_count == 1
    assert len(pad.left_joy_calls) == 1
    assert len(pad.right_trig_calls) == 1
    assert len(pad.left_trig_calls) == 1
    assert len(pad.right_joy_calls) == 1


def test_changed_axes_call_update_and_duplicates_skip(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    adapter, pad = _make_adapter(monkeypatch)
    assert pad.update_count == 1

    # Change steer.
    adapter.apply_state(0.25, 0.0, 0.0, 0.0)
    assert pad.update_count == 2
    assert pad.left_joy_calls[-1] == (0.25, 0.0)

    # Duplicate heartbeat (exact and sub-LSB identical) should skip update().
    adapter.apply_state(0.25, 0.0, 0.0, 0.0)
    adapter.apply_state(0.25 + 1e-6, 0.0, 0.0, 0.0)
    assert pad.update_count == 2

    # Change gas.
    adapter.apply_state(0.25, 0.5, 0.0, 0.0)
    assert pad.update_count == 3
    assert pad.right_trig_calls[-1] == 0.5

    # Change brake.
    adapter.apply_state(0.25, 0.5, 0.4, 0.0)
    assert pad.update_count == 4
    assert pad.left_trig_calls[-1] == 0.4

    # Change clutch.
    adapter.apply_state(0.25, 0.5, 0.4, 0.75)
    assert pad.update_count == 5
    assert pad.right_joy_calls[-1] == (0.0, 0.75)

    # Repeat full non-zero state -> skipped.
    adapter.apply_state(0.25, 0.5, 0.4, 0.75)
    assert pad.update_count == 5


def test_reset_always_sends_neutral(monkeypatch: pytest.MonkeyPatch) -> None:
    adapter, pad = _make_adapter(monkeypatch)
    assert pad.update_count == 1

    # Reset while already neutral still sends neutral and updates.
    adapter.reset()
    assert pad.update_count == 2
    assert adapter._last_quantized == (0, 0, 0, 0)
    assert pad.left_joy_calls[-1] == (0.0, 0.0)
    assert pad.right_trig_calls[-1] == 0.0
    assert pad.left_trig_calls[-1] == 0.0
    assert pad.right_joy_calls[-1] == (0.0, 0.0)

    # Move off neutral, then reset -> sends neutral and caches (0, 0, 0, 0).
    adapter.apply_state(-0.8, 0.9, 0.1, 0.6)
    assert pad.update_count == 3
    adapter.reset()
    assert pad.update_count == 4
    assert adapter._last_quantized == (0, 0, 0, 0)
    assert pad.left_joy_calls[-1] == (0.0, 0.0)
    assert pad.right_trig_calls[-1] == 0.0
    assert pad.left_trig_calls[-1] == 0.0
    assert pad.right_joy_calls[-1] == (0.0, 0.0)

    # Subsequent neutral apply_state skips update because reset cached neutral.
    adapter.apply_state(0.0, 0.0, 0.0, 0.0)
    assert pad.update_count == 4


def test_close_and_update_error_handling(monkeypatch: pytest.MonkeyPatch) -> None:
    adapter, pad = _make_adapter(monkeypatch)
    assert pad.update_count == 1

    # Transient update failure must not cache the failed quantized state.
    pad.fail_next_update = True
    with pytest.raises(RuntimeError, match="transient ViGEmBus error"):
        adapter.apply_state(0.5, 0.5, 0.0, 0.0)
    assert adapter._last_quantized == (0, 0, 0, 0)

    # Retrying the same state should now call update().
    adapter.apply_state(0.5, 0.5, 0.0, 0.0)
    assert pad.update_count == 2

    # Close resets once and prevents further updates.
    adapter.close()
    assert pad.update_count == 3
    adapter.apply_state(0.1, 0.2, 0.3, 0.4)
    adapter.reset()
    assert pad.update_count == 3
