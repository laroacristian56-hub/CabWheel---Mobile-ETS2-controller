import {
  GyroSteeringOptions,
  clamp,
  computeGyroSteering,
  computeSliderSteering,
  dampValue,
  getLandscapeTiltAxis,
} from '../core/input-math';
import type { SteeringMode } from '../core/protocol';
import type { ControllerSettings } from '../core/storage';

export interface SteeringMeta {
  rawDeg: number;
  source: SteeringMode;
  crossedCenter: boolean;
}

export interface SteeringControllerOptions {
  sliderEl: HTMLElement;
  getScreenAngle: () => number;
  settings: ControllerSettings;
  onChange: (value: number, meta: SteeringMeta) => void;
}

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const CENTER_ARM_THRESHOLD = 0.08;
const CENTER_HIT_THRESHOLD = 0.015;
const DETENT_COOLDOWN_MS = 120;
const GYRO_NOISE_FLOOR_DEG = 0.35;
const DEFAULT_SLIDER_RETURN_SMOOTHING = 0.3;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class SteeringController {
  private readonly sliderEl: HTMLElement;
  private readonly getScreenAngle: () => number;
  private readonly onChange: (value: number, meta: SteeringMeta) => void;

  private settings: ControllerSettings;
  private mode: SteeringMode;
  private started = false;
  private destroyed = false;

  private value = 0;
  private lastRawAngle = 0;
  private hasRawAngle = false;
  private settledRawAngle = 0;
  private hasSettledRawAngle = false;
  private lastGyroTimeMs = 0;
  private gyroAvailable = false;

  private lastNonZeroSign: -1 | 0 | 1 = 0;
  private detentArmed = false;
  private lastDetentTime = 0;

  private activeTouchId: number | null = null;
  private activePointerId: number | null = null;
  private sliderRectLeft = 0;
  private sliderRectWidth = 0;

  // Reused objects to avoid allocations in the high-frequency orientation/touch hot paths.
  private readonly gyroOpts: GyroSteeringOptions = {
    zeroOffset: 0,
    maxTiltDeg: 45,
    deadzone: 0.02,
    sensitivity: 1.0,
    linearity: 0.45,
    invert: false,
  };
  private readonly emitMeta: SteeringMeta = {
    rawDeg: 0,
    source: 'gyro',
    crossedCenter: false,
  };

  constructor(options: SteeringControllerOptions) {
    this.sliderEl = options.sliderEl;
    this.getScreenAngle = options.getScreenAngle;
    this.settings = { ...options.settings };
    this.mode = options.settings.steeringMode;
    this.onChange = options.onChange;
  }

  start(): void {
    if (this.started || this.destroyed) return;
    this.started = true;

    this.gyroAvailable = this.detectGyroSupport();

    window.addEventListener('deviceorientation', this.handleDeviceOrientation, { passive: true });
    this.sliderEl.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });

    this.sliderEl.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.started = false;

    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    this.sliderEl.removeEventListener('touchstart', this.handleTouchStart);
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);

    this.sliderEl.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.removeEventListener('blur', this.handleWindowBlur);
  }

  setMode(mode: SteeringMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.settings.steeringMode = mode;
    this.activeTouchId = null;
    this.activePointerId = null;
    this.detentArmed = false;
    this.lastNonZeroSign = 0;
    this.value = 0;
    if (mode !== 'wheel') {
      this.emitMeta.rawDeg = this.lastRawAngle;
      this.emitMeta.source = mode;
      this.emitMeta.crossedCenter = false;
      this.onChange(0, this.emitMeta);
    }
  }

  setAutoCenter(enabled: boolean): void {
    this.settings.autoCenter = enabled;
  }

  updateSettings(settings: ControllerSettings): void {
    const modeChanged = settings.steeringMode !== this.mode;
    this.settings = { ...settings };
    if (modeChanged) {
      this.setMode(settings.steeringMode);
    }
  }

  recenter(): number {
    if (this.hasRawAngle) {
      this.settings.zeroOffset = this.lastRawAngle;
      this.settledRawAngle = this.lastRawAngle;
      this.hasSettledRawAngle = true;
    }
    this.lastGyroTimeMs = 0;
    this.value = 0;
    this.detentArmed = false;
    this.lastNonZeroSign = 0;
    if (this.mode !== 'wheel') {
      this.emitMeta.rawDeg = this.lastRawAngle;
      this.emitMeta.source = this.mode;
      this.emitMeta.crossedCenter = false;
      this.onChange(0, this.emitMeta);
    }
    return this.settings.zeroOffset;
  }

  async requestPermissionIfNeeded(): Promise<'granted' | 'denied' | 'unsupported'> {
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      return 'unsupported';
    }
    const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const result = await ctor.requestPermission();
        if (result === 'granted') {
          this.gyroAvailable = true;
        }
        return result;
      } catch {
        return 'denied';
      }
    }
    return this.detectGyroSupport() ? 'granted' : 'unsupported';
  }

  getValue(): number {
    return this.value;
  }

  getRawAngle(): number {
    return this.lastRawAngle;
  }

  isGyroAvailable(): boolean {
    return this.gyroAvailable;
  }

  /**
   * Smoothly auto-centers the slider when released. Called from the UI's rAF loop.
   * Returns true if the steering value changed.
   */
  step(dtSec: number): boolean {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return false;
    if (this.mode !== 'slider') return false;
    if (this.activeTouchId !== null || this.activePointerId !== null) return false;
    if (!this.settings.autoCenter) return false;
    if (this.value === 0) return false;

    const smoothing =
      this.settings.smoothing > 0 ? this.settings.smoothing : DEFAULT_SLIDER_RETURN_SMOOTHING;
    const filtered = dampValue(this.value, 0, dtSec, smoothing);
    const next = Math.abs(filtered) < 0.001 ? 0 : filtered;
    if (next === this.value) return false;

    this.emitSteering(next, 'slider');
    return true;
  }

  resetSlider(): void {
    this.activeTouchId = null;
    this.activePointerId = null;
    if (this.mode === 'slider') {
      this.emitSteering(0, 'slider');
    }
  }

  private detectGyroSupport(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  private readonly handleDeviceOrientation = (event: DeviceOrientationEvent): void => {
    const axis = getLandscapeTiltAxis(event, this.getScreenAngle());
    if (axis === null) return;

    this.gyroAvailable = true;
    this.lastRawAngle = axis;
    this.hasRawAngle = true;

    if (this.mode !== 'gyro') return;

    const t = nowMs();
    const dtSec =
      this.lastGyroTimeMs === 0 ? 1 / 60 : clamp((t - this.lastGyroTimeMs) / 1000, 0.001, 0.1);
    this.lastGyroTimeMs = t;

    if (
      !this.hasSettledRawAngle ||
      Math.abs(axis - this.settledRawAngle) >= GYRO_NOISE_FLOOR_DEG
    ) {
      this.settledRawAngle = axis;
      this.hasSettledRawAngle = true;
    }

    const opts = this.gyroOpts;
    opts.zeroOffset = this.settings.zeroOffset;
    opts.maxTiltDeg = this.settings.maxTiltDeg;
    opts.deadzone = this.settings.deadzone;
    opts.sensitivity = this.settings.sensitivity;
    opts.linearity = this.settings.steerLinearity;
    opts.invert = this.settings.invertGyro;

    const target = computeGyroSteering(this.settledRawAngle, opts);
    const filtered = dampValue(this.value, target, dtSec, this.settings.smoothing);
    const snapped = Math.abs(filtered) < 0.001 && target === 0 ? 0 : filtered;
    this.emitSteering(snapped, 'gyro');
  };

  private readonly handleTouchStart = (event: TouchEvent): void => {
    if (this.mode !== 'slider') return;
    if (this.activeTouchId !== null) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    event.preventDefault();
    this.activeTouchId = touch.identifier;
    this.cacheSliderRect();
    this.updateSliderFromClientX(touch.clientX);
  };

  private readonly handleTouchMove = (event: TouchEvent): void => {
    if (this.mode !== 'slider' || this.activeTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches[i];
      if (touch.identifier === this.activeTouchId) {
        event.preventDefault();
        this.updateSliderFromClientX(touch.clientX);
        return;
      }
    }
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      if (event.changedTouches[i].identifier === this.activeTouchId) {
        this.activeTouchId = null;
        return;
      }
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.mode !== 'slider') return;
    if (event.pointerType === 'touch') return;
    if (this.activePointerId !== null) return;
    this.activePointerId = event.pointerId;
    this.cacheSliderRect();
    try {
      this.sliderEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
    }
    this.updateSliderFromClientX(event.clientX);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.mode !== 'slider') return;
    if (event.pointerType === 'touch') return;
    if (event.pointerId !== this.activePointerId) return;
    this.updateSliderFromClientX(event.clientX);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
  };

  private readonly handleResize = (): void => {
    if (this.activeTouchId !== null || this.activePointerId !== null) {
      this.cacheSliderRect();
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.resetSlider();
  };

  private cacheSliderRect(): void {
    const rect = this.sliderEl.getBoundingClientRect();
    this.sliderRectLeft = rect.left;
    this.sliderRectWidth = rect.width;
  }

  private updateSliderFromClientX(clientX: number): void {
    const val = computeSliderSteering(
      clientX,
      this.sliderRectLeft,
      this.sliderRectWidth,
      this.settings.deadzone,
      this.settings.sensitivity,
      this.settings.steerLinearity
    );
    this.emitSteering(val, 'slider');
  }

  private emitSteering(nextValue: number, source: SteeringMode): void {
    const absVal = Math.abs(nextValue);
    let crossedCenter = false;

    if (this.settings.centerDetent) {
      const sign: -1 | 0 | 1 =
        nextValue > CENTER_HIT_THRESHOLD ? 1 : nextValue < -CENTER_HIT_THRESHOLD ? -1 : 0;

      const enteredCenterFromOutside = this.detentArmed && absVal <= CENTER_HIT_THRESHOLD;
      const flippedSign =
        this.lastNonZeroSign !== 0 && sign !== 0 && sign !== this.lastNonZeroSign && this.detentArmed;

      if (enteredCenterFromOutside || flippedSign) {
        const now = Date.now();
        if (now - this.lastDetentTime >= DETENT_COOLDOWN_MS) {
          crossedCenter = true;
          this.lastDetentTime = now;
        }
        this.detentArmed = false;
      }

      if (absVal >= CENTER_ARM_THRESHOLD) {
        this.detentArmed = true;
      }
      if (sign !== 0) {
        this.lastNonZeroSign = sign;
      }
    }

    this.value = nextValue;
    const meta = this.emitMeta;
    meta.rawDeg = this.lastRawAngle;
    meta.source = source;
    meta.crossedCenter = crossedCenter;
    this.onChange(nextValue, meta);
  }
}
