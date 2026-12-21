import {
  ConnectionMode,
  DEFAULT_PORT,
  LayoutMode,
  ShifterMode,
  SpeedUnit,
  SteeringMode,
  TransmissionType,
  WheelDragMode,
  normalizeHost,
} from './protocol';

export interface SavedHost {
  id: string;
  label: string;
  host: string;
  port: number;
  mode: ConnectionMode;
  lastUsed: number;
}

export interface ControllerSettings {
  steeringMode: SteeringMode;
  layoutMode: LayoutMode;
  transmissionType: TransmissionType;
  maxTiltDeg: number;
  wheelLockDeg: number;
  autoCenter: boolean;
  /** Smoothing factor in [0.02, 0.60] mapped to exponential return rate (0.8 + speed * 7.5). */
  autoCenterSpeed: number;
  deadzone: number;
  pedalDeadzone: number;
  pedalCurve: number;
  sensitivity: number;
  steerLinearity: number;
  wheelSmoothing: number;
  wheelDragMode: WheelDragMode;
  wheelSwipeFactor: number;
  wheelMaxDegPerSec: number;
  speedSensitiveSteering: boolean;
  autoRightMirror: boolean;
  autoRightMirrorTaps: 1 | 3;
  invertGyro: boolean;
  invertWheel: boolean;
  swapPedals: boolean;
  showClutch: boolean;
  shifterMode: ShifterMode;
  hapticsEnabled: boolean;
  centerDetent: boolean;
  lowEndMode: boolean;
  zeroOffset: number;
  smoothing: number;
  speedUnit: SpeedUnit;
}

export interface AppConfig {
  host: string;
  port: number;
  connectionMode: ConnectionMode;
  savedHosts: SavedHost[];
  settings: ControllerSettings;
  uiPresetVersion?: number;
}

export const CURRENT_UI_PRESET_VERSION = 6;

export const DEFAULT_SETTINGS: ControllerSettings = {
  steeringMode: 'gyro',
  layoutMode: 'all_in_one',
  transmissionType: 'h_shifter',
  maxTiltDeg: 45,
  wheelLockDeg: 900,
  autoCenter: true,
  autoCenterSpeed: 0.18,
  deadzone: 0.02,
  pedalDeadzone: 0.02,
  pedalCurve: 1.0,
  sensitivity: 1.0,
  steerLinearity: 0.45,
  wheelSmoothing: 0.42,
  wheelDragMode: 'rotary',
  wheelSwipeFactor: 1.45,
  wheelMaxDegPerSec: 420,
  speedSensitiveSteering: true,
  autoRightMirror: true,
  autoRightMirrorTaps: 3,
  invertGyro: false,
  invertWheel: false,
  swapPedals: false,
  showClutch: false,
  shifterMode: 'hold',
  hapticsEnabled: true,
  centerDetent: true,
  lowEndMode: false,
  zeroOffset: 0,
  smoothing: 0.25,
  speedUnit: 'kmh',
};

export const DEFAULT_CONFIG: AppConfig = {
  host: '',
  port: DEFAULT_PORT,
  connectionMode: 'wifi',
  savedHosts: [],
  settings: { ...DEFAULT_SETTINGS },
};

export const STORAGE_KEY = 'ets2_wheel_config_v1';
const MAX_SAVED_HOSTS = 12;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isConnectionMode(v: unknown): v is ConnectionMode {
  return v === 'wifi' || v === 'usb_tether' || v === 'usb_adb';
}

function isSteeringMode(v: unknown): v is SteeringMode {
  return v === 'gyro' || v === 'wheel' || v === 'slider';
}

function isLayoutMode(v: unknown): v is LayoutMode {
  return v === 'all_in_one' || v === 'classic' || v === 'manual' || v === 'wheel';
}

function isTransmissionType(v: unknown): v is TransmissionType {
  return v === 'auto' || v === 'sequential' || v === 'h_shifter';
}

function isShifterMode(v: unknown): v is ShifterMode {
  return v === 'hold' || v === 'tap';
}

function isWheelDragMode(v: unknown): v is WheelDragMode {
  return v === 'smart' || v === 'rotary' || v === 'horizontal';
}

function isSpeedUnit(v: unknown): v is SpeedUnit {
  return v === 'kmh' || v === 'mph';
}

