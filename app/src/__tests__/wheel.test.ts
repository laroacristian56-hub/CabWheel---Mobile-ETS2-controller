import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeSpeedSteeringScale,
  stepAutoCenter,
  unwrapAngleDelta,
  wheelAngleToNormalized,
} from '../core/input-math';
import type { WheelDragMode } from '../core/protocol';
import { DEFAULT_SETTINGS, STORAGE_KEY, loadConfig } from '../core/storage';
import { WheelController } from '../input/wheel';

describe('wheel math & multi-turn unwrap', () => {
  it('accumulates continuous multi-turn rotation cleanly across +-180 degrees', () => {
    // Simulate a full clockwise sweep starting from 12 o'clock (-90°)
    const samples = [-90, 0, 90, 170, -170, -90, 0, 90, 170, -170, -90];
    let angle = 0;
    for (let i = 1; i < samples.length; i++) {
      angle += unwrapAngleDelta(samples[i - 1], samples[i]);
    }
    expect(angle).toBeCloseTo(720, 6);
  });

  it('clamps lock-to-lock angle and normalizes symmetrically', () => {
    const lockDeg = 540;
    const halfLock = lockDeg / 2;
    expect(wheelAngleToNormalized(halfLock, lockDeg, 0, 1)).toBeCloseTo(1, 6);
    expect(wheelAngleToNormalized(-halfLock, lockDeg, 0, 1)).toBeCloseTo(-1, 6);
    expect(wheelAngleToNormalized(halfLock + 200, lockDeg, 0, 1)).toBe(1);
    expect(wheelAngleToNormalized(-halfLock - 200, lockDeg, 0, 1)).toBe(-1);
    expect(wheelAngleToNormalized(135, lockDeg, 0, 1, true)).toBeCloseTo(-0.5, 6);
  });

  it('auto-center spring converges smoothly to zero and snaps below 0.15 deg', () => {
    let angle = 270;
    for (let i = 0; i < 240; i++) {
      angle = stepAutoCenter(angle, 1 / 60, 0.18);
    }
    expect(angle).toBe(0);

    let negative = -200;
    const firstStep = stepAutoCenter(negative, 1 / 60, 0.18);
    expect(firstStep).toBeLessThan(0);
    expect(firstStep).toBeGreaterThan(negative);
    expect(stepAutoCenter(0.1, 1 / 60, 0.18)).toBe(0);
  });
});

