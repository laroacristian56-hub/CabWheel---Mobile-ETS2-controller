import type { AxisState } from './protocol';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min <= 0 && max >= 0 ? 0 : min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function applyDeadzone(value: number, deadzone: number): number {
  const dz = clamp(deadzone, 0, 0.9);
  const v = clamp(value, -1, 1);
  const mag = Math.abs(v);
  if (mag <= dz) return 0;
  const scaled = (mag - dz) / (1 - dz);
  return v < 0 ? -scaled : scaled;
}

/**
 * Applies a sign-preserving power curve for steering feel.
 * - sensitivity = 1.0 -> linear
 * - sensitivity > 1.0 -> stronger initial response (exponent < 1)
 * - sensitivity < 1.0 -> gentler center response (exponent > 1)
 */
export function applySensitivityCurve(value: number, sensitivity: number): number {
  const v = clamp(value, -1, 1);
  if (v === 0) return 0;
  const sens = clamp(sensitivity, 0.25, 3.0);
  const exponent = 1 / sens;
  const curved = Math.pow(Math.abs(v), exponent);
  return v < 0 ? -curved : curved;
}

/**
 * Shortest signed angular difference (currentDeg - zeroDeg) in (-180, 180].
 */
export function normalizeAngleDelta(currentDeg: number, zeroDeg: number): number {
  if (!Number.isFinite(currentDeg) || !Number.isFinite(zeroDeg)) return 0;
  let delta = ((currentDeg - zeroDeg) % 360 + 540) % 360 - 180;
  if (delta <= -180) delta += 360;
  return Object.is(delta, -0) ? 0 : delta;
}

/**
 * Truck-friendly progressive steering curve preserving sign.
 * - linearity = 0.0 -> linear (exponent 1.0)
 * - linearity = 0.5 -> |x|^1.5
 * - linearity = 1.0 -> |x|^2.0 (heavy highway center)
 */
export function applyProgressiveCurve(value: number, linearity: number): number {
  const v = clamp(value, -1, 1);
  if (v === 0) return 0;
  const l = clamp(linearity, 0, 1);
  if (l === 0) return Object.is(v, -0) ? 0 : v;
  const curved = Math.pow(Math.abs(v), 1 + l);
  return v < 0 ? -curved : curved;
}

/**
 * Frame-rate independent exponential smoothing filter.
 * smoothing = 0 -> immediate; higher smoothing -> heavier damping.
 */
export function dampValue(
  current: number,
  target: number,
  dtSec: number,
  smoothing: number
): number {
  if (!Number.isFinite(target)) return Number.isFinite(current) ? current : 0;
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(smoothing) || smoothing <= 0) {
    return Object.is(target, -0) ? 0 : target;
  }
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return Object.is(current, -0) ? 0 : current;
  }
  const rate = 2.0 + (1 - clamp(smoothing, 0, 0.95)) * 28.0;
  const alpha = 1 - Math.exp(-rate * dtSec);
  const next = current + (target - current) * alpha;
  if (Math.abs(target - next) < 0.0005) {
    return Object.is(target, -0) ? 0 : target;
  }
  return Object.is(next, -0) ? 0 : next;
}

/**
 * Moves `current` toward `target` by at most `maxDelta`.
 */
export function moveTowardClamped(current: number, target: number, maxDelta: number): number {
  if (!Number.isFinite(target)) return Number.isFinite(current) ? current : 0;
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(maxDelta) || maxDelta <= 0) {
    return Object.is(current, -0) ? 0 : current;
  }
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) {
    return Object.is(target, -0) ? 0 : target;
  }
  const next = current + Math.sign(diff) * maxDelta;
  return Object.is(next, -0) ? 0 : next;
}

export interface GyroSteeringOptions {
  zeroOffset: number;
  maxTiltDeg: number;
  deadzone?: number;
  sensitivity?: number;
  linearity?: number;
  invert?: boolean;
}

