export type ActionId =
  | 'left_blinker'
  | 'right_blinker'
  | 'hazards'
  | 'lights'
  | 'high_beam'
  | 'wipers'
  | 'engine'
  | 'handbrake'
  | 'cruise'
  | 'horn'
  | 'cam_in'
  | 'cam_out'
  | 'shift_up'
  | 'shift_down'
  | 'engine_brake'
  | 'retarder_up'
  | 'retarder_down'
  | 'diff_lock'
  | 'trailer_attach'
  | 'beacon'
  | 'axle_lift'
  | 'cruise_res'
  | 'mirror_toggle'
  | 'gear_r'
  | 'gear_1'
  | 'gear_2'
  | 'gear_3'
  | 'gear_4'
  | 'gear_5'
  | 'gear_6'
  | 'range_toggle'
  | 'splitter_toggle'
  | 'gear_n';

export interface ActionMeta {
  id: ActionId;
  label: string;
  shortLabel: string;
  keyHint: string;
  mode: 'tap' | 'hold';
  group: 'left' | 'center' | 'right' | 'truck' | 'shift' | 'gear';
}

export const ACTION_META: Record<ActionId, ActionMeta> = {
  left_blinker: {
    id: 'left_blinker',
    label: 'Left Indicator',
    shortLabel: 'L BLINK',
    keyHint: '[',
    mode: 'tap',
    group: 'left',
  },
  right_blinker: {
    id: 'right_blinker',
    label: 'Right Indicator',
    shortLabel: 'R BLINK',
    keyHint: ']',
    mode: 'tap',
    group: 'right',
  },
  hazards: {
    id: 'hazards',
    label: 'Hazard Lights',
    shortLabel: 'HAZARD',
    keyHint: 'f',
    mode: 'tap',
    group: 'left',
  },
  lights: {
    id: 'lights',
    label: 'Headlights Cycle',
    shortLabel: 'LIGHTS',
    keyHint: 'l',
    mode: 'tap',
    group: 'center',
  },
  high_beam: {
    id: 'high_beam',
    label: 'High Beams',
    shortLabel: 'HI BEAM',
    keyHint: 'k',
    mode: 'tap',
    group: 'center',
  },
  wipers: {
    id: 'wipers',
    label: 'Wipers Cycle',
    shortLabel: 'WIPERS',
    keyHint: 'p',
    mode: 'tap',
    group: 'center',
  },
  engine: {
    id: 'engine',
    label: 'Engine Start/Stop',
    shortLabel: 'ENGINE',
    keyHint: 'e',
    mode: 'tap',
    group: 'center',
  },
  handbrake: {
    id: 'handbrake',
    label: 'Parking Brake',
    shortLabel: 'PARK',
    keyHint: 'space',
    mode: 'tap',
    group: 'left',
  },
  cruise: {
    id: 'cruise',
    label: 'Cruise Control',
    shortLabel: 'CRUISE',
    keyHint: 'c',
    mode: 'tap',
    group: 'center',
  },
  horn: {
    id: 'horn',
    label: 'Air Horn',
    shortLabel: 'HORN',
    keyHint: 'n',
    mode: 'hold',
    group: 'center',
  },
  cam_in: {
    id: 'cam_in',
    label: 'Interior Camera',
    shortLabel: 'CAM 1',
    keyHint: '1',
    mode: 'tap',
    group: 'center',
  },
  cam_out: {
    id: 'cam_out',
    label: 'Chase Camera',
    shortLabel: 'CAM 2',
    keyHint: '2',
    mode: 'tap',
    group: 'center',
  },
  shift_up: {
    id: 'shift_up',
    label: 'Shift Up',
    shortLabel: 'SHIFT +',
    keyHint: 'shift',
    mode: 'tap',
    group: 'shift',
  },
  shift_down: {
    id: 'shift_down',
    label: 'Shift Down',
    shortLabel: 'SHIFT -',
    keyHint: 'ctrl',
    mode: 'tap',
    group: 'shift',
  },
  engine_brake: {
    id: 'engine_brake',
    label: 'Engine Brake',
    shortLabel: 'ENG BRK',
    keyHint: 'b',
    mode: 'tap',
    group: 'truck',
  },
  retarder_up: {
    id: 'retarder_up',
    label: 'Retarder Up',
    shortLabel: 'RET +',
    keyHint: ';',
    mode: 'tap',
    group: 'truck',
  },
  retarder_down: {
    id: 'retarder_down',
    label: 'Retarder Down',
    shortLabel: 'RET -',
    keyHint: "'",
    mode: 'tap',
    group: 'truck',
  },
  diff_lock: {
    id: 'diff_lock',
    label: 'Differential Lock',
    shortLabel: 'DIFF',
    keyHint: 'v',
    mode: 'tap',
    group: 'truck',
  },
  trailer_attach: {
    id: 'trailer_attach',
    label: 'Attach/Detach Trailer',
    shortLabel: 'TRAILER',
    keyHint: 't',
    mode: 'tap',
    group: 'truck',
  },
  beacon: {
    id: 'beacon',
    label: 'Beacon Lights',
    shortLabel: 'BEACON',
    keyHint: 'o',
    mode: 'tap',
    group: 'truck',
  },
  axle_lift: {
    id: 'axle_lift',
    label: 'Lift Axle',
    shortLabel: 'AXLE',
    keyHint: 'u',
    mode: 'tap',
    group: 'truck',
  },
  cruise_res: {
    id: 'cruise_res',
    label: 'Cruise Resume',
    shortLabel: 'CC RES',
    keyHint: 'r',
    mode: 'tap',
    group: 'truck',
  },
  mirror_toggle: {
    id: 'mirror_toggle',
    label: 'Virtual Side Mirrors',
    shortLabel: 'MIRROR',
    keyHint: 'f2',
    mode: 'tap',
    group: 'truck',
  },
  gear_r: {
    id: 'gear_r',
    label: 'Reverse Gear',
    shortLabel: 'R',
    keyHint: 'num0',
    mode: 'hold',
    group: 'gear',
  },
  gear_1: {
    id: 'gear_1',
    label: 'Gear 1',
    shortLabel: '1',
    keyHint: 'num1',
    mode: 'hold',
    group: 'gear',
  },
  gear_2: {
    id: 'gear_2',
    label: 'Gear 2',
    shortLabel: '2',
    keyHint: 'num2',
    mode: 'hold',
    group: 'gear',
  },
  gear_3: {
    id: 'gear_3',
    label: 'Gear 3',
    shortLabel: '3',
    keyHint: 'num3',
    mode: 'hold',
    group: 'gear',
  },
  gear_4: {
    id: 'gear_4',
    label: 'Gear 4',
    shortLabel: '4',
    keyHint: 'num4',
    mode: 'hold',
    group: 'gear',
  },
  gear_5: {
    id: 'gear_5',
    label: 'Gear 5',
    shortLabel: '5',
    keyHint: 'num5',
    mode: 'hold',
    group: 'gear',
  },
  gear_6: {
    id: 'gear_6',
    label: 'Gear 6',
    shortLabel: '6',
    keyHint: 'num6',
    mode: 'hold',
    group: 'gear',
  },
  range_toggle: {
    id: 'range_toggle',
    label: 'Range Toggle',
    shortLabel: 'RANGE',
    keyHint: 'num7',
    mode: 'tap',
    group: 'gear',
  },
  splitter_toggle: {
    id: 'splitter_toggle',
    label: 'Splitter Toggle',
    shortLabel: 'SPLIT',
    keyHint: 'num8',
    mode: 'tap',
    group: 'gear',
  },
  gear_n: {
    id: 'gear_n',
    label: 'Neutral',
    shortLabel: 'N',
    keyHint: 'num9',
    mode: 'tap',
    group: 'gear',
  },
};

