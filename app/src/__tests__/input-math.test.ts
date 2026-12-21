import { describe, expect, it } from 'vitest';
import {
  applyDeadzone,
  applyPedalCurve,
  applyProgressiveCurve,
  applySensitivityCurve,
  clamp,
  computeGyroSteering,
  computePedalValue,
  computeSliderSteering,
  dampValue,
  getLandscapeTiltAxis,
  hasSignificantDelta,
  lowPassFilter,
  moveTowardClamped,
  normalizeAngleDelta,
  stepAutoCenter,
  unwrapAngleDelta,
  wheelAngleToNormalized,
} from '../core/input-math';

describe('clamp', () => {
  it('clamps values within range and handles non-finite numbers', () => {
    expect(clamp(0.5, -1, 1)).toBe(0.5);
    expect(clamp(-2, -1, 1)).toBe(-1);
    expect(clamp(3, -1, 1)).toBe(1);
    expect(clamp(Number.NaN, -1, 1)).toBe(0);
    expect(clamp(Number.POSITIVE_INFINITY, 0, 1)).toBe(0);
  });
});

describe('applyDeadzone', () => {
  it('zeroes small inputs and rescales outside the deadzone smoothly', () => {
    expect(applyDeadzone(0.01, 0.05)).toBe(0);
    expect(applyDeadzone(-0.05, 0.05)).toBe(0);
    expect(applyDeadzone(1, 0.1)).toBeCloseTo(1, 6);
    expect(applyDeadzone(-1, 0.1)).toBeCloseTo(-1, 6);
    expect(applyDeadzone(0.55, 0.1)).toBeCloseTo(0.5, 6);
    expect(applyDeadzone(-0.55, 0.1)).toBeCloseTo(-0.5, 6);
  });
});

describe('applySensitivityCurve', () => {
  it('is linear at 1.0 and preserves sign for curved sensitivities', () => {
    expect(applySensitivityCurve(0.5, 1.0)).toBeCloseTo(0.5, 6);
    expect(applySensitivityCurve(-0.5, 1.0)).toBeCloseTo(-0.5, 6);
    expect(applySensitivityCurve(0, 2.0)).toBe(0);

    // Higher sensitivity boosts small deflections
    expect(applySensitivityCurve(0.25, 2.0)).toBeCloseTo(0.5, 6);
    expect(applySensitivityCurve(-0.25, 2.0)).toBeCloseTo(-0.5, 6);

    // Lower sensitivity softens center deflections
    expect(applySensitivityCurve(0.5, 0.5)).toBeCloseTo(0.25, 6);
    expect(applySensitivityCurve(-0.5, 0.5)).toBeCloseTo(-0.25, 6);
  });
});

describe('normalizeAngleDelta', () => {
  it('wraps cleanly across the +-180 degree boundary', () => {
    expect(normalizeAngleDelta(10, 0)).toBe(10);
    expect(normalizeAngleDelta(-10, 0)).toBe(-10);
    expect(normalizeAngleDelta(-175, 175)).toBeCloseTo(10, 6);
    expect(normalizeAngleDelta(175, -175)).toBeCloseTo(-10, 6);
    expect(normalizeAngleDelta(180, 0)).toBe(180);
    expect(normalizeAngleDelta(360, 0)).toBe(0);
  });
});

describe('computeGyroSteering', () => {
  it('computes normalized steering with zeroOffset, wrap, deadzone, sensitivity, and invert', () => {
    // At zero offset -> 0
    expect(computeGyroSteering(10, { zeroOffset: 10, maxTiltDeg: 45 })).toBe(0);

    // Within default 0.02 deadzone (< 0.9 deg for 45 deg max) -> 0
    expect(computeGyroSteering(0.5, { zeroOffset: 0, maxTiltDeg: 45 })).toBe(0);

    // Full lock right / left
    expect(computeGyroSteering(45, { zeroOffset: 0, maxTiltDeg: 45 })).toBeCloseTo(1, 6);
    expect(computeGyroSteering(-45, { zeroOffset: 0, maxTiltDeg: 45 })).toBeCloseTo(-1, 6);

    // Over-tilt clamps to +-1
    expect(computeGyroSteering(80, { zeroOffset: 0, maxTiltDeg: 45 })).toBe(1);
    expect(computeGyroSteering(-80, { zeroOffset: 0, maxTiltDeg: 45 })).toBe(-1);

    // Wrap around +-180 boundary
    expect(computeGyroSteering(-170, { zeroOffset: 170, maxTiltDeg: 40, deadzone: 0 })).toBeCloseTo(0.5, 6);
    expect(computeGyroSteering(170, { zeroOffset: -170, maxTiltDeg: 40, deadzone: 0 })).toBeCloseTo(-0.5, 6);

    // Invert flips sign
    expect(
      computeGyroSteering(22.5, { zeroOffset: 0, maxTiltDeg: 45, deadzone: 0, invert: true })
    ).toBeCloseTo(-0.5, 6);
  });
});