export function computeGyroSteering(rawDeg: number, opts: GyroSteeringOptions): number {
  const maxTilt = Math.max(5, Number.isFinite(opts.maxTiltDeg) ? opts.maxTiltDeg : 45);
  const delta = normalizeAngleDelta(rawDeg, opts.zeroOffset);
  let normalized = clamp(delta / maxTilt, -1, 1);
  if (opts.invert) {
    normalized = -normalized;
  }
  const deadzoned = applyDeadzone(normalized, opts.deadzone ?? 0.02);
  const progressive =
    opts.linearity !== undefined ? applyProgressiveCurve(deadzoned, opts.linearity) : deadzoned;
  const sens = opts.sensitivity ?? 1.0;
  const curved = sens !== 1.0 ? applySensitivityCurve(progressive, sens) : progressive;
  const result = clamp(curved, -1, 1);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Vertical touch pedal value: 0.0 at bottom of element, 1.0 at top.
 */
export function computePedalValue(clientY: number, rectTop: number, rectHeight: number): number {
  if (!Number.isFinite(clientY) || !Number.isFinite(rectTop) || !Number.isFinite(rectHeight) || rectHeight <= 0) {
    return 0;
  }
  const ratio = 1 - (clientY - rectTop) / rectHeight;
  const result = clamp(ratio, 0, 1);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Horizontal steering slider value: -1.0 at left edge, 0.0 at center, +1.0 at right edge.
 */
export function computeSliderSteering(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  deadzone: number = 0.02,
  sensitivity: number = 1.0,
  linearity?: number
): number {
  if (!Number.isFinite(clientX) || !Number.isFinite(rectLeft) || !Number.isFinite(rectWidth) || rectWidth <= 0) {
    return 0;
  }
  const raw = ((clientX - rectLeft) / rectWidth) * 2 - 1;
  const deadzoned = applyDeadzone(raw, deadzone);
  const progressive =
    linearity !== undefined ? applyProgressiveCurve(deadzoned, linearity) : deadzoned;
  const curved = sensitivity !== 1.0 ? applySensitivityCurve(progressive, sensitivity) : progressive;
  const result = clamp(curved, -1, 1);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Exponential smoothing filter.
 * smoothing = 0 -> immediate (no lag); smoothing = 0.9 -> heavy smoothing.
 */
export function lowPassFilter(previous: number, target: number, smoothing: number): number {
  if (!Number.isFinite(target)) return Number.isFinite(previous) ? previous : 0;
  if (!Number.isFinite(previous)) return target;
  const alpha = clamp(smoothing, 0, 0.95);
  const result = previous * alpha + target * (1 - alpha);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Selects the steering tilt axis for DeviceOrientationEvent based on screen angle.
 * - Landscape primary (90°): beta
 * - Landscape secondary (270° / -90°): -beta
 * - Portrait (0°): gamma (fallback for desktop testing)
 * - Portrait upside-down (180°): -gamma
 */
export function getLandscapeTiltAxis(
  event: { beta: number | null; gamma: number | null },
  screenAngle: number
): number | null {
  const normalized = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90) {
    return typeof event.beta === 'number' && Number.isFinite(event.beta)
      ? (Object.is(event.beta, -0) ? 0 : event.beta)
      : null;
  }
  if (normalized === 270) {
    if (typeof event.beta !== 'number' || !Number.isFinite(event.beta)) return null;
    const v = -event.beta;
    return Object.is(v, -0) ? 0 : v;
  }
  if (normalized === 180) {
    if (typeof event.gamma !== 'number' || !Number.isFinite(event.gamma)) return null;
    const v = -event.gamma;
    return Object.is(v, -0) ? 0 : v;
  }
  return typeof event.gamma === 'number' && Number.isFinite(event.gamma)
    ? (Object.is(event.gamma, -0) ? 0 : event.gamma)
    : null;
}

/**
 * Applies deadzone and power curve shaping to a normalized [0, 1] pedal input.
 * - curve = 1.0 -> linear
 * - curve > 1.0 -> softer initial travel (more precision near idle)
 * - curve < 1.0 -> stronger initial bite
 */
export function applyPedalCurve(raw: number, deadzone: number, curve: number): number {
  const v = clamp(raw, 0, 1);
  const dz = clamp(deadzone, 0, 0.9);
  if (v <= dz) return 0;
  const scaled = (v - dz) / (1 - dz);
  const safeCurve = clamp(curve, 0.25, 4.0);
  const curved = safeCurve === 1 ? scaled : Math.pow(scaled, safeCurve);
  const result = clamp(curved, 0, 1);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Shortest signed angular delta (nextDeg - prevDeg) in (-180, 180] for continuous multi-turn unwrapping.
 */
export function unwrapAngleDelta(prevDeg: number, nextDeg: number): number {
  return normalizeAngleDelta(nextDeg, prevDeg);
}

/**
 * Maps a rotary steering wheel angle in [-lockDeg/2, +lockDeg/2] to normalized [-1, 1].
 */
export function wheelAngleToNormalized(
  angleDeg: number,
  lockDeg: number,
  deadzone: number,
  curve: number,
  invert: boolean = false,
  linearity?: number
): number {
  const halfLock = Math.max(10, Number.isFinite(lockDeg) ? lockDeg / 2 : 450);
  let normalized = clamp(angleDeg / halfLock, -1, 1);
  if (invert) {
    normalized = -normalized;
  }
  const deadzoned = applyDeadzone(normalized, deadzone);
  const progressive =
    linearity !== undefined ? applyProgressiveCurve(deadzoned, linearity) : deadzoned;
  const curved =
    linearity !== undefined
      ? curve !== 1.0
        ? applySensitivityCurve(progressive, curve)
        : progressive
      : applySensitivityCurve(deadzoned, curve);
  const result = clamp(curved, -1, 1);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Gentle telemetry-driven steering scale for highway stability.
 * - 0..25 km/h  -> 1.0 (full agile response for parking/intersections)
 * - 25..110 km/h -> smoothly eases down to 0.72 (steadier highway tracking)
 */
export function computeSpeedSteeringScale(speedKmh: number): number {
  if (!Number.isFinite(speedKmh) || speedKmh <= 25) return 1.0;
  const t = clamp((speedKmh - 25) / 85, 0, 1);
  return 1.0 - t * 0.28;
}

/**
 * Smoothly returns a wheel angle toward 0° using exponential decay and snaps to 0 below 0.15°.
 * `speed` is in [0.02, 0.60]; returnRate = 0.8 + speed * 7.5 gives a weighted truck feel (~2.15/s at 0.18).
 */
export function stepAutoCenter(currentDeg: number, dtSec: number, speed: number): number {
  if (!Number.isFinite(currentDeg) || Math.abs(currentDeg) < 0.15) return 0;
  if (!Number.isFinite(dtSec) || dtSec <= 0) return currentDeg;
  const clampedSpeed = clamp(speed, 0.02, 0.6);
  const returnRate = 0.8 + clampedSpeed * 7.5;
  const next = currentDeg * Math.exp(-returnRate * dtSec);
  if (Math.abs(next) < 0.15) return 0;
  return Object.is(next, -0) ? 0 : next;
}

export function hasSignificantDelta(
  a: Omit<AxisState, 'clutch' | 'camera'> & { clutch?: number; camera?: number },
  b: Omit<AxisState, 'clutch' | 'camera'> & { clutch?: number; camera?: number },
  threshold: number = 0.005
): boolean {
  const eps = Math.max(0, Number.isFinite(threshold) ? threshold : 0.005);
  return (
    Math.abs(a.steer - b.steer) >= eps ||
    Math.abs(a.gas - b.gas) >= eps ||
    Math.abs(a.brake - b.brake) >= eps ||
    Math.abs((a.clutch ?? 0) - (b.clutch ?? 0)) >= eps ||
    Math.abs((a.camera ?? 0) - (b.camera ?? 0)) >= eps
  );
}