export const ALL_ACTIONS: ActionId[] = [
  'left_blinker',
  'right_blinker',
  'hazards',
  'lights',
  'high_beam',
  'wipers',
  'engine',
  'handbrake',
  'cruise',
  'horn',
  'cam_in',
  'cam_out',
  'shift_up',
  'shift_down',
  'engine_brake',
  'retarder_up',
  'retarder_down',
  'diff_lock',
  'trailer_attach',
  'beacon',
  'axle_lift',
  'cruise_res',
  'mirror_toggle',
  'gear_r',
  'gear_1',
  'gear_2',
  'gear_3',
  'gear_4',
  'gear_5',
  'gear_6',
  'range_toggle',
  'splitter_toggle',
  'gear_n',
];

export const GEAR_ACTIONS: ActionId[] = [
  'gear_r',
  'gear_1',
  'gear_2',
  'gear_3',
  'gear_4',
  'gear_5',
  'gear_6',
  'gear_n',
  'range_toggle',
  'splitter_toggle',
];

export const TRUCK_ACTIONS: ActionId[] = [
  'engine_brake',
  'retarder_down',
  'retarder_up',
  'diff_lock',
  'trailer_attach',
  'beacon',
  'axle_lift',
  'cruise_res',
];

export const DASH_ACTIONS: ActionId[] = [
  'engine',
  'lights',
  'high_beam',
  'wipers',
  'cruise',
  'horn',
  'cam_in',
  'cam_out',
];