describe('computePedalValue', () => {
  it('maps bottom of track to 0.0 and top to 1.0, clamped', () => {
    expect(computePedalValue(300, 100, 200)).toBe(0);
    expect(computePedalValue(200, 100, 200)).toBeCloseTo(0.5, 6);
    expect(computePedalValue(100, 100, 200)).toBe(1);
    expect(computePedalValue(50, 100, 200)).toBe(1);
    expect(computePedalValue(400, 100, 200)).toBe(0);
    expect(computePedalValue(100, 100, 0)).toBe(0);
  });
});

describe('computeSliderSteering', () => {
  it('maps left edge to -1, center to 0, right edge to +1', () => {
    expect(computeSliderSteering(100, 100, 200, 0, 1)).toBe(-1);
    expect(computeSliderSteering(200, 100, 200, 0, 1)).toBe(0);
    expect(computeSliderSteering(300, 100, 200, 0, 1)).toBe(1);
    expect(computeSliderSteering(250, 100, 200, 0, 1)).toBeCloseTo(0.5, 6);
    expect(computeSliderSteering(50, 100, 200, 0, 1)).toBe(-1);
    expect(computeSliderSteering(400, 100, 200, 0, 1)).toBe(1);
  });
});

describe('lowPassFilter', () => {
  it('smooths proportionally and handles smoothing=0 instantaneously', () => {
    expect(lowPassFilter(0, 1, 0)).toBe(1);
    expect(lowPassFilter(0, 1, 0.5)).toBeCloseTo(0.5, 6);
    expect(lowPassFilter(0, 1, 0.75)).toBeCloseTo(0.25, 6);
    expect(lowPassFilter(0.5, Number.NaN, 0.5)).toBe(0.5);
  });
});

describe('getLandscapeTiltAxis', () => {
  it('selects beta in landscape with proper sign and falls back to gamma in portrait', () => {
    expect(getLandscapeTiltAxis({ beta: 15, gamma: 40 }, 90)).toBe(15);
    expect(getLandscapeTiltAxis({ beta: 15, gamma: 40 }, 270)).toBe(-15);
    expect(getLandscapeTiltAxis({ beta: 15, gamma: 40 }, -90)).toBe(-15);
    expect(getLandscapeTiltAxis({ beta: 15, gamma: 40 }, 0)).toBe(40);
    expect(getLandscapeTiltAxis({ beta: 15, gamma: 40 }, 180)).toBe(-40);
    expect(getLandscapeTiltAxis({ beta: null, gamma: 40 }, 90)).toBeNull();
  });
});

describe('applyPedalCurve', () => {
  it('clamps, applies deadzone, and shapes pedal response curve', () => {
    expect(applyPedalCurve(-0.2, 0.05, 1)).toBe(0);
    expect(applyPedalCurve(0.05, 0.05, 1)).toBe(0);
    expect(applyPedalCurve(1.4, 0.1, 2.0)).toBe(1);
    expect(applyPedalCurve(0.55, 0.1, 1.0)).toBeCloseTo(0.5, 6);
    expect(applyPedalCurve(0.55, 0.1, 2.0)).toBeCloseTo(0.25, 6);
    expect(applyPedalCurve(0.325, 0.1, 0.5)).toBeCloseTo(0.5, 6);
  });
});

describe('unwrapAngleDelta', () => {
  it('returns the shortest signed delta in (-180, 180]', () => {
    expect(unwrapAngleDelta(175, -175)).toBeCloseTo(10, 6);
    expect(unwrapAngleDelta(-175, 175)).toBeCloseTo(-10, 6);
    expect(unwrapAngleDelta(0, 180)).toBe(180);
    expect(unwrapAngleDelta(0, -180)).toBe(180);
    expect(unwrapAngleDelta(90, 90)).toBe(0);
  });
});

describe('wheelAngleToNormalized', () => {
  it('maps [-lockDeg/2, +lockDeg/2] to [-1, 1] with deadzone, curve, and invert', () => {
    expect(wheelAngleToNormalized(0, 540, 0.02, 1.0)).toBe(0);
    expect(wheelAngleToNormalized(270, 540, 0, 1.0)).toBeCloseTo(1, 6);
    expect(wheelAngleToNormalized(-270, 540, 0, 1.0)).toBeCloseTo(-1, 6);
    expect(wheelAngleToNormalized(400, 540, 0, 1.0)).toBe(1);
    expect(wheelAngleToNormalized(-400, 540, 0, 1.0)).toBe(-1);
    expect(wheelAngleToNormalized(135, 540, 0, 1.0, true)).toBeCloseTo(-0.5, 6);
    expect(wheelAngleToNormalized(3, 540, 0.02, 1.0)).toBe(0);
    expect(wheelAngleToNormalized(67.5, 540, 0, 2.0)).toBeCloseTo(0.5, 6);
  });
});

