import { applyPedalCurve, computePedalValue } from '../core/input-math';

export interface PedalValues {
  brake: number;
  gas: number;
  clutch: number;
}

export interface PedalCurveOptions {
  deadzone: number;
  curve: number;
}

export interface PedalControllerOptions {
  onChange: (values: PedalValues) => void;
  deadzone?: number;
  curve?: number;
}

interface ChannelState {
  el: HTMLElement | null;
  value: number;
  touchId: number | null;
  pointerId: number | null;
  rectTop: number;
  rectHeight: number;
}

export class PedalController {
  private readonly onChange: (values: PedalValues) => void;
  private readonly brake: ChannelState = {
    el: null,
    value: 0,
    touchId: null,
    pointerId: null,
    rectTop: 0,
    rectHeight: 0,
  };
  private readonly gas: ChannelState = {
    el: null,
    value: 0,
    touchId: null,
    pointerId: null,
    rectTop: 0,
    rectHeight: 0,
  };
  private readonly clutch: ChannelState = {
    el: null,
    value: 0,
    touchId: null,
    pointerId: null,
    rectTop: 0,
    rectHeight: 0,
  };

  private deadzone: number;
  private curve: number;
  private bound = false;

  constructor(options: PedalControllerOptions) {
    this.onChange = options.onChange;
    this.deadzone = options.deadzone ?? 0.02;
    this.curve = options.curve ?? 1.0;
  }