export type ConnectionMode = 'wifi' | 'usb_tether' | 'usb_adb';

export type SteeringMode = 'gyro' | 'wheel' | 'slider';

export type SteerFeelPreset = 'highway' | 'balanced' | 'responsive';

export type WheelDragMode = 'smart' | 'horizontal' | 'rotary';

export type LayoutMode = 'all_in_one' | 'classic' | 'manual' | 'wheel';

export type TransmissionType = 'auto' | 'sequential' | 'h_shifter';

export type ShifterMode = 'hold' | 'tap';

export type SpeedUnit = 'kmh' | 'mph';

export interface AxisState {
  steer: number;
  gas: number;
  brake: number;
  clutch: number;
  camera?: number;
}

export interface StatePacket {
  type: 'state';
  steer: number;
  gas: number;
  brake: number;
  clutch?: number;
  camera?: number;
  seq?: number;
}

export interface ButtonPacket {
  type: 'btn';
  action: ActionId;
  pressed: boolean;
}

export interface PingPacket {
  type: 'ping';
  t: number;
}

export interface HelloPacket {
  type: 'hello';
  client: 'ets2-wheel-android' | 'ets2-wheel-web';
  version: string;
  mode: ConnectionMode;
}

export interface ServerStatusPayload {
  connected?: boolean;
  gamepad_ready?: boolean;
  gamepad_backend?: string;
  keyboard_backend?: string;
  dry_run?: boolean;
  watchdog_ms?: number;
  message?: string;
  client_count?: number;
  telemetry_active?: boolean;
}

export interface TelemetryPacket {
  type: 'telemetry';
  active: boolean;
  paused?: boolean;
  speed_kmh?: number;
  speed_limit_kmh?: number;
  rpm?: number;
  rpm_max?: number;
  gear?: number;
  gear_label?: string;
  fuel_l?: number;
  fuel_cap_l?: number;
  fuel_pct?: number;
  fuel_range_km?: number;
  fuel_warning?: boolean;
  engine_on?: boolean;
  electric_on?: boolean;
  park_brake?: boolean;
  cruise_on?: boolean;
  cruise_kmh?: number;
  blinker_left?: boolean;
  blinker_right?: boolean;
  blinker_left_active?: boolean;
  blinker_right_active?: boolean;
  hazards?: boolean;
  lights_parking?: boolean;
  lights_beam_low?: boolean;
  lights_beam_high?: boolean;
  beacon?: boolean;
  wipers?: boolean;
  engine_brake?: boolean;
  retarder_level?: number;
  diff_lock?: boolean;
  axle_lift?: boolean;
  trailer_attached?: boolean;
  air_warning?: boolean;
  battery_warning?: boolean;
  water_temp_warning?: boolean;
}

export type ServerMessage =
  | { type: 'pong'; t: number; server_time?: number }
  | ({ type: 'status' } & ServerStatusPayload)
  | { type: 'ack'; seq?: number }
  | TelemetryPacket;

