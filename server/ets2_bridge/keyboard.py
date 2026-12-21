"""Keyboard backend abstractions for ETS2 hotkey dispatch."""

from __future__ import annotations

import ctypes
import logging
import sys
from typing import Protocol

logger = logging.getLogger(__name__)


class KeyboardUnavailableError(RuntimeError):
    """Raised when the real keyboard backend cannot be initialized."""


class KeyboardAdapter(Protocol):
    """Minimal keyboard injection interface."""

    @property
    def backend_name(self) -> str: ...

    def press(self, key: str) -> None: ...

    def release(self, key: str) -> None: ...


class NullKeyboardAdapter:
    """No-op keyboard backend used when keyboard injection is disabled."""

    backend_name: str = "disabled"
    last_send_failed: bool = False
    send_fail_count: int = 0

    def press(self, key: str) -> None:
        return None

    def release(self, key: str) -> None:
        return None


class DryRunKeyboardAdapter:
    """In-memory keyboard backend that records key press/release events."""

    backend_name: str = "dry-run"

    def __init__(self) -> None:
        self.events: list[tuple[str, str]] = []
        self.currently_held: set[str] = set()
        self.press_count: int = 0
        self.release_count: int = 0
        self.last_send_failed: bool = False
        self.send_fail_count: int = 0

    def press(self, key: str) -> None:
        self.events.append(("press", key))
        self.currently_held.add(key)
        self.press_count += 1

    def release(self, key: str) -> None:
        self.events.append(("release", key))
        self.currently_held.discard(key)
        self.release_count += 1

    def clear_events(self) -> None:
        self.events.clear()


# Windows SendInput structures & constants
_INPUT_KEYBOARD = 1
_KEYEVENTF_EXTENDEDKEY = 0x0001
_KEYEVENTF_KEYUP = 0x0002
_KEYEVENTF_SCANCODE = 0x0008
_MAPVK_VK_TO_VSC = 0

# Explicit PC AT Set-1 hardware scan codes (used directly by DirectInput / ETS2).
# Tuple format: (scan_code, is_extended)
_EXPLICIT_SCANCODES: dict[str, tuple[int, bool]] = {
    "esc": (0x01, False),
    "escape": (0x01, False),
    "tab": (0x0F, False),
    "enter": (0x1C, False),
    "f2": (0x3C, False),
    "ctrl": (0x1D, False),  # Left Ctrl
    "shift": (0x2A, False),  # Left Shift
    "alt": (0x38, False),  # Left Alt
    "space": (0x39, False),
    # US layout punctuation keys
    "[": (0x1A, False),
    "]": (0x1B, False),
    ";": (0x27, False),
    "'": (0x28, False),
    # Physical numpad digits (non-extended scan codes matching ETS2 numpad bindings)
    "num0": (0x52, False),
    "num1": (0x4F, False),
    "num2": (0x50, False),
    "num3": (0x51, False),
    "num4": (0x4B, False),
    "num5": (0x4C, False),
    "num6": (0x4D, False),
    "num7": (0x47, False),
    "num8": (0x48, False),
    "num9": (0x49, False),
}


def _define_win32_input_types() -> tuple[type, type, type]:
    """Define Win32 INPUT / KEYBDINPUT ctypes structs lazily on Windows."""
    ulong_ptr = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32

    class _MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", ctypes.c_long),
            ("dy", ctypes.c_long),
            ("mouseData", ctypes.c_ulong),
            ("dwFlags", ctypes.c_ulong),
            ("time", ctypes.c_ulong),
            ("dwExtraInfo", ulong_ptr),
        ]

    class _KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", ctypes.c_ushort),
            ("wScan", ctypes.c_ushort),
            ("dwFlags", ctypes.c_ulong),
            ("time", ctypes.c_ulong),
            ("dwExtraInfo", ulong_ptr),
        ]

    class _HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", ctypes.c_ulong),
            ("wParamL", ctypes.c_ushort),
            ("wParamH", ctypes.c_ushort),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", _MOUSEINPUT),
            ("ki", _KEYBDINPUT),
            ("hi", _HARDWAREINPUT),
        ]

    class _INPUT(ctypes.Structure):
        _anonymous_ = ("u",)
        _fields_ = [
            ("type", ctypes.c_ulong),
            ("u", _INPUT_UNION),
        ]

    return _INPUT, _INPUT_UNION, _KEYBDINPUT


