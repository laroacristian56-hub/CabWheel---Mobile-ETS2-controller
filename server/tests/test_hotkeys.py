"""Unit tests for ETS2 hotkey mapping and held-key safety tracking."""

from __future__ import annotations

import pytest

from ets2_bridge.hotkeys import GEAR_ACTIONS, HOTKEYS, HotkeyController
from ets2_bridge.keyboard import (
    DryRunKeyboardAdapter,
    PynputKeyboardAdapter,
    Win32ScanCodeKeyboardAdapter,
)


def test_all_ets2_hotkeys() -> None:
    expected = {
        # Original 12 actions
        "left_blinker": ("[", "tap"),
        "right_blinker": ("]", "tap"),
        "hazards": ("f", "tap"),
        "lights": ("l", "tap"),
        "high_beam": ("k", "tap"),
        "wipers": ("p", "tap"),
        "engine": ("e", "tap"),
        "handbrake": ("space", "tap"),
        "cruise": ("c", "tap"),
        "horn": ("n", "hold"),
        "cam_in": ("1", "tap"),
        "cam_out": ("2", "tap"),
        # Sequential transmission & truck sim controls
        "shift_up": ("shift", "tap"),
        "shift_down": ("ctrl", "tap"),
        "engine_brake": ("b", "tap"),
        "retarder_up": (";", "tap"),
        "retarder_down": ("'", "tap"),
        "diff_lock": ("v", "tap"),
        "trailer_attach": ("t", "tap"),
        "beacon": ("o", "tap"),
        "axle_lift": ("u", "tap"),
        "cruise_res": ("r", "tap"),
        "mirror_toggle": ("f2", "tap"),
        # H-Shifter & Range/Splitter controls
        "gear_r": ("num0", "hold"),
        "gear_1": ("num1", "hold"),
        "gear_2": ("num2", "hold"),
        "gear_3": ("num3", "hold"),
        "gear_4": ("num4", "hold"),
        "gear_5": ("num5", "hold"),
        "gear_6": ("num6", "hold"),
        "range_toggle": ("num7", "tap"),
        "splitter_toggle": ("num8", "tap"),
        "gear_n": ("num9", "tap"),
    }
    assert set(HOTKEYS.keys()) == set(expected.keys())
    assert len(HOTKEYS) == 33
    for action, (key, mode) in expected.items():
        spec = HOTKEYS[action]
        assert spec.key == key
        assert spec.mode == mode
    assert GEAR_ACTIONS == {
        "gear_r",
        "gear_1",
        "gear_2",
        "gear_3",
        "gear_4",
        "gear_5",
        "gear_6",
    }


def test_duplicate_press_and_release_ignored() -> None:
    kb = DryRunKeyboardAdapter()
    ctl = HotkeyController(kb)

    assert ctl.handle_button("horn", True) is True
    assert ctl.handle_button("horn", True) is False  # duplicate down ignored
    assert ctl.held_actions == frozenset({"horn"})
    assert kb.events == [("press", "n")]

    assert ctl.handle_button("horn", False) is True
    assert ctl.handle_button("horn", False) is False  # duplicate up ignored
    assert ctl.held_actions == frozenset()
    assert kb.events == [("press", "n"), ("release", "n")]


def test_release_all_clears_all_held_keys() -> None:
    kb = DryRunKeyboardAdapter()
    ctl = HotkeyController(kb)

    ctl.handle_button("horn", True)
    ctl.handle_button("handbrake", True)
    ctl.handle_button("left_blinker", True)
    assert kb.currently_held == {"n", "space", "["}

    released = ctl.release_all()
    assert set(released) == {"horn", "handbrake", "left_blinker"}
    assert ctl.held_actions == frozenset()
    assert kb.currently_held == set()


def test_release_all_continues_on_adapter_error() -> None:
    class FlakyKeyboard:
        backend_name = "flaky"

        def __init__(self) -> None:
            self.released: list[str] = []

        def press(self, key: str) -> None:
            return None

        def release(self, key: str) -> None:
            if key == "n":
                raise RuntimeError("simulated error")
            self.released.append(key)

    kb = FlakyKeyboard()
    ctl = HotkeyController(kb)
    ctl.handle_button("horn", True)
    ctl.handle_button("handbrake", True)

    released = ctl.release_all()
    assert released == ["handbrake"]
    assert kb.released == ["space"]
    assert ctl.held_actions == frozenset()


def test_unknown_action_raises() -> None:
    ctl = HotkeyController(DryRunKeyboardAdapter())
    with pytest.raises(ValueError):
        ctl.handle_button("eject", True)


def test_release_gears_only_releases_gear_actions() -> None:
    kb = DryRunKeyboardAdapter()
    ctl = HotkeyController(kb)

    ctl.handle_button("horn", True)
    ctl.handle_button("gear_3", True)
    ctl.handle_button("gear_r", True)
    assert kb.currently_held == {"n", "num3", "num0"}

    released = ctl.release_gears()
    assert set(released) == {"gear_3", "gear_r"}
    assert ctl.held_actions == frozenset({"horn"})
    assert kb.currently_held == {"n"}