export const DEFAULT_PORT = 8765;
export const USB_ADB_HOST = '127.0.0.1';
export const CLIENT_VERSION = '3.0.0';

const clampUnit = (v: number, min: number, max: number): number => {
  if (!Number.isFinite(v)) return 0;
  return v < min ? min : v > max ? max : v;
};

const round4 = (v: number): number => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
};

const sanitizePort = (value: string | number | undefined, fallback: number): number => {
  const num = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (Number.isInteger(num) && num >= 1 && num <= 65535) {
    return num;
  }
  return fallback;
};

function stripSchemeAndPath(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const slashIdx = s.indexOf('/');
  if (slashIdx !== -1) {
    s = s.slice(0, slashIdx);
  }
  const queryIdx = s.indexOf('?');
  if (queryIdx !== -1) {
    s = s.slice(0, queryIdx);
  }
  const hashIdx = s.indexOf('#');
  if (hashIdx !== -1) {
    s = s.slice(0, hashIdx);
  }
  return s.trim();
}

export function normalizeHost(raw: string): string {
  const cleaned = stripSchemeAndPath(raw);
  if (!cleaned) return '';

  // Bracketed IPv6 e.g. [::1]:8765 or [::1]
  if (cleaned.startsWith('[')) {
    const closeIdx = cleaned.indexOf(']');
    if (closeIdx !== -1) {
      return cleaned.slice(0, closeIdx + 1);
    }
    return cleaned;
  }

  // Host:port (only if a single colon so bare IPv6 isn't truncated)
  const firstColon = cleaned.indexOf(':');
  const lastColon = cleaned.lastIndexOf(':');
  if (firstColon !== -1 && firstColon === lastColon) {
    return cleaned.slice(0, firstColon).trim();
  }

  return cleaned;
}

export function parseHostAndPort(
  raw: string,
  fallbackPort: number = DEFAULT_PORT
): { host: string; port: number } {
  const safeFallback = sanitizePort(fallbackPort, DEFAULT_PORT);
  const cleaned = stripSchemeAndPath(raw);
  if (!cleaned) {
    return { host: '', port: safeFallback };
  }

  // Bracketed IPv6 e.g. [::1]:8765
  if (cleaned.startsWith('[')) {
    const closeIdx = cleaned.indexOf(']');
    if (closeIdx !== -1) {
      const host = cleaned.slice(0, closeIdx + 1);
      const rest = cleaned.slice(closeIdx + 1);
      if (rest.startsWith(':')) {
        const port = sanitizePort(rest.slice(1), safeFallback);
        return { host, port };
      }
      return { host, port: safeFallback };
    }
    return { host: cleaned, port: safeFallback };
  }

  const firstColon = cleaned.indexOf(':');
  const lastColon = cleaned.lastIndexOf(':');
  if (firstColon !== -1 && firstColon === lastColon) {
    const host = cleaned.slice(0, firstColon).trim();
    const portPart = cleaned.slice(firstColon + 1).trim();
    const port = portPart ? sanitizePort(portPart, safeFallback) : safeFallback;
    return { host, port };
  }

  return { host: cleaned, port: safeFallback };
}

export function buildWsUrl(host: string, port: number): string {
  const normalized = normalizeHost(host);
  const safePort = sanitizePort(port, DEFAULT_PORT);
  if (!normalized) {
    return '';
  }
  return `ws://${normalized}:${safePort}`;
}

export function buildStatePacket(axes: AxisState, seq?: number): StatePacket {
  const packet: StatePacket = {
    type: 'state',
    steer: round4(clampUnit(axes.steer, -1, 1)),
    gas: round4(clampUnit(axes.gas, 0, 1)),
    brake: round4(clampUnit(axes.brake, 0, 1)),
    clutch: round4(clampUnit(axes.clutch ?? 0, 0, 1)),
    camera: round4(clampUnit(axes.camera ?? 0, -1, 1)),
  };
  if (seq !== undefined && Number.isFinite(seq)) {
    packet.seq = Math.trunc(seq);
  }
  return packet;
}