  bind(brakeEl: HTMLElement, gasEl: HTMLElement, clutchEl?: HTMLElement | null): void {
    this.unbind();

    this.brake.el = brakeEl;
    this.gas.el = gasEl;
    this.clutch.el = clutchEl ?? null;
    this.bound = true;

    brakeEl.addEventListener('touchstart', this.handleBrakeTouchStart, { passive: false });
    gasEl.addEventListener('touchstart', this.handleGasTouchStart, { passive: false });
    brakeEl.addEventListener('pointerdown', this.handleBrakePointerDown);
    gasEl.addEventListener('pointerdown', this.handleGasPointerDown);

    if (this.clutch.el) {
      this.clutch.el.addEventListener('touchstart', this.handleClutchTouchStart, { passive: false });
      this.clutch.el.addEventListener('pointerdown', this.handleClutchPointerDown);
    }

    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  setClutchElement(el: HTMLElement | null): void {
    if (this.clutch.el === el) return;

    if (this.clutch.el) {
      this.clutch.el.removeEventListener('touchstart', this.handleClutchTouchStart);
      this.clutch.el.removeEventListener('pointerdown', this.handleClutchPointerDown);
    }

    const wasNonZero = this.clutch.value !== 0;
    this.clutch.touchId = null;
    this.clutch.pointerId = null;
    this.clutch.value = 0;
    this.clutch.rectTop = 0;
    this.clutch.rectHeight = 0;
    this.clutch.el = el;

    if (this.bound && el) {
      el.addEventListener('touchstart', this.handleClutchTouchStart, { passive: false });
      el.addEventListener('pointerdown', this.handleClutchPointerDown);
    }

    if (wasNonZero) {
      this.emit();
    }
  }

  setCurveOptions(opts: PedalCurveOptions): void {
    this.deadzone = opts.deadzone;
    this.curve = opts.curve;
  }

  destroy(): void {
    this.reset();
    this.unbind();
  }

  reset(): void {
    const changed = this.brake.value !== 0 || this.gas.value !== 0 || this.clutch.value !== 0;
    this.resetChannel(this.brake);
    this.resetChannel(this.gas);
    this.resetChannel(this.clutch);
    if (changed) {
      this.emit();
    }
  }

  getValues(): PedalValues {
    return {
      brake: this.brake.value,
      gas: this.gas.value,
      clutch: this.clutch.value,
    };
  }

  private resetChannel(channel: ChannelState): void {
    channel.touchId = null;
    channel.pointerId = null;
    channel.value = 0;
  }

  private unbind(): void {
    if (!this.bound) return;
    this.bound = false;

    this.brake.el?.removeEventListener('touchstart', this.handleBrakeTouchStart);
    this.gas.el?.removeEventListener('touchstart', this.handleGasTouchStart);
    this.clutch.el?.removeEventListener('touchstart', this.handleClutchTouchStart);
    this.brake.el?.removeEventListener('pointerdown', this.handleBrakePointerDown);
    this.gas.el?.removeEventListener('pointerdown', this.handleGasPointerDown);
    this.clutch.el?.removeEventListener('pointerdown', this.handleClutchPointerDown);

    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.brake.el = null;
    this.gas.el = null;
    this.clutch.el = null;
  }

  private readonly handleBrakeTouchStart = (event: TouchEvent): void => {
    this.startTouch(this.brake, event);
  };

  private readonly handleGasTouchStart = (event: TouchEvent): void => {
    this.startTouch(this.gas, event);
  };

  private readonly handleClutchTouchStart = (event: TouchEvent): void => {
    this.startTouch(this.clutch, event);
  };

  private readonly handleBrakePointerDown = (event: PointerEvent): void => {
    this.startPointer(this.brake, event);
  };

  private readonly handleGasPointerDown = (event: PointerEvent): void => {
    this.startPointer(this.gas, event);
  };

  private readonly handleClutchPointerDown = (event: PointerEvent): void => {
    this.startPointer(this.clutch, event);
  };

  private cacheRect(channel: ChannelState): void {
    if (!channel.el) return;
    const rect = channel.el.getBoundingClientRect();
    channel.rectTop = rect.top;
    channel.rectHeight = rect.height;
  }

  private startTouch(channel: ChannelState, event: TouchEvent): void {
    if (channel.touchId !== null) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    event.preventDefault();
    channel.touchId = touch.identifier;
    this.cacheRect(channel);
    this.updateChannel(channel, touch.clientY);
  }

  private startPointer(channel: ChannelState, event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    if (channel.pointerId !== null) return;
    channel.pointerId = event.pointerId;
    this.cacheRect(channel);
    try {
      channel.el?.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
    }
    this.updateChannel(channel, event.clientY);
  }

  private readonly handleTouchMove = (event: TouchEvent): void => {
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches[i];
      if (touch.identifier === this.brake.touchId) {
        event.preventDefault();
        this.updateChannel(this.brake, touch.clientY);
      } else if (touch.identifier === this.gas.touchId) {
        event.preventDefault();
        this.updateChannel(this.gas, touch.clientY);
      } else if (touch.identifier === this.clutch.touchId) {
        event.preventDefault();
        this.updateChannel(this.clutch, touch.clientY);
      }
    }
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    let changed = false;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches[i];
      if (touch.identifier === this.brake.touchId) {
        this.brake.touchId = null;
        if (this.brake.value !== 0) {
          this.brake.value = 0;
          changed = true;
        }
      } else if (touch.identifier === this.gas.touchId) {
        this.gas.touchId = null;
        if (this.gas.value !== 0) {
          this.gas.value = 0;
          changed = true;
        }
      } else if (touch.identifier === this.clutch.touchId) {
        this.clutch.touchId = null;
        if (this.clutch.value !== 0) {
          this.clutch.value = 0;
          changed = true;
        }
      }
    }
    if (changed) this.emit();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (event.pointerId === this.brake.pointerId) {
      this.updateChannel(this.brake, event.clientY);
    } else if (event.pointerId === this.gas.pointerId) {
      this.updateChannel(this.gas, event.clientY);
    } else if (event.pointerId === this.clutch.pointerId) {
      this.updateChannel(this.clutch, event.clientY);
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    let changed = false;
    if (event.pointerId === this.brake.pointerId) {
      this.brake.pointerId = null;
      if (this.brake.value !== 0) {
        this.brake.value = 0;
        changed = true;
      }
    } else if (event.pointerId === this.gas.pointerId) {
      this.gas.pointerId = null;
      if (this.gas.value !== 0) {
        this.gas.value = 0;
        changed = true;
      }
    } else if (event.pointerId === this.clutch.pointerId) {
      this.clutch.pointerId = null;
      if (this.clutch.value !== 0) {
        this.clutch.value = 0;
        changed = true;
      }
    }
    if (changed) this.emit();
  };

  private readonly handleResize = (): void => {
    if (this.brake.touchId !== null || this.brake.pointerId !== null) {
      this.cacheRect(this.brake);
    }
    if (this.gas.touchId !== null || this.gas.pointerId !== null) {
      this.cacheRect(this.gas);
    }
    if (this.clutch.touchId !== null || this.clutch.pointerId !== null) {
      this.cacheRect(this.clutch);
    }
  };

  private readonly handleBlur = (): void => {
    this.reset();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.reset();
    }
  };

  private updateChannel(channel: ChannelState, clientY: number): void {
    if (!channel.el) return;
    const raw = computePedalValue(clientY, channel.rectTop, channel.rectHeight);
    const next = applyPedalCurve(raw, this.deadzone, this.curve);
    if (next !== channel.value) {
      channel.value = next;
      this.emit();
    }
  }

  private emit(): void {
    this.onChange({
      brake: this.brake.value,
      gas: this.gas.value,
      clutch: this.clutch.value,
    });
  }
}