describe('v1 -> v2 storage migration', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    vi.restoreAllMocks();
  });

  it('preserves existing v1 host, port, mode, and savedHosts while filling v2 defaults', () => {
    const store = new Map<string, string>();
    const v1Config = {
      host: '192.168.8.152',
      port: 8765,
      connectionMode: 'wifi',
      savedHosts: [
        {
          id: 'wifi:192.168.8.152:8765',
          label: 'Gaming PC',
          host: '192.168.8.152',
          port: 8765,
          mode: 'wifi',
          lastUsed: 1700000000000,
        },
      ],
      settings: {
        steeringMode: 'gyro',
        maxTiltDeg: 40,
        deadzone: 0.03,
        sensitivity: 1.2,
        invertGyro: true,
        swapPedals: false,
        hapticsEnabled: true,
        centerDetent: true,
        zeroOffset: -5,
        smoothing: 0.3,
      },
    };
    store.set(STORAGE_KEY, JSON.stringify(v1Config));

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
      },
    };

    const migrated = loadConfig();
    expect(STORAGE_KEY).toBe('ets2_wheel_config_v1');
    expect(migrated.host).toBe('192.168.8.152');
    expect(migrated.port).toBe(8765);
    expect(migrated.connectionMode).toBe('wifi');
    expect(migrated.savedHosts).toHaveLength(1);
    expect(migrated.savedHosts[0].label).toBe('Gaming PC');

    // Preserved v1 settings
    expect(migrated.settings.steeringMode).toBe('gyro');
    expect(migrated.settings.maxTiltDeg).toBe(40);
    expect(migrated.settings.deadzone).toBe(0.03);
    expect(migrated.settings.sensitivity).toBe(1.2);
    expect(migrated.settings.invertGyro).toBe(true);
    expect(migrated.settings.zeroOffset).toBe(-5);
    expect(migrated.settings.smoothing).toBe(0.3);

    // Populated v2/v6 defaults
    expect(migrated.settings.layoutMode).toBe(DEFAULT_SETTINGS.layoutMode);
    expect(migrated.settings.wheelLockDeg).toBe(900);
    expect(migrated.settings.steerLinearity).toBe(0.45);
    expect(migrated.settings.wheelSmoothing).toBe(0.42);
    expect(migrated.settings.wheelDragMode).toBe('rotary');
    expect(migrated.settings.wheelSwipeFactor).toBe(1.45);
    expect(migrated.settings.speedSensitiveSteering).toBe(true);
    expect(migrated.settings.wheelMaxDegPerSec).toBe(420);
    expect(migrated.settings.autoCenter).toBe(true);
    expect(migrated.settings.autoCenterSpeed).toBe(0.18);
    expect(migrated.settings.pedalDeadzone).toBe(0.02);
    expect(migrated.settings.pedalCurve).toBe(1.0);
    expect(migrated.settings.invertWheel).toBe(false);
    expect(migrated.settings.showClutch).toBe(false);
    expect(migrated.settings.shifterMode).toBe('hold');
    expect(migrated.settings.lowEndMode).toBe(false);
  });

  it('clamps out-of-range v2 settings and validates steering/layout/shifter modes', () => {
    const store = new Map<string, string>();
    store.set(
      STORAGE_KEY,
      JSON.stringify({
        host: '192.168.8.152',
        port: 8765,
        connectionMode: 'wifi',
        uiPresetVersion: 6,
        settings: {
          steeringMode: 'wheel',
          layoutMode: 'manual',
          transmissionType: 'sequential',
          shifterMode: 'tap',
          wheelDragMode: 'smart',
          wheelSwipeFactor: 9.0,
          maxTiltDeg: 5,
          wheelLockDeg: 1400,
          autoCenterSpeed: 5.0,
          pedalDeadzone: 0.9,
          pedalCurve: 0.1,
          sensitivity: 10.0,
        },
      })
    );

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
      },
    };

    const config = loadConfig();
    expect(config.settings.steeringMode).toBe('wheel');
    expect(config.settings.layoutMode).toBe('manual');
    expect(config.settings.transmissionType).toBe('sequential');
    expect(config.settings.shifterMode).toBe('tap');
    expect(config.settings.wheelDragMode).toBe('smart');
    expect(config.settings.wheelSwipeFactor).toBe(2.4);
    expect(config.settings.maxTiltDeg).toBe(20);
    expect(config.settings.wheelLockDeg).toBe(900);
    expect(config.settings.autoCenterSpeed).toBe(0.6);
    expect(config.settings.pedalDeadzone).toBe(0.15);
    expect(config.settings.pedalCurve).toBe(0.5);
    expect(config.settings.sensitivity).toBe(2.5);
  });
});