export function buildButtonPacket(action: ActionId, pressed: boolean): ButtonPacket {
  return {
    type: 'btn',
    action,
    pressed: Boolean(pressed),
  };
}

export function buildPingPacket(nowMs: number = Date.now()): PingPacket {
  return {
    type: 'ping',
    t: Math.round(nowMs),
  };
}

export function buildHelloPacket(
  isNative: boolean,
  mode: ConnectionMode,
  version: string = CLIENT_VERSION
): HelloPacket {
  return {
    type: 'hello',
    client: isNative ? 'ets2-wheel-android' : 'ets2-wheel-web',
    version,
    mode,
  };
}

export function parseServerMessage(raw: string): ServerMessage | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const type = obj.type;

  if (type === 'pong') {
    if (typeof obj.t !== 'number' || !Number.isFinite(obj.t)) {
      return null;
    }
    const msg: { type: 'pong'; t: number; server_time?: number } = {
      type: 'pong',
      t: obj.t,
    };
    if (typeof obj.server_time === 'number' && Number.isFinite(obj.server_time)) {
      msg.server_time = obj.server_time;
    }
    return msg;
  }

  if (type === 'ack') {
    const msg: { type: 'ack'; seq?: number } = { type: 'ack' };
    if (typeof obj.seq === 'number' && Number.isFinite(obj.seq)) {
      msg.seq = obj.seq;
    }
    return msg;
  }

  if (type === 'status') {
    const msg: { type: 'status' } & ServerStatusPayload = { type: 'status' };
    if (typeof obj.connected === 'boolean') msg.connected = obj.connected;
    if (typeof obj.gamepad_ready === 'boolean') msg.gamepad_ready = obj.gamepad_ready;
    if (typeof obj.gamepad_backend === 'string') msg.gamepad_backend = obj.gamepad_backend;
    if (typeof obj.keyboard_backend === 'string') msg.keyboard_backend = obj.keyboard_backend;
    if (typeof obj.dry_run === 'boolean') msg.dry_run = obj.dry_run;
    if (typeof obj.watchdog_ms === 'number' && Number.isFinite(obj.watchdog_ms)) {
      msg.watchdog_ms = obj.watchdog_ms;
    }
    if (typeof obj.message === 'string') msg.message = obj.message;
    if (typeof obj.client_count === 'number' && Number.isFinite(obj.client_count)) {
      msg.client_count = obj.client_count;
    }
    if (typeof obj.telemetry_active === 'boolean') {
      msg.telemetry_active = obj.telemetry_active;
    }
    return msg;
  }

  if (type === 'telemetry') {
    if (typeof obj.active !== 'boolean') {
      return null;
    }
    const msg: TelemetryPacket = {
      type: 'telemetry',
      active: obj.active,
    };

    const numKeys = [
      'speed_kmh',
      'speed_limit_kmh',
      'rpm',
      'rpm_max',
      'gear',
      'fuel_l',
      'fuel_cap_l',
      'fuel_pct',
      'fuel_range_km',
      'cruise_kmh',
      'retarder_level',
    ] as const;

    for (const key of numKeys) {
      const val = obj[key];
      if (val === undefined) continue;
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return null;
      }
      msg[key] = val;
    }

    const boolKeys = [
      'paused',
      'fuel_warning',
      'engine_on',
      'electric_on',
      'park_brake',
      'cruise_on',
      'blinker_left',
      'blinker_right',
      'blinker_left_active',
      'blinker_right_active',
      'hazards',
      'lights_parking',
      'lights_beam_low',
      'lights_beam_high',
      'beacon',
      'wipers',
      'engine_brake',
      'diff_lock',
      'axle_lift',
      'trailer_attached',
      'air_warning',
      'battery_warning',
      'water_temp_warning',
    ] as const;

    for (const key of boolKeys) {
      const val = obj[key];
      if (val === undefined) continue;
      if (typeof val !== 'boolean') {
        return null;
      }
      msg[key] = val;
    }

    if (obj.gear_label !== undefined) {
      if (typeof obj.gear_label !== 'string') {
        return null;
      }
      msg.gear_label = obj.gear_label;
    }

    return msg;
  }

  return null;
}
