"""Virtual Xbox 360 gamepad adapters (ViGEmBus + dry-run fallback)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Protocol

logger = logging.getLogger(__name__)

VIGEMBUS_RELEASES_URL = "https://github.com/nefarius/ViGEmBus/releases"

INSTALL_INSTRUCTIONS = (
    "Virtual Xbox 360 gamepad is unavailable.\n"
    "To drive Euro Truck Simulator 2 with analog steering & pedals:\n"
    f"  1. Install the ViGEmBus driver on Windows:\n"
    f"     {VIGEMBUS_RELEASES_URL}\n"
    "  2. Install the Python package:\n"
    "     python -m pip install vgamepad\n"
    "  3. Reboot Windows if prompted by the ViGEmBus installer.\n"
    "  4. Verify 'Controller (XBOX 360 For Windows)' appears in joy.cpl.\n"
    "\n"
    "To run without ViGEmBus for UI/network testing, pass --dry-run\n"
    "(or --allow-dry-run to fall back automatically when ViGEmBus is missing)."
)


class GamepadUnavailableError(RuntimeError):
    """Raised when ``vgamepad`` or the ViGEmBus driver cannot be initialized."""


@dataclass(frozen=True, slots=True)
class GamepadState:
    """Snapshot of normalized analog controller axes."""

    steer: float = 0.0
    gas: float = 0.0
    brake: float = 0.0
    clutch: float = 0.0
    camera: float = 0.0


class GamepadAdapter(Protocol):
    """Interface for virtual or mock analog gamepad backends."""

    @property
    def backend_name(self) -> str: ...

    @property
    def ready(self) -> bool: ...

    @property
    def dry_run(self) -> bool: ...

    @property
    def status_message(self) -> str: ...

    def apply_state(
        self, steer: float, gas: float, brake: float, clutch: float = 0.0, camera: float = 0.0
    ) -> None: ...

    def reset(self) -> None: ...

    def close(self) -> None: ...


class DryRunGamepadAdapter:
    """In-memory mock gamepad for dry-run testing without ViGEmBus."""

    backend_name: str = "dry-run"
    ready: bool = False
    dry_run: bool = True

    def __init__(self, status_message: str | None = None) -> None:
        self.status_message = status_message or (
            "Dry-run mode active (ViGEmBus virtual controller disabled)."
        )
        self.last_state = GamepadState()
        self.update_count: int = 0
        self.reset_count: int = 0
        self.closed: bool = False

    def apply_state(
        self, steer: float, gas: float, brake: float, clutch: float = 0.0, camera: float = 0.0
    ) -> None:
        self.last_state = GamepadState(
            steer=steer, gas=gas, brake=brake, clutch=clutch, camera=camera
        )
        self.update_count += 1

    def reset(self) -> None:
        self.last_state = GamepadState(steer=0.0, gas=0.0, brake=0.0, clutch=0.0)
        self.reset_count += 1

    def close(self) -> None:
        self.reset()
        self.closed = True


class ViGEmGamepadAdapter:
    """Virtual Xbox 360 gamepad adapter powered by ``vgamepad`` / ViGEmBus."""

    backend_name: str = "vigembus-x360"
    ready: bool = True
    dry_run: bool = False
    status_message: str = "Virtual Xbox 360 controller ready (ViGEmBus)."

    def __init__(self) -> None:
        try:
            import vgamepad as vg
        except Exception as exc:  # pragma: no cover - depends on environment
            raise GamepadUnavailableError(
                f"Failed to import vgamepad: {exc}\n\n{INSTALL_INSTRUCTIONS}"
            ) from exc

        try:
            self._gamepad = vg.VX360Gamepad()
        except Exception as exc:  # pragma: no cover - depends on ViGEmBus driver
            raise GamepadUnavailableError(
                f"Failed to create VX360Gamepad (ViGEmBus driver missing or unavailable): "
                f"{exc}\n\n{INSTALL_INSTRUCTIONS}"
            ) from exc

        self._closed = False
        self._last_quantized: tuple[int, int, int, int, int] | None = None
        self.reset()

    def apply_state(
        self, steer: float, gas: float, brake: float, clutch: float = 0.0, camera: float = 0.0
    ) -> None:
        if self._closed or self._gamepad is None:
            return
        quantized = (
            int(round(steer * 32767)),
            int(round(gas * 255)),
            int(round(brake * 255)),
            int(round(clutch * 32767)),
            int(round(camera * 32767)),
        )
        if quantized == self._last_quantized:
            return
        self._gamepad.left_joystick_float(x_value_float=steer, y_value_float=0.0)
        self._gamepad.right_trigger_float(value_float=gas)
        self._gamepad.left_trigger_float(value_float=brake)
        self._gamepad.right_joystick_float(x_value_float=camera, y_value_float=clutch)
        self._gamepad.update()
        self._last_quantized = quantized

    def reset(self) -> None:
        if self._closed or self._gamepad is None:
            return
        self._gamepad.left_joystick_float(x_value_float=0.0, y_value_float=0.0)
        self._gamepad.right_trigger_float(value_float=0.0)
        self._gamepad.left_trigger_float(value_float=0.0)
        self._gamepad.right_joystick_float(x_value_float=0.0, y_value_float=0.0)
        self._gamepad.update()
        self._last_quantized = (0, 0, 0, 0, 0)

    def close(self) -> None:
        if self._closed:
            return
        gp = self._gamepad
        try:
            self.reset()
        except Exception:
            logger.exception("Error resetting virtual gamepad during close")
        self._closed = True
        self._gamepad = None
        if gp is not None:
            # Explicitly unplug the virtual Xbox 360 target immediately instead of
            # waiting for GC so ETS2 never sees stale/duplicate controllers.
            try:
                busp = getattr(gp, "_busp", None)
                devicep = getattr(gp, "_devicep", None)
                if busp is not None and devicep is not None:
                    from vgamepad.win import vigem_client as vcli

                    vcli.vigem_target_remove(busp, devicep)
            except Exception:
                logger.debug("Explicit vigem_target_remove skipped", exc_info=True)
            del gp


def create_gamepad_adapter(
    dry_run: bool = False,
    allow_dry_run: bool = False,
) -> GamepadAdapter:
    """Create a ViGEmBus gamepad adapter or dry-run fallback as configured."""
    if dry_run:
        return DryRunGamepadAdapter(
            status_message="Dry-run mode requested (--dry-run); ViGEmBus disabled."
        )

    try:
        return ViGEmGamepadAdapter()
    except GamepadUnavailableError as exc:
        if allow_dry_run:
            reason = str(exc).splitlines()[0]
            logger.warning("%s Falling back to dry-run mode (--allow-dry-run).", reason)
            return DryRunGamepadAdapter(
                status_message=(
                    f"ViGEmBus unavailable ({reason}); running in dry-run fallback mode."
                )
            )
        raise