function finiteNumber(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < min ? min : v > max ? max : v;
}

function sanitizeSettings(raw: unknown): ControllerSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    steeringMode: isSteeringMode(s.steeringMode) ? s.steeringMode : DEFAULT_SETTINGS.steeringMode,
    layoutMode: isLayoutMode(s.layoutMode) ? s.layoutMode : DEFAULT_SETTINGS.layoutMode,
    transmissionType: isTransmissionType(s.transmissionType)
      ? s.transmissionType
      : DEFAULT_SETTINGS.transmissionType,
    maxTiltDeg: finiteNumber(s.maxTiltDeg, DEFAULT_SETTINGS.maxTiltDeg, 20, 90),
    wheelLockDeg: finiteNumber(s.wheelLockDeg, DEFAULT_SETTINGS.wheelLockDeg, 180, 900),
    autoCenter: typeof s.autoCenter === 'boolean' ? s.autoCenter : DEFAULT_SETTINGS.autoCenter,
    autoCenterSpeed: finiteNumber(s.autoCenterSpeed, DEFAULT_SETTINGS.autoCenterSpeed, 0.02, 0.6),
    deadzone: finiteNumber(s.deadzone, DEFAULT_SETTINGS.deadzone, 0, 0.25),
    pedalDeadzone: finiteNumber(s.pedalDeadzone, DEFAULT_SETTINGS.pedalDeadzone, 0, 0.15),
    pedalCurve: finiteNumber(s.pedalCurve, DEFAULT_SETTINGS.pedalCurve, 0.5, 2.2),
    sensitivity: finiteNumber(s.sensitivity, DEFAULT_SETTINGS.sensitivity, 0.5, 2.5),
    steerLinearity: finiteNumber(s.steerLinearity, DEFAULT_SETTINGS.steerLinearity, 0, 1.0),
    wheelSmoothing: finiteNumber(s.wheelSmoothing, DEFAULT_SETTINGS.wheelSmoothing, 0, 0.85),
    wheelDragMode: isWheelDragMode(s.wheelDragMode) ? s.wheelDragMode : DEFAULT_SETTINGS.wheelDragMode,
    wheelSwipeFactor: finiteNumber(
      s.wheelSwipeFactor,
      DEFAULT_SETTINGS.wheelSwipeFactor,
      0.8,
      2.4
    ),
    wheelMaxDegPerSec: finiteNumber(
      s.wheelMaxDegPerSec,
      DEFAULT_SETTINGS.wheelMaxDegPerSec,
      180,
      900
    ),
    speedSensitiveSteering:
      typeof s.speedSensitiveSteering === 'boolean'
        ? s.speedSensitiveSteering
        : DEFAULT_SETTINGS.speedSensitiveSteering,
    autoRightMirror:
      typeof s.autoRightMirror === 'boolean'
        ? s.autoRightMirror
        : DEFAULT_SETTINGS.autoRightMirror,
    autoRightMirrorTaps: s.autoRightMirrorTaps === 1 || s.autoRightMirrorTaps === 3
      ? s.autoRightMirrorTaps
      : DEFAULT_SETTINGS.autoRightMirrorTaps,
    invertGyro: typeof s.invertGyro === 'boolean' ? s.invertGyro : DEFAULT_SETTINGS.invertGyro,
    invertWheel: typeof s.invertWheel === 'boolean' ? s.invertWheel : DEFAULT_SETTINGS.invertWheel,
    swapPedals: typeof s.swapPedals === 'boolean' ? s.swapPedals : DEFAULT_SETTINGS.swapPedals,
    showClutch: typeof s.showClutch === 'boolean' ? s.showClutch : DEFAULT_SETTINGS.showClutch,
    shifterMode: isShifterMode(s.shifterMode) ? s.shifterMode : DEFAULT_SETTINGS.shifterMode,
    hapticsEnabled:
      typeof s.hapticsEnabled === 'boolean' ? s.hapticsEnabled : DEFAULT_SETTINGS.hapticsEnabled,
    centerDetent:
      typeof s.centerDetent === 'boolean' ? s.centerDetent : DEFAULT_SETTINGS.centerDetent,
    lowEndMode: typeof s.lowEndMode === 'boolean' ? s.lowEndMode : DEFAULT_SETTINGS.lowEndMode,
    zeroOffset: finiteNumber(s.zeroOffset, DEFAULT_SETTINGS.zeroOffset, -180, 180),
    smoothing: finiteNumber(s.smoothing, DEFAULT_SETTINGS.smoothing, 0, 0.9),
    speedUnit: isSpeedUnit(s.speedUnit) ? s.speedUnit : DEFAULT_SETTINGS.speedUnit,
  };
}

