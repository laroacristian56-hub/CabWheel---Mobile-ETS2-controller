import {
  clamp,
  computeSpeedSteeringScale,
  dampValue,
  moveTowardClamped,
  stepAutoCenter,
  unwrapAngleDelta,
  wheelAngleToNormalized,
} from '../core/input-math';
import type { WheelDragMode } from '../core/protocol';

export interface WheelMeta {
  angleDeg: number;
  value: number;
  isDragging: boolean;
  crossedCenter: boolean;
}

export interface WheelControllerOptions {
  wheelEl: HTMLElement;
  getLockDeg: () => number;
  getDeadzone: () => number;
  getSensitivity: () => number;
  getInvert: () => boolean;
  getAutoCenter: () => boolean;
  getAutoCenterSpeed: () => number;
  isEnabled?: () => boolean;
  getLinearity?: () => number;
  getSmoothing?: () => number;
  getMaxDegPerSec?: () => number;
  getDragMode?: () => WheelDragMode;
  getSwipeFactor?: () => number;
  getSpeedKmh?: () => number;
  getSpeedSensitive?: () => boolean;
  regripPauseMs?: number;
  onChange: (value: number, meta: WheelMeta) => void;
}

const RAD_TO_DEG = 180 / Math.PI;
const MIN_RADIUS_SQ = 676; // 26px dead hub radius to protect center Horn button and avoid center flicker
const MIN_WHEEL_RADIUS = 40;
const GRAB_DEADBAND_DEG = 2.5;
const GRAB_DEADBAND_PX = 4;
const MAX_ROTARY_STEP_DEG = 28; // Prevents wild angle spikes if thumb slips near the inner hub
const RIM_REFERENCE_RATIO = 0.85;
const MIN_RIM_SCALE = 0.25;
const DEFAULT_SWIPE_FACTOR = 1.45;
const SMART_SIDE_RIM_START = 0.45;
const SMART_SIDE_RIM_SPAN = 0.35;
const SMART_BOTTOM_CUTOFF = 0.35;
const SMART_ARC_WEIGHT = 0.75;
const DEFAULT_REGRIP_PAUSE_MS = 140;
const HOLD_JITTER_DEG = 0.35;
const HOLD_JITTER_PX = 0.6;
const CENTER_ARM_THRESHOLD = 0.08;
const CENTER_HIT_THRESHOLD = 0.015;
const DETENT_COOLDOWN_MS = 120;