function createFakeEmitter() {
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  return {
    addEventListener(type: string, fn: (ev: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, ev: unknown) {
      listeners.get(type)?.forEach((fn) => fn(ev));
    },
  };
}

function setupWheelTestEnv(opts?: {
  enabled?: boolean;
  dragMode?: WheelDragMode;
  autoCenter?: boolean;
  smoothing?: number;
  swipeFactor?: number;
  speedKmh?: number;
  speedSensitive?: boolean;
  regripPauseMs?: number;
  containedTargets?: Set<unknown>;
}) {
  const winEmitter = createFakeEmitter();
  const docEmitter = createFakeEmitter();
  const elEmitter = createFakeEmitter();

  const rect = { left: 0, top: 0, width: 200, height: 200 }; // center (100,100), radius 100
  const containedTargets = opts?.containedTargets ?? new Set<unknown>();
  const wheelEl = {
    ...elEmitter,
    getBoundingClientRect: () => rect,
    setPointerCapture: () => {},
    contains: (node: unknown) => node === wheelEl || containedTargets.has(node),
  } as unknown as HTMLElement;

  const doc = {
    ...docEmitter,
    visibilityState: 'visible',
  };
  (globalThis as { window?: unknown }).window = winEmitter;
  (globalThis as { document?: unknown }).document = doc;

  let enabled = opts?.enabled ?? true;
  let dragMode: WheelDragMode = opts?.dragMode ?? 'rotary';
  let autoCenter = opts?.autoCenter ?? true;
  let smoothing = opts?.smoothing ?? 0.42;
  let swipeFactor = opts?.swipeFactor ?? 1.45;
  let speedKmh = opts?.speedKmh ?? 0;
  let speedSensitive = opts?.speedSensitive ?? false;
  const changes: Array<{ value: number; angleDeg: number; isDragging: boolean }> = [];

  const controller = new WheelController({
    wheelEl,
    getLockDeg: () => 900,
    getDeadzone: () => 0,
    getSensitivity: () => 1,
    getInvert: () => false,
    getAutoCenter: () => autoCenter,
    getAutoCenterSpeed: () => 0.18,
    isEnabled: () => enabled,
    getLinearity: () => 0.45,
    getSmoothing: () => smoothing,
    getMaxDegPerSec: () => 420,
    getDragMode: () => dragMode,
    getSwipeFactor: () => swipeFactor,
    getSpeedKmh: () => speedKmh,
    getSpeedSensitive: () => speedSensitive,
    regripPauseMs: opts?.regripPauseMs ?? 140,
    onChange: (value, meta) => {
      changes.push({ value, angleDeg: meta.angleDeg, isDragging: meta.isDragging });
    },
  });
  controller.bind();

  const touchStart = (x: number, y: number, id = 1, target?: unknown) => {
    const preventDefault = vi.fn();
    elEmitter.dispatch('touchstart', {
      changedTouches: [{ identifier: id, clientX: x, clientY: y, target }],
      preventDefault,
    });
    return preventDefault;
  };
  const touchStartMulti = (
    touches: Array<{ identifier: number; clientX: number; clientY: number; target?: unknown }>
  ) => {
    const preventDefault = vi.fn();
    elEmitter.dispatch('touchstart', {
      changedTouches: touches,
      preventDefault,
    });
    return preventDefault;
  };
  const touchMove = (x: number, y: number, id = 1) => {
    const preventDefault = vi.fn();
    winEmitter.dispatch('touchmove', {
      changedTouches: [{ identifier: id, clientX: x, clientY: y }],
      preventDefault,
    });
    return preventDefault;
  };
  const touchEnd = (id = 1) => {
    winEmitter.dispatch('touchend', {
      changedTouches: [{ identifier: id }],
    });
  };
  const touchCancel = (id = 1) => {
    winEmitter.dispatch('touchcancel', {
      changedTouches: [{ identifier: id }],
    });
  };

  return {
    controller,
    wheelEl,
    rect,
    winEmitter,
    docEmitter,
    doc,
    changes,
    touchStart,
    touchStartMulti,
    touchMove,
    touchEnd,
    touchCancel,
    setEnabled: (v: boolean) => {
      enabled = v;
    },
    setDragMode: (m: WheelDragMode) => {
      dragMode = m;
    },
    setAutoCenter: (v: boolean) => {
      autoCenter = v;
    },
    setSmoothing: (v: number) => {
      smoothing = v;
    },
    setSpeedKmh: (v: number) => {
      speedKmh = v;
    },
    setSpeedSensitive: (v: boolean) => {
      speedSensitive = v;
    },
    setSwipeFactor: (v: number) => {
      swipeFactor = v;
    },
  };
}

describe('WheelController', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalDocument = (globalThis as { document?: unknown }).document;

  afterEach(() => {
    vi.useRealTimers();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  it('ignores touches and does not preventDefault when disabled', () => {
    const env = setupWheelTestEnv({ enabled: false });
    const pd = env.touchStart(180, 100);
    expect(pd).not.toHaveBeenCalled();
    expect(env.controller.isActive()).toBe(false);
    env.touchMove(100, 180);
    expect(env.controller.getTargetAngleDeg()).toBe(0);
    env.controller.destroy();
  });

  it('enforces 26px inner hub radius guard', () => {
    const env = setupWheelTestEnv();
    // Center is (100,100); (120,100) is 20px away (< 26px)
    env.touchStart(120, 100);
    env.touchMove(80, 100); // 20px on opposite side (< 26px)
    expect(env.controller.getTargetAngleDeg()).toBe(0);
    env.touchEnd();
    env.controller.destroy();
  });

  it('applies rotary grab deadband and inner-vs-outer rim sensitivity damping', () => {
    const env = setupWheelTestEnv();

    // Small 2-degree jitter at outer rim (radius 90px) stays at 0 target
    env.touchStart(190, 100);
    const rad2 = (2 * Math.PI) / 180;
    env.touchMove(100 + 90 * Math.cos(rad2), 100 + 90 * Math.sin(rad2));
    expect(env.controller.getTargetAngleDeg()).toBe(0);
    env.touchEnd();

    // Outer rim 30° move (clamped to MAX_ROTARY_STEP_DEG = 28° per event minus 2.5° deadband)
    env.controller.reset();
    env.touchStart(190, 100); // dist = 90 >= 85 -> scale 1.0
    const rad30 = (30 * Math.PI) / 180;
    env.touchMove(100 + 90 * Math.cos(rad30), 100 + 90 * Math.sin(rad30));
    const outerTarget = env.controller.getTargetAngleDeg();
    expect(outerTarget).toBeCloseTo(28 - 2.5, 2);
    env.touchEnd();

    // Inner touch (dist = 35px < 85px) 30° move is damped compared to outer rim
    env.controller.reset();
    env.touchStart(135, 100);
    env.touchMove(100 + 35 * Math.cos(rad30), 100 + 35 * Math.sin(rad30));
    const innerTarget = env.controller.getTargetAngleDeg();
    expect(innerTarget).toBeGreaterThan(0);
    expect(innerTarget).toBeLessThan(outerTarget);
    env.touchEnd();

    // Huge accidental 150° slip across wheel in a single event is clamped to 28°
    env.controller.reset();
    env.touchStart(190, 100);
    const rad150 = (150 * Math.PI) / 180;
    env.touchMove(100 + 90 * Math.cos(rad150), 100 + 90 * Math.sin(rad150));
    expect(env.controller.getTargetAngleDeg()).toBeCloseTo(28 - 2.5, 2);
    env.touchEnd();

    env.controller.destroy();
  });

  it('supports horizontal swipe mode with 4px grab deadband and relative anchor', () => {
    const env = setupWheelTestEnv({ dragMode: 'horizontal' });
    env.touchStart(100, 100);

    // 3px jitter ignored
    env.touchMove(103, 100);
    expect(env.controller.getTargetAngleDeg()).toBe(0);

    // Slide right by 60px -> moves smoothly right relative to anchor
    env.touchMove(160, 100);
    const rightTarget = env.controller.getTargetAngleDeg();
    expect(rightTarget).toBeGreaterThan(0);

    // Dragging updates targetAngleDeg only; angleDeg moves when step() runs
    expect(env.controller.getAngleDeg()).toBe(0);
    env.controller.step(1 / 60);
    expect(env.controller.getAngleDeg()).toBeGreaterThan(0);
    expect(env.controller.getAngleDeg()).toBeLessThanOrEqual(rightTarget);

    env.touchEnd();
    env.controller.destroy();
  });

  it('pauses auto-center for regripPauseMs after release before decaying targetAngleDeg', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const env = setupWheelTestEnv({ autoCenter: true, regripPauseMs: 140 });
    env.controller.setAngle(180);

    // Simulate grab & release
    env.touchStart(190, 100);
    env.touchEnd();

    // Within 140ms pause window, targetAngleDeg stays held at 180°
    vi.advanceTimersByTime(100);
    env.controller.step(1 / 60);
    expect(env.controller.getTargetAngleDeg()).toBe(180);

    // After pause window expires, targetAngleDeg decays smoothly
    vi.advanceTimersByTime(60);
    env.controller.step(1 / 60);
    expect(env.controller.getTargetAngleDeg()).toBeLessThan(180);
    expect(env.controller.getTargetAngleDeg()).toBeGreaterThan(0);

    env.controller.destroy();
  });

  it('locks micro-jitter hold oscillations while allowing real turns smoothly', () => {
    const env = setupWheelTestEnv({ dragMode: 'rotary' });
    const radius = 90; // >= 78 -> rimScale = 1.0
    const atDeg = (deg: number): [number, number] => {
      const rad = (deg * Math.PI) / 180;
      return [100 + radius * Math.cos(rad), 100 + radius * Math.sin(rad)];
    };

    // Start drag and move clearly past the 2.5° grab deadband to 20°
    env.touchStart(...atDeg(0));
    env.touchMove(...atDeg(20));
    const heldTarget = env.controller.getTargetAngleDeg();
    expect(heldTarget).toBeCloseTo(20 - 2.5, 4);

    // Tiny alternating ±0.2° thumb-tremor oscillations keep targetAngleDeg rock-solid
    for (let i = 0; i < 10; i++) {
      env.touchMove(...atDeg(20.2));
      expect(env.controller.getTargetAngleDeg()).toBe(heldTarget);
      env.touchMove(...atDeg(20.0));
      expect(env.controller.getTargetAngleDeg()).toBe(heldTarget);
    }

    // Two small same-direction +0.2° steps accumulate to +0.4° (>= 0.35°) and advance
    env.touchMove(...atDeg(20.2));
    expect(env.controller.getTargetAngleDeg()).toBe(heldTarget);
    env.touchMove(...atDeg(20.4));
    expect(env.controller.getTargetAngleDeg()).toBeCloseTo(heldTarget + 0.4, 4);

    // Real 2° turn moves smoothly
    const afterAccum = env.controller.getTargetAngleDeg();
    env.touchMove(...atDeg(22.4));
    expect(env.controller.getTargetAngleDeg()).toBeCloseTo(afterAccum + 2.0, 4);

    env.touchEnd();
    env.controller.destroy();
  });

  it('uses monotonic performance.now() for regripPauseMs immune to Date.now() jumps', () => {
    vi.useFakeTimers();
    let perfNow = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => perfNow);
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    try {
      const env = setupWheelTestEnv({ autoCenter: true, regripPauseMs: 140 });
      env.controller.setAngle(180);

      env.touchStart(190, 100);
      env.touchEnd();

      // Jump wall-clock Date.now() forward by 1 hour while monotonic time only advances 80ms
      dateSpy.mockReturnValue(1_700_003_600_000);
      perfNow = 1080;
      env.controller.step(1 / 60);
      expect(env.controller.getTargetAngleDeg()).toBe(180);

      // Jump wall-clock Date.now() backward by 1 day while monotonic time crosses 140ms
      dateSpy.mockReturnValue(1_699_900_000_000);
      perfNow = 1150;
      env.controller.step(1 / 60);
      expect(env.controller.getTargetAngleDeg()).toBeLessThan(180);
      expect(env.controller.getTargetAngleDeg()).toBeGreaterThan(0);

      env.controller.destroy();
    } finally {
      perfSpy.mockRestore();
      dateSpy.mockRestore();
    }
  });

  it('isolates wheel touch from pedal/blinker touches and active finger replacement', () => {
    const pedalTarget = { role: 'pedal' };
    const wheelRimTarget = { role: 'wheel-rim' };
    const env = setupWheelTestEnv({ containedTargets: new Set([wheelRimTarget]) });

    // Touch solely on a pedal target is ignored
    const pdPedalOnly = env.touchStart(190, 100, 10, pedalTarget);
    expect(pdPedalOnly).not.toHaveBeenCalled();
    expect(env.controller.isActive()).toBe(false);

    // Multi-touch batch: pedal touch first, wheel touch second -> picks wheel touch (id 2)
    const pdMulti = env.touchStartMulti([
      { identifier: 1, clientX: 190, clientY: 100, target: pedalTarget },
      { identifier: 2, clientX: 190, clientY: 100, target: wheelRimTarget },
    ]);
    expect(pdMulti).toHaveBeenCalledTimes(1);
    expect(env.controller.isActive()).toBe(true);

    // Another wheel touch (id 3) arriving while id 2 is held does NOT steal control
    const pdSecondWheel = env.touchStart(100, 190, 3, wheelRimTarget);
    expect(pdSecondWheel).not.toHaveBeenCalled();

    // Moves and release from non-owner ids (1, 3) are ignored
    const rad30 = (30 * Math.PI) / 180;
    env.touchMove(100 + 90 * Math.cos(rad30), 100 + 90 * Math.sin(rad30), 3);
    expect(env.controller.getTargetAngleDeg()).toBe(0);
    env.touchEnd(1);
    env.touchEnd(3);
    expect(env.controller.isActive()).toBe(true);

    // Owner touch (id 2) steers and releases cleanly
    env.touchMove(100 + 90 * Math.cos(rad30), 100 + 90 * Math.sin(rad30), 2);
    expect(env.controller.getTargetAngleDeg()).toBeCloseTo(28 - 2.5, 2);
    env.touchEnd(2);
    expect(env.controller.isActive()).toBe(false);

    env.controller.destroy();
  });

  it('enters regrip pause on touchcancel, blur, and visibilitychange while reset snaps to 0', () => {
    vi.useFakeTimers();
    let perfNow = 2000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => perfNow);

    try {
      const env = setupWheelTestEnv({ autoCenter: true, regripPauseMs: 140 });

      // touchcancel holds angle during pause window
      env.controller.setAngle(120);
      env.touchStart(190, 100, 5);
      env.touchCancel(5);
      expect(env.controller.isActive()).toBe(false);
      expect(env.controller.getTargetAngleDeg()).toBe(120);
      perfNow += 100;
      env.controller.step(1 / 60);
      expect(env.controller.getTargetAngleDeg()).toBe(120);

      // window blur holds angle during pause window
      env.touchStart(190, 100, 6);
      env.winEmitter.dispatch('blur', {});
      expect(env.controller.isActive()).toBe(false);
      perfNow += 100;
      env.controller.step(1 / 60);
      expect(env.controller.getTargetAngleDeg()).toBe(120);

      // visibilitychange to hidden holds angle during pause window
      env.touchStart(190, 100, 7);
      env.doc.visibilityState = 'hidden';
      env.docEmitter.dispatch('visibilitychange', {});
      expect(env.controller.isActive()).toBe(false);
      perfNow += 100;
      env.controller.step(1 / 60);
      expect(env.controller.getTargetAngleDeg()).toBe(120);

      // Explicit reset snaps immediately to 0
      env.controller.reset();
      expect(env.controller.getTargetAngleDeg()).toBe(0);
      expect(env.controller.getAngleDeg()).toBe(0);

      env.controller.destroy();
    } finally {
      perfSpy.mockRestore();
    }
  });

  it('observes wheelEl with ResizeObserver and disconnects on destroy', () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    let callback: ResizeObserverCallback | null = null;
    const originalRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;

    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
    }

    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
    try {
      const env = setupWheelTestEnv();
      expect(observe).toHaveBeenCalledWith(env.wheelEl);

      // Trigger a resize callback and verify it refreshes cached bounds cleanly
      env.rect.width = 400;
      env.rect.height = 400;
      expect(callback).not.toBeNull();
      callback!([] as ResizeObserverEntry[], {} as ResizeObserver);

      env.controller.destroy();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (originalRO === undefined) {
        delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
      } else {
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = originalRO;
      }
    }
  });

  it('supports smart mode: straight swipe across center, bottom swipe, side-rim arc, and jitter lock', () => {
    const env = setupWheelTestEnv({ dragMode: 'smart', swipeFactor: 1.45 });

    // Straight horizontal swipe directly across exact center (100,100) has zero dead hole and no sign flip
    env.touchStart(70, 100);
    env.touchMove(100, 100); // crosses exact center!
    const midTarget = env.controller.getTargetAngleDeg();
    expect(midTarget).toBeGreaterThan(0);
    env.touchMove(140, 100);
    const rightTarget = env.controller.getTargetAngleDeg();
    expect(rightTarget).toBeGreaterThan(midTarget);

    // Tiny ±0.3px thumb tremor stays locked rock-solid
    for (let i = 0; i < 6; i++) {
      env.touchMove(140.3, 100);
      expect(env.controller.getTargetAngleDeg()).toBe(rightTarget);
      env.touchMove(140.0, 100);
      expect(env.controller.getTargetAngleDeg()).toBe(rightTarget);
    }
    env.touchEnd();

    // Bottom half horizontal swipe still obeys Left = Left, Right = Right (never inverted)
    env.controller.reset();
    env.touchStart(100, 175);
    env.touchMove(150, 175);
    expect(env.controller.getTargetAngleDeg()).toBeGreaterThan(0);
    env.touchEnd();

    // Right side-rim downward arc (rx = +85px, dy > 0) turns RIGHT smoothly
    env.controller.reset();
    env.touchStart(185, 80);
    env.touchMove(185, 120);
    expect(env.controller.getTargetAngleDeg()).toBeGreaterThan(0);
    env.touchEnd();

    // Left side-rim upward arc (rx = -85px, dy < 0) turns RIGHT smoothly
    env.controller.reset();
    env.touchStart(15, 120);
    env.touchMove(15, 80);
    expect(env.controller.getTargetAngleDeg()).toBeGreaterThan(0);
    env.touchEnd();

    env.controller.destroy();
  });

  it('scales steering smoothly with speed-sensitive mode while preserving full lock', () => {
    expect(computeSpeedSteeringScale(0)).toBe(1);
    expect(computeSpeedSteeringScale(25)).toBe(1);
    expect(computeSpeedSteeringScale(67.5)).toBeCloseTo(0.86, 4);
    expect(computeSpeedSteeringScale(110)).toBeCloseTo(0.72, 4);
    expect(computeSpeedSteeringScale(180)).toBeCloseTo(0.72, 4);
    expect(computeSpeedSteeringScale(Number.NaN)).toBe(1);
    expect(computeSpeedSteeringScale(-10)).toBe(1);

    const env = setupWheelTestEnv({ dragMode: 'smart', speedSensitive: true, speedKmh: 0 });
    env.controller.setAngle(225); // 50% physical lock
    const lowSpeedVal = env.controller.getValue();

    env.setSpeedKmh(95);
    env.controller.setAngle(225);
    const highSpeedVal = env.controller.getValue();
    expect(highSpeedVal).toBeGreaterThan(0);
    expect(highSpeedVal).toBeLessThan(lowSpeedVal);

    // Full lock remains 100% reachable even at highway speed
    env.controller.setAngle(450);
    expect(env.controller.getValue()).toBeCloseTo(1.0, 5);
    env.controller.destroy();
  });

  it('respects configurable wheelSwipeFactor and jitter lock in horizontal mode', () => {
    const env = setupWheelTestEnv({ dragMode: 'horizontal', swipeFactor: 1.0 });
    env.touchStart(100, 100);
    env.touchMove(150, 100);
    const tightTarget = env.controller.getTargetAngleDeg();
    env.touchEnd();

    env.controller.reset();
    env.setSwipeFactor(2.0);
    env.touchStart(100, 100);
    env.touchMove(150, 100);
    const wideTarget = env.controller.getTargetAngleDeg();
    expect(wideTarget).toBeCloseTo(tightTarget * 0.5, 4);

    // Sub-threshold jitter stays locked
    for (let i = 0; i < 4; i++) {
      env.touchMove(150.25, 100);
      expect(env.controller.getTargetAngleDeg()).toBe(wideTarget);
      env.touchMove(150.0, 100);
      expect(env.controller.getTargetAngleDeg()).toBe(wideTarget);
    }
    env.touchEnd();
    env.controller.destroy();
  });
});