function sanitizeSavedHost(raw: unknown): SavedHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const host = typeof r.host === 'string' ? normalizeHost(r.host) : '';
  if (!host) return null;
  const port = Math.trunc(finiteNumber(r.port, DEFAULT_PORT, 1, 65535));
  const mode = isConnectionMode(r.mode) ? r.mode : 'wifi';
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `${mode}:${host}:${port}`;
  const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : host;
  const lastUsed = typeof r.lastUsed === 'number' && Number.isFinite(r.lastUsed) ? r.lastUsed : 0;
  return { id, label, host, port, mode, lastUsed };
}

export function loadConfig(): AppConfig {
  const storage = getStorage();
  if (!storage) {
    return {
      ...DEFAULT_CONFIG,
      savedHosts: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(STORAGE_KEY);
  } catch {
    return {
      ...DEFAULT_CONFIG,
      savedHosts: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }

  if (!rawText) {
    return {
      ...DEFAULT_CONFIG,
      savedHosts: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }

  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const host = typeof parsed.host === 'string' ? normalizeHost(parsed.host) : '';
    const port = Math.trunc(finiteNumber(parsed.port, DEFAULT_PORT, 1, 65535));
    const connectionMode = isConnectionMode(parsed.connectionMode)
      ? parsed.connectionMode
      : DEFAULT_CONFIG.connectionMode;
    const savedHosts = Array.isArray(parsed.savedHosts)
      ? parsed.savedHosts
          .map(sanitizeSavedHost)
          .filter((item): item is SavedHost => item !== null)
          .sort((a, b) => b.lastUsed - a.lastUsed)
          .slice(0, MAX_SAVED_HOSTS)
      : [];

    const settings = sanitizeSettings(parsed.settings);
    const savedPresetVersion =
      typeof parsed.uiPresetVersion === 'number' ? parsed.uiPresetVersion : 1;
    // One-time v4 upgrade: default older configs to the reference-style 1-screen All-in-One layout
    // while keeping host, port, calibration, and saved hosts intact.
    if (savedPresetVersion < 4) {
      settings.layoutMode = 'all_in_one';
      if (!isTransmissionType((parsed.settings as Record<string, unknown> | undefined)?.transmissionType)) {
        settings.transmissionType = 'h_shifter';
      }
    }
    // One-time v6 upgrade: return default wheel drag mode to refined Rotary (circle) steering.
    if (savedPresetVersion < CURRENT_UI_PRESET_VERSION) {
      settings.wheelDragMode = 'rotary';
    }

    return {
      host,
      port,
      connectionMode,
      savedHosts,
      settings,
      uiPresetVersion: CURRENT_UI_PRESET_VERSION,
    };
  } catch {
    return {
      ...DEFAULT_CONFIG,
      savedHosts: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }
}

export function saveConfig(config: AppConfig): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota/security errors in restricted webviews.
  }
}

export function upsertSavedHost(
  config: AppConfig,
  entry: Omit<SavedHost, 'id' | 'lastUsed'>
): AppConfig {
  const host = normalizeHost(entry.host);
  if (!host) return config;
  const port = Math.trunc(finiteNumber(entry.port, DEFAULT_PORT, 1, 65535));
  const mode = entry.mode;
  const label = entry.label.trim() || host;
  const now = Date.now();
  const id = `${mode}:${host}:${port}`;

  const existing = config.savedHosts.filter(
    (h) => !(h.host === host && h.port === port && h.mode === mode)
  );
  const next: SavedHost = { id, label, host, port, mode, lastUsed: now };
  const savedHosts = [next, ...existing].slice(0, MAX_SAVED_HOSTS);

  return {
    ...config,
    host,
    port,
    connectionMode: mode,
    savedHosts,
  };
}

export function removeSavedHost(config: AppConfig, id: string): AppConfig {
  const savedHosts = config.savedHosts.filter((h) => h.id !== id);
  return {
    ...config,
    savedHosts,
  };
}