describe('applyProgressiveCurve', () => {
  it('preserves endpoints and softens center as linearity increases', () => {
    expect(applyProgressiveCurve(0, 0.5)).toBe(0);
    expect(applyProgressiveCurve(1, 1)).toBe(1);
    expect(applyProgressiveCurve(-1, 1)).toBe(-1);
    expect(applyProgressiveCurve(0.5, 0)).toBeCloseTo(0.5, 6);
    expect(applyProgressiveCurve(-0.5, 0)).toBeCloseTo(-0.5, 6);

    const midLinear = applyProgressiveCurve(0.5, 0);
    const midTruck = applyProgressiveCurve(0.5, 0.45);
    const midHeavy = applyProgressiveCurve(0.5, 1.0);
    expect(midTruck).toBeLessThan(midLinear);
    expect(midHeavy).toBeCloseTo(0.25, 6);
    expect(applyProgressiveCurve(-0.5, 1.0)).toBeCloseTo(-0.25, 6);
    expect(midHeavy).toBeLessThan(midTruck);
  });
});

describe('dampValue', () => {
  it('is frame-rate independent across 20Hz, 60Hz, and 120Hz', () => {
    const simulate = (hz: number, durationSec: number, smoothing: number): number => {
      const steps = Math.round(hz * durationSec);
      const dt = 1 / hz;
      let val = 0;
      for (let i = 0; i < steps; i++) {
        val = dampValue(val, 1, dt, smoothing);
      }
      return val;
    };

    const at20 = simulate(20, 0.25, 0.42);
    const at60 = simulate(60, 0.25, 0.42);
    const at120 = simulate(120, 0.25, 0.42);
    expect(Math.abs(at20 - at60)).toBeLessThan(0.01);
    expect(Math.abs(at60 - at120)).toBeLessThan(0.01);

    // Zero smoothing jumps immediately
    expect(dampValue(0, 0.8, 0.016, 0)).toBe(0.8);
    // Snaps to target within 0.0005
    expect(dampValue(0.9999, 1.0, 0.016, 0.5)).toBe(1.0);
  });
});

describe('moveTowardClamped', () => {
  it('caps maximum per-step change and lands cleanly on target', () => {
    expect(moveTowardClamped(0, 100, 15)).toBe(15);
    expect(moveTowardClamped(0, -100, 15)).toBe(-15);
    expect(moveTowardClamped(90, 100, 15)).toBe(100);
    expect(moveTowardClamped(-90, -100, 15)).toBe(-100);
    expect(moveTowardClamped(5, 10, 0)).toBe(5);
  });
});

describe('stepAutoCenter', () => {
  it('exponentially decays with softened weighted return rate and snaps below 0.15 degrees', () => {
    const after1 = stepAutoCenter(180, 0.016, 0.18);
    // returnRate = 0.8 + 0.18 * 7.5 = 2.15/s -> exp(-2.15 * 0.016) * 180 ≈ 173.91°
    expect(after1).toBeCloseTo(180 * Math.exp(-2.15 * 0.016), 4);
    expect(after1).toBeGreaterThan(0);
    expect(after1).toBeLessThan(180);

    const afterFaster = stepAutoCenter(180, 0.016, 0.5);
    expect(afterFaster).toBeLessThan(after1);

    expect(stepAutoCenter(0.14, 0.016, 0.18)).toBe(0);
    expect(stepAutoCenter(-0.14, 0.016, 0.18)).toBe(0);

    const neg = stepAutoCenter(-90, 0.05, 0.18);
    expect(neg).toBeLessThan(0);
    expect(neg).toBeGreaterThan(-90);
    expect(stepAutoCenter(90, 0, 0.18)).toBe(90);
  });
});

describe('hasSignificantDelta', () => {
  it('uses default threshold 0.005 and detects any axis change including clutch', () => {
    expect(
      hasSignificantDelta(
        { steer: 0, gas: 0, brake: 0, clutch: 0 },
        { steer: 0.004, gas: 0, brake: 0, clutch: 0.004 }
      )
    ).toBe(false);
    expect(
      hasSignificantDelta(
        { steer: 0, gas: 0, brake: 0, clutch: 0 },
        { steer: 0.005, gas: 0, brake: 0, clutch: 0 }
      )
    ).toBe(true);
    expect(
      hasSignificantDelta(
        { steer: 0, gas: 0.5, brake: 0, clutch: 0 },
        { steer: 0, gas: 0.51, brake: 0, clutch: 0 }
      )
    ).toBe(true);
    expect(
      hasSignificantDelta(
        { steer: 0, gas: 0, brake: 0.2, clutch: 0 },
        { steer: 0, gas: 0, brake: 0.21, clutch: 0 }
      )
    ).toBe(true);
    expect(
      hasSignificantDelta(
        { steer: 0, gas: 0, brake: 0, clutch: 0.1 },
        { steer: 0, gas: 0, brake: 0, clutch: 0.106 }
      )
    ).toBe(true);
  });
});
