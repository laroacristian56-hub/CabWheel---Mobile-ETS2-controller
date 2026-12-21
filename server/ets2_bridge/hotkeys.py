"""ETS2 hotkey mapping table and stateful key-press controller."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal

from .keyboard import KeyboardAdapter

logger = logging.getLogger(__name__)

InputMode = Literal["tap", "hold"]


@dataclass(frozen=True, slots=True)
class HotkeySpec:
    """Definition of one ETS2 controller hotkey action."""

    action: str
    key: str
    mode: InputMode
    description: str


HOTKEY_SPECS: tuple[HotkeySpec, ...] = (
    # Original 12 actions (backwards-compatible)
    HotkeySpec("left_blinker", "[", "tap", "Left Indicator"),
    HotkeySpec("right_blinker", "]", "tap", "Right Indicator"),
    HotkeySpec("hazards", "f", "tap", "Hazard Lights"),
    HotkeySpec("lights", "l", "tap", "Headlights Cycle"),
    HotkeySpec("high_beam", "k", "tap", "High Beams"),
    HotkeySpec("wipers", "p", "tap", "Wipers Cycle"),
    HotkeySpec("engine", "e", "tap", "Engine Start/Stop"),
    HotkeySpec("handbrake", "space", "tap", "Parking Brake"),
    HotkeySpec("cruise", "c", "tap", "Cruise Control"),
    HotkeySpec("horn", "n", "hold", "Air Horn"),
    HotkeySpec("cam_in", "1", "tap", "Interior Camera"),
    HotkeySpec("cam_out", "2", "tap", "Chase Camera"),
    # Sequential transmission & truck sim controls
    HotkeySpec("shift_up", "shift", "tap", "Shift Up (Sequential)"),
    HotkeySpec("shift_down", "ctrl", "tap", "Shift Down (Sequential)"),
    HotkeySpec("engine_brake", "b", "tap", "Engine Brake Toggle"),
    HotkeySpec("retarder_up", ";", "tap", "Retarder Increase"),
    HotkeySpec("retarder_down", "'", "tap", "Retarder Decrease"),
    HotkeySpec("diff_lock", "v", "tap", "Differential Lock"),
    HotkeySpec("trailer_attach", "t", "tap", "Attach / Detach Trailer"),
    HotkeySpec("beacon", "o", "tap", "Warning Beacon"),
    HotkeySpec("axle_lift", "u", "tap", "Lift / Drop Axle"),
    HotkeySpec("cruise_res", "r", "tap", "Cruise Control Resume"),
    HotkeySpec("mirror_toggle", "f2", "tap", "Virtual Side Mirrors (F2)"),
    # H-Shifter & Range/Splitter controls (Numpad keys)
    HotkeySpec("gear_r", "num0", "hold", "H-Shifter Reverse"),
    HotkeySpec("gear_1", "num1", "hold", "H-Shifter Gear 1"),
    HotkeySpec("gear_2", "num2", "hold", "H-Shifter Gear 2"),
    HotkeySpec("gear_3", "num3", "hold", "H-Shifter Gear 3"),
    HotkeySpec("gear_4", "num4", "hold", "H-Shifter Gear 4"),
    HotkeySpec("gear_5", "num5", "hold", "H-Shifter Gear 5"),
    HotkeySpec("gear_6", "num6", "hold", "H-Shifter Gear 6"),
    HotkeySpec("range_toggle", "num7", "tap", "Range Selector (Hi/Lo)"),
    HotkeySpec("splitter_toggle", "num8", "tap", "Splitter Selector (Hi/Lo)"),
    HotkeySpec("gear_n", "num9", "tap", "H-Shifter Neutral"),
)

HOTKEYS: dict[str, HotkeySpec] = {spec.action: spec for spec in HOTKEY_SPECS}
ACTION_NAMES: frozenset[str] = frozenset(HOTKEYS.keys())
GEAR_ACTIONS: frozenset[str] = frozenset(
    {"gear_r", "gear_1", "gear_2", "gear_3", "gear_4", "gear_5", "gear_6"}
)


class HotkeyController:
    """Tracks held ETS2 hotkey actions and guarantees safe cleanup on reset."""

    def __init__(self, adapter: KeyboardAdapter) -> None:
        self._adapter = adapter
        self._held_actions: set[str] = set()

    @property
    def adapter(self) -> KeyboardAdapter:
        return self._adapter

    @property
    def held_actions(self) -> frozenset[str]:
        return frozenset(self._held_actions)

    def handle_button(self, action: str, pressed: bool) -> bool:
        """Apply a button press or release event.

        Duplicate keydown events for an already-held action are ignored so that
        keys never get stuck or spammed by key-repeat artifacts. Similarly,
        releasing an action that is not currently held is ignored.

        Returns ``True`` if a keyboard event was dispatched, ``False`` if ignored.
        """
        spec = HOTKEYS.get(action)
        if spec is None:
            raise ValueError(f"Unknown ETS2 hotkey action: {action!r}")

        if pressed:
            if action in self._held_actions:
                return False
            self._adapter.press(spec.key)
            self._held_actions.add(action)
            return True

        if action not in self._held_actions:
            return False

        try:
            self._adapter.release(spec.key)
        finally:
            self._held_actions.discard(action)
        return True

    def release_gears(self) -> list[str]:
        """Release any currently held H-shifter gear actions safely.

        Exceptions while releasing an individual key are logged and do not
        prevent the remaining held gear keys from being released.
        """
        released: list[str] = []
        for action in list(self._held_actions):
            if action not in GEAR_ACTIONS:
                continue
            spec = HOTKEYS.get(action)
            self._held_actions.discard(action)
            if spec is None:
                continue
            try:
                self._adapter.release(spec.key)
                released.append(action)
            except Exception:
                logger.exception(
                    "Failed to release gear key %r for action %r", spec.key, action
                )
        return released

    def release_all(self) -> list[str]:
        """Release every currently held action safely.

        Exceptions while releasing an individual key are logged and do not
        prevent the remaining held keys from being released.
        """
        released: list[str] = []
        for action in list(self._held_actions):
            spec = HOTKEYS.get(action)
            self._held_actions.discard(action)
            if spec is None:
                continue
            try:
                self._adapter.release(spec.key)
                released.append(action)
            except Exception:
                logger.exception(
                    "Failed to release key %r for action %r", spec.key, action
                )
        return released