const defaultIsEnabled = (): boolean => true;
const defaultGetLinearity = (): number => 0.45;
const defaultGetSmoothing = (): number => 0.42;
const defaultGetMaxDegPerSec = (): number => 420;
const defaultGetDragMode = (): WheelDragMode => 'rotary';
const defaultGetSwipeFactor = (): number => DEFAULT_SWIPE_FACTOR;
const defaultGetSpeedKmh = (): number => 0;
const defaultGetSpeedSensitive = (): boolean => false;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class WheelController {
  private readonly wheelEl: HTMLElement;
  private readonly getLockDeg: () => number;
  private readonly getDeadzone: () => number;
  private readonly getSensitivity: () => number;
  private readonly getInvert: () => boolean;
  private readonly getAutoCenter: () => boolean;
  private readonly getAutoCenterSpeed: () => number;
  private readonly isEnabled: () => boolean;
  private readonly getLinearity: () => number;
  private readonly getSmoothing: () => number;
  private readonly getMaxDegPerSec: () => number;
  private readonly getDragMode: () => WheelDragMode;
  private readonly getSwipeFactor: () => number;
  private readonly getSpeedKmh: () => number;
  private readonly getSpeedSensitive: () => boolean;
  private readonly regripPauseMs: number;
  private readonly onChange: (value: number, meta: WheelMeta) => void;

  private bound = false;
  private targetAngleDeg = 0;
  private angleDeg = 0;
  private value = 0;

  private centerX = 0;
  private centerY = 0;
  private wheelRadius = MIN_WHEEL_RADIUS;
  private lastPointerAngleDeg = 0;
  private hasLastPointerAngle = false;

  private grabDeadbandPassed = false;
  private grabAccumulatedDeg = 0;
  private grabAccumulatedPx = 0;
  private jitterAccumDeg = 0;
  private jitterAccumPx = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private lastReleaseTimeMs = -Infinity;

  private activeTouchId: number | null = null;
  private activePointerId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private lastNonZeroSign: -1 | 0 | 1 = 0;
  private detentArmed = false;
  private lastDetentTime = -Infinity;

  // Reused metadata object to minimize GC pressure during drag and rAF loops.
  private readonly meta: WheelMeta = {
    angleDeg: 0,
    value: 0,
    isDragging: false,
    crossedCenter: false,
  };

  constructor(options: WheelControllerOptions) {
    this.wheelEl = options.wheelEl;
    this.getLockDeg = options.getLockDeg;
    this.getDeadzone = options.getDeadzone;
    this.getSensitivity = options.getSensitivity;
    this.getInvert = options.getInvert;
    this.getAutoCenter = options.getAutoCenter;
    this.getAutoCenterSpeed = options.getAutoCenterSpeed;
    this.isEnabled = options.isEnabled ?? defaultIsEnabled;
    this.getLinearity = options.getLinearity ?? defaultGetLinearity;
    this.getSmoothing = options.getSmoothing ?? defaultGetSmoothing;
    this.getMaxDegPerSec = options.getMaxDegPerSec ?? defaultGetMaxDegPerSec;
    this.getDragMode = options.getDragMode ?? defaultGetDragMode;
    this.getSwipeFactor = options.getSwipeFactor ?? defaultGetSwipeFactor;
    this.getSpeedKmh = options.getSpeedKmh ?? defaultGetSpeedKmh;
    this.getSpeedSensitive = options.getSpeedSensitive ?? defaultGetSpeedSensitive;
    this.regripPauseMs =
      options.regripPauseMs !== undefined && Number.isFinite(options.regripPauseMs)
        ? Math.max(0, options.regripPauseMs)
        : DEFAULT_REGRIP_PAUSE_MS;
    this.onChange = options.onChange;
  }

  bind(): void {
    if (this.bound) return;
    this.bound = true;

    this.wheelEl.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });

    this.wheelEl.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.cacheCenter();
      });
      this.resizeObserver.observe(this.wheelEl);
    }
  }

  destroy(): void {
    if (!this.bound) return;
    this.bound = false;

    if (this.resizeObserver !== null) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.wheelEl.removeEventListener('touchstart', this.handleTouchStart);
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);

    this.wheelEl.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.activeTouchId = null;
    this.activePointerId = null;
    this.hasLastPointerAngle = false;
    this.grabDeadbandPassed = false;
    this.grabAccumulatedDeg = 0;
    this.grabAccumulatedPx = 0;
    this.jitterAccumDeg = 0;
    this.jitterAccumPx = 0;
  }

  setAngle(deg: number): void {
    const halfLock = this.getHalfLockDeg();
    const nextAngle = clamp(deg, -halfLock, halfLock);
    this.targetAngleDeg = Object.is(nextAngle, -0) ? 0 : nextAngle;
    this.applyAngle(nextAngle, true);
  }

  reset(): void {
    this.activeTouchId = null;
    this.activePointerId = null;
    this.hasLastPointerAngle = false;
    this.grabDeadbandPassed = false;
    this.grabAccumulatedDeg = 0;
    this.grabAccumulatedPx = 0;
    this.jitterAccumDeg = 0;
    this.jitterAccumPx = 0;
    this.lastReleaseTimeMs = -Infinity;
    this.lastDetentTime = -Infinity;
    this.detentArmed = false;
    this.lastNonZeroSign = 0;
    this.targetAngleDeg = 0;
    this.angleDeg = 0;
    this.value = 0;
    this.meta.angleDeg = 0;
    this.meta.value = 0;
    this.meta.isDragging = false;
    this.meta.crossedCenter = false;
    this.onChange(0, this.meta);
  }

  /**
   * Advances target smoothing and auto-centering. Called from the UI's single rAF loop.
   * Returns true if the displayed wheel angle changed.
   */
  step(dtSec: number): boolean {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return false;

    const dragging = this.isActive();
    if (!dragging && this.getAutoCenter() && this.targetAngleDeg !== 0) {
      if (nowMs() - this.lastReleaseTimeMs >= this.regripPauseMs) {
        this.targetAngleDeg = stepAutoCenter(
          this.targetAngleDeg,
          dtSec,
          this.getAutoCenterSpeed()
        );
      }
    }

    if (this.angleDeg === this.targetAngleDeg) return false;

    const smoothing = clamp(this.getSmoothing(), 0, 0.85);
    const smoothed = dampValue(this.angleDeg, this.targetAngleDeg, dtSec, smoothing);
    const maxDegPerSec = clamp(this.getMaxDegPerSec(), 180, 900);
    let nextAngle = moveTowardClamped(this.angleDeg, smoothed, maxDegPerSec * dtSec);

    if (this.targetAngleDeg === 0 && Math.abs(nextAngle) < 0.15) {
      nextAngle = 0;
    } else if (Math.abs(this.targetAngleDeg - nextAngle) < 0.05) {
      nextAngle = this.targetAngleDeg;
    }

    if (nextAngle === this.angleDeg) return false;

    this.applyAngle(nextAngle, dragging);
    return true;
  }

  getAngleDeg(): number {
    return this.angleDeg;
  }

  getTargetAngleDeg(): number {
    return this.targetAngleDeg;
  }

  getValue(): number {
    return this.value;
  }

  isActive(): boolean {
    return this.activeTouchId !== null || this.activePointerId !== null;
  }

  private getHalfLockDeg(): number {
    const lockDeg = this.getLockDeg();
    const safeLock = Number.isFinite(lockDeg) ? clamp(lockDeg, 180, 900) : 900;
    return safeLock / 2;
  }

  private cacheCenter(): void {
    const rect = this.wheelEl.getBoundingClientRect();
    this.centerX = rect.left + rect.width * 0.5;
    this.centerY = rect.top + rect.height * 0.5;
    this.wheelRadius = Math.max(MIN_WHEEL_RADIUS, Math.min(rect.width, rect.height) * 0.5);
  }

  private computePointerPolar(
    clientX: number,
    clientY: number
  ): { angleDeg: number; dist: number } | null {
    const dx = clientX - this.centerX;
    const dy = clientY - this.centerY;
    const distSq = dx * dx + dy * dy;
    if (distSq < MIN_RADIUS_SQ) return null;
    return {
      angleDeg: Math.atan2(dy, dx) * RAD_TO_DEG,
      dist: Math.sqrt(distSq),
    };
  }

  private beginDragAt(clientX: number, clientY: number): void {
    this.cacheCenter();
    this.grabDeadbandPassed = false;
    this.grabAccumulatedDeg = 0;
    this.grabAccumulatedPx = 0;
    this.jitterAccumDeg = 0;
    this.jitterAccumPx = 0;
    this.lastClientX = clientX;
    this.lastClientY = clientY;

    const polar = this.computePointerPolar(clientX, clientY);
    if (polar !== null) {
      this.lastPointerAngleDeg = polar.angleDeg;
      this.hasLastPointerAngle = true;
    } else {
      this.hasLastPointerAngle = false;
    }
  }

  private moveDragTo(clientX: number, clientY: number): void {
    if (!this.isEnabled()) {
      this.endDrag();
      return;
    }

    const dragMode = this.getDragMode();
    if (dragMode === 'smart' || dragMode === 'horizontal') {
      const dx = clientX - this.lastClientX;
      const dy = clientY - this.lastClientY;
      this.lastClientX = clientX;
      this.lastClientY = clientY;

      let rawDeltaPx = dx;
      if (dragMode === 'smart') {
        const rx = clientX - this.centerX;
        const ry = clientY - this.centerY;
        const radius = Math.max(MIN_WHEEL_RADIUS, this.wheelRadius);
        const sideGate =
          ry <= radius * SMART_BOTTOM_CUTOFF
            ? clamp((Math.abs(rx) / radius - SMART_SIDE_RIM_START) / SMART_SIDE_RIM_SPAN, 0, 1)
            : 0;
        const arcPx = sideGate * Math.sign(rx) * dy * SMART_ARC_WEIGHT;
        rawDeltaPx = dx + arcPx;
      }

      if (rawDeltaPx === 0) return;

      let effectiveDeltaPx: number;
      if (!this.grabDeadbandPassed) {
        this.grabAccumulatedPx += rawDeltaPx;
        if (Math.abs(this.grabAccumulatedPx) < GRAB_DEADBAND_PX) return;
        this.grabDeadbandPassed = true;
        effectiveDeltaPx =
          this.grabAccumulatedPx - Math.sign(this.grabAccumulatedPx) * GRAB_DEADBAND_PX;
      } else if (Math.abs(rawDeltaPx) < HOLD_JITTER_PX) {
        this.jitterAccumPx += rawDeltaPx;
        if (Math.abs(this.jitterAccumPx) < HOLD_JITTER_PX) return;
        effectiveDeltaPx = this.jitterAccumPx;
        this.jitterAccumPx = 0;
      } else {
        effectiveDeltaPx = rawDeltaPx + this.jitterAccumPx;
        this.jitterAccumPx = 0;
      }

      const halfLock = this.getHalfLockDeg();
      const swipeFactor = clamp(this.getSwipeFactor(), 0.8, 2.4);
      const travelPx = Math.max(1, this.wheelRadius * swipeFactor);
      const nextTarget = clamp(
        this.targetAngleDeg + (effectiveDeltaPx / travelPx) * halfLock,
        -halfLock,
        halfLock
      );
      this.targetAngleDeg = Object.is(nextTarget, -0) ? 0 : nextTarget;
      return;
    }

    const polar = this.computePointerPolar(clientX, clientY);
    if (polar === null) return;

    if (!this.hasLastPointerAngle) {
      this.lastPointerAngleDeg = polar.angleDeg;
      this.hasLastPointerAngle = true;
      return;
    }

    const rawDelta = clamp(
      unwrapAngleDelta(this.lastPointerAngleDeg, polar.angleDeg),
      -MAX_ROTARY_STEP_DEG,
      MAX_ROTARY_STEP_DEG
    );
    this.lastPointerAngleDeg = polar.angleDeg;

    if (rawDelta === 0) return;

    let effectiveDelta: number;
    if (!this.grabDeadbandPassed) {
      this.grabAccumulatedDeg += rawDelta;
      if (Math.abs(this.grabAccumulatedDeg) < GRAB_DEADBAND_DEG) return;
      this.grabDeadbandPassed = true;
      effectiveDelta =
        this.grabAccumulatedDeg - Math.sign(this.grabAccumulatedDeg) * GRAB_DEADBAND_DEG;
    } else if (Math.abs(rawDelta) < HOLD_JITTER_DEG) {
      this.jitterAccumDeg += rawDelta;
      if (Math.abs(this.jitterAccumDeg) < HOLD_JITTER_DEG) return;
      effectiveDelta = this.jitterAccumDeg;
      this.jitterAccumDeg = 0;
    } else {
      effectiveDelta = rawDelta + this.jitterAccumDeg;
      this.jitterAccumDeg = 0;
    }

    const rimScale = clamp(
      polar.dist / (this.wheelRadius * RIM_REFERENCE_RATIO),
      MIN_RIM_SCALE,
      1.0
    );
    const halfLock = this.getHalfLockDeg();
    const nextTarget = clamp(this.targetAngleDeg + effectiveDelta * rimScale, -halfLock, halfLock);
    this.targetAngleDeg = Object.is(nextTarget, -0) ? 0 : nextTarget;
  }

  private endDrag(): void {
    this.activeTouchId = null;
    this.activePointerId = null;
    this.hasLastPointerAngle = false;
    this.grabDeadbandPassed = false;
    this.grabAccumulatedDeg = 0;
    this.grabAccumulatedPx = 0;
    this.jitterAccumDeg = 0;
    this.jitterAccumPx = 0;
    this.lastReleaseTimeMs = nowMs();
    this.meta.angleDeg = this.angleDeg;
    this.meta.value = this.value;
    this.meta.isDragging = false;
    this.meta.crossedCenter = false;
    this.onChange(this.value, this.meta);
  }

  private applyAngle(nextAngle: number, checkDetent: boolean): void {
    const baseSensitivity = this.getSensitivity();
    const speedScale = this.getSpeedSensitive()
      ? computeSpeedSteeringScale(this.getSpeedKmh())
      : 1.0;
    const normalized = wheelAngleToNormalized(
      nextAngle,
      this.getHalfLockDeg() * 2,
      this.getDeadzone(),
      baseSensitivity * speedScale,
      this.getInvert(),
      this.getLinearity()
    );

    let crossedCenter = false;
    if (checkDetent) {
      const absVal = Math.abs(normalized);
      const sign: -1 | 0 | 1 =
        normalized > CENTER_HIT_THRESHOLD ? 1 : normalized < -CENTER_HIT_THRESHOLD ? -1 : 0;

      const enteredCenterFromOutside = this.detentArmed && absVal <= CENTER_HIT_THRESHOLD;
      const flippedSign =
        this.lastNonZeroSign !== 0 && sign !== 0 && sign !== this.lastNonZeroSign && this.detentArmed;

      if (enteredCenterFromOutside || flippedSign) {
        const now = nowMs();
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
    } else if (nextAngle === 0) {
      this.detentArmed = false;
      this.lastNonZeroSign = 0;
    }

    this.angleDeg = Object.is(nextAngle, -0) ? 0 : nextAngle;
    this.value = normalized;
    this.meta.angleDeg = this.angleDeg;
    this.meta.value = normalized;
    this.meta.isDragging = this.isActive();
    this.meta.crossedCenter = crossedCenter;
    this.onChange(normalized, this.meta);
  }

  private isTouchTargetInsideWheel(target: EventTarget | null | undefined): boolean {
    if (target == null) return true;
    if (target === this.wheelEl) return true;
    if (typeof Node !== 'undefined') {
      return (
        target instanceof Node &&
        typeof this.wheelEl.contains === 'function' &&
        this.wheelEl.contains(target)
      );
    }
    if (typeof this.wheelEl.contains === 'function') {
      return Boolean(this.wheelEl.contains(target as Node));
    }
    return false;
  }

  private readonly handleTouchStart = (event: TouchEvent): void => {
    if (!this.isEnabled()) return;
    if (this.activeTouchId !== null) return;
    let matchedTouch: Touch | null = null;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const candidate = event.changedTouches[i];
      if (candidate && this.isTouchTargetInsideWheel(candidate.target)) {
        matchedTouch = candidate;
        break;
      }
    }
    if (!matchedTouch) return;
    event.preventDefault();
    this.activeTouchId = matchedTouch.identifier;
    this.beginDragAt(matchedTouch.clientX, matchedTouch.clientY);
  };

  private readonly handleTouchMove = (event: TouchEvent): void => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches[i];
      if (touch.identifier === this.activeTouchId) {
        event.preventDefault();
        this.moveDragTo(touch.clientX, touch.clientY);
        return;
      }
    }
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      if (event.changedTouches[i].identifier === this.activeTouchId) {
        this.endDrag();
        return;
      }
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.isEnabled()) return;
    if (event.pointerType === 'touch') return;
    if (this.activePointerId !== null) return;
    this.activePointerId = event.pointerId;
    try {
      this.wheelEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
    }
    this.beginDragAt(event.clientX, event.clientY);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (event.pointerId !== this.activePointerId) return;
    this.moveDragTo(event.clientX, event.clientY);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (event.pointerId !== this.activePointerId) return;
    this.endDrag();
  };

  private readonly handleResize = (): void => {
    if (this.isActive()) {
      this.cacheCenter();
    }
  };

  private readonly handleWindowBlur = (): void => {
    if (this.isActive()) {
      this.endDrag();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden' && this.isActive()) {
      this.endDrag();
    }
  };
}