class Win32ScanCodeKeyboardAdapter:
    """DirectInput-compatible Windows keyboard injector using ``KEYEVENTF_SCANCODE``.

    Checks ``SendInput`` return value so UIPI blocks (e.g. non-elevated bridge
    sending to a ``RUNASADMIN`` game) are detected and surfaced instead of
    silently ignored.
    """

    backend_name: str = "win32-scancode"

    def __init__(self, *, send_input_fn: object | None = None) -> None:
        if send_input_fn is None and sys.platform != "win32":
            raise KeyboardUnavailableError("Win32ScanCodeKeyboardAdapter requires Windows.")

        self._input_cls, self._union_cls, self._ki_cls = _define_win32_input_types()
        self._input_size = ctypes.sizeof(self._input_cls)
        self._user32 = ctypes.WinDLL("user32", use_last_error=True) if send_input_fn is None else None
        self._send_input_override = send_input_fn
        self._scan_cache: dict[str, tuple[int, bool]] = dict(_EXPLICIT_SCANCODES)
        self.last_send_failed: bool = False
        self.last_error_code: int = 0
        self.send_fail_count: int = 0

    def resolve_scancode(self, key: str) -> tuple[int, bool]:
        """Resolve a hotkey name into ``(hardware_scancode, is_extended)``."""
        lower = key.lower()
        cached = self._scan_cache.get(lower)
        if cached is not None:
            return cached

        if len(key) == 1 and self._user32 is not None:
            vk_res = int(self._user32.VkKeyScanW(ord(key)))
            vk = vk_res & 0xFF
            if vk != 0xFF and vk != 0:
                scan = int(self._user32.MapVirtualKeyW(vk, _MAPVK_VK_TO_VSC)) & 0xFF
                if scan:
                    pair = (scan, False)
                    self._scan_cache[lower] = pair
                    return pair

        # Deterministic US fallback for single ASCII alphanumerics (useful in tests too)
        fallback_map = {
            "a": 0x1E, "b": 0x30, "c": 0x2E, "d": 0x20, "e": 0x12, "f": 0x21,
            "g": 0x22, "h": 0x23, "i": 0x17, "j": 0x24, "k": 0x25, "l": 0x26,
            "m": 0x32, "n": 0x31, "o": 0x18, "p": 0x19, "q": 0x10, "r": 0x13,
            "s": 0x1F, "t": 0x14, "u": 0x16, "v": 0x2F, "w": 0x11, "x": 0x2D,
            "y": 0x15, "z": 0x2C,
            "1": 0x02, "2": 0x03, "3": 0x04, "4": 0x05, "5": 0x06,
            "6": 0x07, "7": 0x08, "8": 0x09, "9": 0x0A, "0": 0x0B,
        }
        if lower in fallback_map:
            pair = (fallback_map[lower], False)
            self._scan_cache[lower] = pair
            return pair

        raise ValueError(f"Cannot resolve hardware scan code for key: {key!r}")

    def _emit(self, key: str, *, is_up: bool) -> None:
        scan, extended = self.resolve_scancode(key)
        flags = _KEYEVENTF_SCANCODE
        if extended:
            flags |= _KEYEVENTF_EXTENDEDKEY
        if is_up:
            flags |= _KEYEVENTF_KEYUP

        ki = self._ki_cls(wVk=0, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=0)
        inp = self._input_cls(type=_INPUT_KEYBOARD, u=self._union_cls(ki=ki))

        if self._send_input_override is not None:
            sent = int(self._send_input_override(1, ctypes.byref(inp), self._input_size))
            err = 5 if sent == 0 else 0
        else:
            ctypes.set_last_error(0)
            sent = int(self._user32.SendInput(1, ctypes.byref(inp), self._input_size))
            err = ctypes.get_last_error() if sent == 0 else 0

        if sent != 1:
            self.last_send_failed = True
            self.last_error_code = err
            self.send_fail_count += 1
            logger.warning(
                "SendInput blocked/failed for key=%r scan=0x%02X (sent=%d, err=%d). "
                "If ETS2 runs as Administrator, restart ETS2 Wheel Bridge as Administrator.",
                key,
                scan,
                sent,
                err,
            )
        else:
            self.last_send_failed = False
            self.last_error_code = 0

    def press(self, key: str) -> None:
        self._emit(key, is_up=False)

    def release(self, key: str) -> None:
        self._emit(key, is_up=True)


class PynputKeyboardAdapter:
    """Fallback keyboard injector backed by ``pynput.keyboard.Controller``."""

    backend_name: str = "pynput"
    last_send_failed: bool = False
    send_fail_count: int = 0

    def __init__(self) -> None:
        try:
            from pynput.keyboard import Controller, Key, KeyCode
        except Exception as exc:  # pragma: no cover - depends on environment
            raise KeyboardUnavailableError(
                "pynput is not available. Install it with: python -m pip install pynput"
            ) from exc

        try:
            self._controller = Controller()
        except Exception as exc:  # pragma: no cover - depends on environment
            raise KeyboardUnavailableError(
                f"Failed to initialize pynput keyboard controller: {exc}"
            ) from exc

        self._special_keys: dict[str, object] = {
            "space": Key.space,
            "enter": Key.enter,
            "f2": Key.f2,
            "tab": Key.tab,
            "esc": Key.esc,
            "escape": Key.esc,
            "shift": Key.shift_l,
            "ctrl": Key.ctrl_l,
            "alt": Key.alt,
        }
        # Windows Numpad virtual key codes: VK_NUMPAD0 (0x60) .. VK_NUMPAD9 (0x69)
        for digit in range(10):
            key_name = f"num{digit}"
            try:
                self._special_keys[key_name] = KeyCode.from_vk(0x60 + digit)
            except Exception:
                self._special_keys[key_name] = str(digit)

    def _resolve_key(self, key: str) -> object:
        lower = key.lower()
        if lower in self._special_keys:
            return self._special_keys[lower]
        return key

    def press(self, key: str) -> None:
        self._controller.press(self._resolve_key(key))

    def release(self, key: str) -> None:
        self._controller.release(self._resolve_key(key))


def create_keyboard_adapter(
    *,
    enabled: bool = True,
    dry_run: bool = False,
) -> KeyboardAdapter:
    """Create the appropriate keyboard adapter for the requested mode."""
    if not enabled:
        return NullKeyboardAdapter()
    if dry_run:
        return DryRunKeyboardAdapter()
    if sys.platform == "win32":
        try:
            return Win32ScanCodeKeyboardAdapter()
        except Exception as exc:  # pragma: no cover - depends on environment
            logger.warning("Win32 scan-code adapter unavailable (%s); falling back to pynput.", exc)
    return PynputKeyboardAdapter()