def test_release_gears_continues_on_adapter_error() -> None:
    class FlakyGearKeyboard:
        backend_name = "flaky"

        def __init__(self) -> None:
            self.released: list[str] = []

        def press(self, key: str) -> None:
            return None

        def release(self, key: str) -> None:
            if key == "num1":
                raise RuntimeError("simulated error")
            self.released.append(key)

    kb = FlakyGearKeyboard()
    ctl = HotkeyController(kb)
    ctl.handle_button("gear_1", True)
    ctl.handle_button("gear_2", True)
    ctl.handle_button("horn", True)

    released = ctl.release_gears()
    assert released == ["gear_2"]
    assert kb.released == ["num2"]
    assert ctl.held_actions == frozenset({"horn"})


def test_pynput_key_resolution_special_and_numpad(monkeypatch: pytest.MonkeyPatch) -> None:
    import sys
    import types

    class FakeKey:
        space = "KEY_SPACE"
        enter = "KEY_ENTER"
        f2 = "KEY_F2"
        tab = "KEY_TAB"
        esc = "KEY_ESC"
        shift_l = "KEY_SHIFT_L"
        ctrl_l = "KEY_CTRL_L"
        alt = "KEY_ALT"

    class FakeKeyCode:
        def __init__(self, vk: int) -> None:
            self.vk = vk

        @classmethod
        def from_vk(cls, vk: int) -> FakeKeyCode:
            return cls(vk)

    class FakeController:
        def __init__(self) -> None:
            self.events: list[tuple[str, object]] = []

        def press(self, key: object) -> None:
            self.events.append(("press", key))

        def release(self, key: object) -> None:
            self.events.append(("release", key))

    fake_kb_mod = types.ModuleType("pynput.keyboard")
    fake_kb_mod.Controller = FakeController  # type: ignore[attr-defined]
    fake_kb_mod.Key = FakeKey  # type: ignore[attr-defined]
    fake_kb_mod.KeyCode = FakeKeyCode  # type: ignore[attr-defined]

    fake_pynput_mod = types.ModuleType("pynput")
    fake_pynput_mod.keyboard = fake_kb_mod  # type: ignore[attr-defined]

    monkeypatch.setitem(sys.modules, "pynput", fake_pynput_mod)
    monkeypatch.setitem(sys.modules, "pynput.keyboard", fake_kb_mod)

    adapter = PynputKeyboardAdapter()
    assert adapter._resolve_key("space") == FakeKey.space
    assert adapter._resolve_key("shift") == FakeKey.shift_l
    assert adapter._resolve_key("ctrl") == FakeKey.ctrl_l
    assert adapter._resolve_key("SHIFT") == FakeKey.shift_l

    for digit in range(10):
        resolved = adapter._resolve_key(f"num{digit}")
        assert isinstance(resolved, FakeKeyCode)
        assert resolved.vk == 0x60 + digit

    for ch in (";", "'", "[", "]", "b", "v", "t", "o", "u", "r", "1"):
        assert adapter._resolve_key(ch) == ch

    adapter.press("num4")
    adapter.release("num4")
    assert len(adapter._controller.events) == 2
    assert adapter._controller.events[0][0] == "press"
    assert isinstance(adapter._controller.events[0][1], FakeKeyCode)
    assert adapter._controller.events[0][1].vk == 0x64
    assert adapter._controller.events[1][0] == "release"
    assert adapter._controller.events[1][1].vk == 0x64


def test_win32_scancode_adapter_mapping_and_uipi_detection() -> None:
    calls: list[tuple[int, int, int]] = []
    allow_send = True

    def fake_send_input(count: int, ptr: object, size: int) -> int:
        # Read KEYBDINPUT directly from ctypes pointer (wVk, wScan, dwFlags)
        inp = ptr._obj  # type: ignore[attr-defined]
        calls.append((inp.u.ki.wVk, inp.u.ki.wScan, inp.u.ki.dwFlags))
        return 1 if allow_send else 0

    adapter = Win32ScanCodeKeyboardAdapter(send_input_fn=fake_send_input)
    assert adapter.backend_name == "win32-scancode"
    assert adapter.resolve_scancode("e") == (0x12, False)
    assert adapter.resolve_scancode("[") == (0x1A, False)
    assert adapter.resolve_scancode("]") == (0x1B, False)
    assert adapter.resolve_scancode("space") == (0x39, False)
    assert adapter.resolve_scancode("shift") == (0x2A, False)
    assert adapter.resolve_scancode("ctrl") == (0x1D, False)
    assert adapter.resolve_scancode(";") == (0x27, False)
    assert adapter.resolve_scancode("'") == (0x28, False)
    assert adapter.resolve_scancode("num0") == (0x52, False)
    assert adapter.resolve_scancode("num9") == (0x49, False)
    assert adapter.resolve_scancode("f2") == (0x3C, False)

    adapter.press("e")
    adapter.release("e")
    assert calls == [
        (0, 0x12, 0x0008),          # KEYEVENTF_SCANCODE
        (0, 0x12, 0x0008 | 0x0002), # KEYEVENTF_SCANCODE | KEYEVENTF_KEYUP
    ]
    assert adapter.last_send_failed is False
    assert adapter.send_fail_count == 0

    # Simulate UIPI block (SendInput returns 0)
    allow_send = False
    adapter.press("shift")
    assert adapter.last_send_failed is True
    assert adapter.send_fail_count == 1
    assert adapter.last_error_code == 5
