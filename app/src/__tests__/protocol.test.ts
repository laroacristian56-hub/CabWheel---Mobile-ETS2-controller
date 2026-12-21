import { describe, expect, it } from 'vitest';
import {
  ACTION_META,
  ALL_ACTIONS,
  CLIENT_VERSION,
  DASH_ACTIONS,
  DEFAULT_PORT,
  GEAR_ACTIONS,
  TRUCK_ACTIONS,
  USB_ADB_HOST,
  buildButtonPacket,
  buildHelloPacket,
  buildPingPacket,
  buildStatePacket,
  buildWsUrl,
  normalizeHost,
  parseHostAndPort,
  parseServerMessage,
} from '../core/protocol';

describe('ACTION_META', () => {
  it('matches the ETS2 v2 hotkey table and action groups', () => {
    expect(ALL_ACTIONS).toHaveLength(33);
    expect(CLIENT_VERSION).toBe('3.0.0');

    expect(ACTION_META.left_blinker.keyHint).toBe('[');
    expect(ACTION_META.right_blinker.keyHint).toBe(']');
    expect(ACTION_META.hazards.keyHint).toBe('f');
    expect(ACTION_META.lights.keyHint).toBe('l');
    expect(ACTION_META.high_beam.keyHint).toBe('k');
    expect(ACTION_META.wipers.keyHint).toBe('p');
    expect(ACTION_META.engine.keyHint).toBe('e');
    expect(ACTION_META.handbrake.keyHint).toBe('space');
    expect(ACTION_META.cruise.keyHint).toBe('c');
    expect(ACTION_META.horn.keyHint).toBe('n');
    expect(ACTION_META.horn.mode).toBe('hold');
    expect(ACTION_META.cam_in.keyHint).toBe('1');
    expect(ACTION_META.cam_out.keyHint).toBe('2');

    // v2 shift & truck actions
    expect(ACTION_META.shift_up).toMatchObject({ shortLabel: 'SHIFT +', keyHint: 'shift', mode: 'tap', group: 'shift' });
    expect(ACTION_META.shift_down).toMatchObject({ shortLabel: 'SHIFT -', keyHint: 'ctrl', mode: 'tap', group: 'shift' });
    expect(ACTION_META.engine_brake).toMatchObject({ shortLabel: 'ENG BRK', keyHint: 'b', mode: 'tap', group: 'truck' });
    expect(ACTION_META.retarder_up).toMatchObject({ shortLabel: 'RET +', keyHint: ';', mode: 'tap', group: 'truck' });
    expect(ACTION_META.retarder_down).toMatchObject({ shortLabel: 'RET -', keyHint: "'", mode: 'tap', group: 'truck' });
    expect(ACTION_META.diff_lock).toMatchObject({ shortLabel: 'DIFF', keyHint: 'v', mode: 'tap', group: 'truck' });
    expect(ACTION_META.trailer_attach).toMatchObject({ shortLabel: 'TRAILER', keyHint: 't', mode: 'tap', group: 'truck' });
    expect(ACTION_META.beacon).toMatchObject({ shortLabel: 'BEACON', keyHint: 'o', mode: 'tap', group: 'truck' });
    expect(ACTION_META.axle_lift).toMatchObject({ shortLabel: 'AXLE', keyHint: 'u', mode: 'tap', group: 'truck' });
    expect(ACTION_META.cruise_res).toMatchObject({ shortLabel: 'CC RES', keyHint: 'r', mode: 'tap', group: 'truck' });
    expect(ACTION_META.mirror_toggle).toMatchObject({ shortLabel: 'MIRROR', keyHint: 'f2', mode: 'tap', group: 'truck' });

    // v2 H-shifter actions
    expect(GEAR_ACTIONS).toEqual([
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
    ]);
    expect(TRUCK_ACTIONS).toEqual([
      'engine_brake',
      'retarder_down',
      'retarder_up',
      'diff_lock',
      'trailer_attach',
      'beacon',
      'axle_lift',
      'cruise_res',
    ]);
    expect(DASH_ACTIONS).toEqual([
      'engine',
      'lights',
      'high_beam',
      'wipers',
      'cruise',
      'horn',
      'cam_in',
      'cam_out',
    ]);

    const holdActions = new Set(['horn', 'gear_r', 'gear_1', 'gear_2', 'gear_3', 'gear_4', 'gear_5', 'gear_6']);
    for (const id of ALL_ACTIONS) {
      expect(ACTION_META[id].id).toBe(id);
      expect(ACTION_META[id].mode).toBe(holdActions.has(id) ? 'hold' : 'tap');
    }
  });
});

describe('host normalization and URL building', () => {
  it('normalizes hosts from raw IP, scheme, path, whitespace, and host:port', () => {
    expect(normalizeHost('  192.168.1.5  ')).toBe('192.168.1.5');
    expect(normalizeHost('ws://192.168.1.5:8765/')).toBe('192.168.1.5');
    expect(normalizeHost('wss://my-pc.local:9000/ws')).toBe('my-pc.local');
    expect(normalizeHost('192.168.1.5:8765')).toBe('192.168.1.5');
    expect(normalizeHost('[::1]:8765')).toBe('[::1]');
    expect(normalizeHost('   ')).toBe('');
  });

  it('parses host and port with fallback port', () => {
    expect(DEFAULT_PORT).toBe(8765);
    expect(USB_ADB_HOST).toBe('127.0.0.1');
    expect(parseHostAndPort('192.168.1.10')).toEqual({ host: '192.168.1.10', port: 8765 });
    expect(parseHostAndPort('ws://192.168.1.10:9123/path')).toEqual({
      host: '192.168.1.10',
      port: 9123,
    });
    expect(parseHostAndPort('192.168.1.10:bad', 8888)).toEqual({
      host: '192.168.1.10',
      port: 8888,
    });
    expect(parseHostAndPort('[::1]:9001')).toEqual({ host: '[::1]', port: 9001 });
  });

  it('builds ws:// URLs cleanly', () => {
    expect(buildWsUrl('192.168.1.5', 8765)).toBe('ws://192.168.1.5:8765');
    expect(buildWsUrl('ws://10.0.0.2:9000/', 8765)).toBe('ws://10.0.0.2:8765');
    expect(buildWsUrl('', 8765)).toBe('');
  });
});

describe('packet builders', () => {
  it('clamps and rounds state packets including clutch to 4 decimal places', () => {
    expect(buildStatePacket({ steer: -1.5, gas: 1.2, brake: -0.3, clutch: 1.8 }, 42)).toEqual({
      type: 'state',
      steer: -1,
      gas: 1,
      brake: 0,
      clutch: 1,
      seq: 42,
    });
    expect(buildStatePacket({ steer: 0.123456, gas: 0.72344, brake: -0, clutch: 0.456789 })).toEqual({
      type: 'state',
      steer: 0.1235,
      gas: 0.7234,
      brake: 0,
      clutch: 0.4568,
    });
  });

  it('builds button, ping, and hello packets', () => {
    expect(buildButtonPacket('left_blinker', true)).toEqual({
      type: 'btn',
      action: 'left_blinker',
      pressed: true,
    });
    expect(buildPingPacket(12345.7)).toEqual({ type: 'ping', t: 12346 });
    expect(buildHelloPacket(true, 'usb_adb', '1.2.3')).toEqual({
      type: 'hello',
      client: 'ets2-wheel-android',
      version: '1.2.3',
      mode: 'usb_adb',
    });
    expect(buildHelloPacket(false, 'wifi')).toEqual({
      type: 'hello',
      client: 'ets2-wheel-web',
      version: '3.0.0',
      mode: 'wifi',
    });
  });
});

describe('parseServerMessage', () => {
  it('parses valid pong, ack, and status messages and rejects malformed input', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'pong', t: 1000, server_time: 1005 }))).toEqual({
      type: 'pong',
      t: 1000,
      server_time: 1005,
    });
    expect(parseServerMessage(JSON.stringify({ type: 'ack', seq: 7 }))).toEqual({
      type: 'ack',
      seq: 7,
    });
    expect(
      parseServerMessage(
        JSON.stringify({
          type: 'status',
          connected: true,
          gamepad_ready: true,
          gamepad_backend: 'vgamepad',
          keyboard_backend: 'pynput',
          dry_run: false,
          watchdog_ms: 500,
          message: 'Ready',
          client_count: 1,
          telemetry_active: true,
        })
      )
    ).toEqual({
      type: 'status',
      connected: true,
      gamepad_ready: true,
      gamepad_backend: 'vgamepad',
      keyboard_backend: 'pynput',
      dry_run: false,
      watchdog_ms: 500,
      message: 'Ready',
      client_count: 1,
      telemetry_active: true,
    });

    expect(parseServerMessage('not json')).toBeNull();
    expect(parseServerMessage('{}')).toBeNull();
    expect(parseServerMessage('{"type":"pong","t":"bad"}')).toBeNull();
    expect(parseServerMessage('{"type":"unknown"}')).toBeNull();
    expect(parseServerMessage('[]')).toBeNull();
  });

  it('parses valid full and partial telemetry packets and rejects malformed telemetry', () => {
    const fullTelemetry = {
      type: 'telemetry',
      active: true,
      paused: false,
      speed_kmh: 78.4,
      speed_limit_kmh: 80,
      rpm: 1350,
      rpm_max: 2200,
      gear: 10,
      gear_label: '10',
      fuel_l: 420.5,
      fuel_cap_l: 600,
      fuel_pct: 70.1,
      fuel_range_km: 1240,
      fuel_warning: false,
      engine_on: true,
      electric_on: true,
      park_brake: false,
      cruise_on: true,
      cruise_kmh: 80,
      blinker_left: false,
      blinker_right: false,
      blinker_left_active: false,
      blinker_right_active: false,
      hazards: false,
      lights_parking: true,
      lights_beam_low: true,
      lights_beam_high: false,
      beacon: false,
      wipers: false,
      engine_brake: false,
      retarder_level: 0,
      diff_lock: false,
      axle_lift: false,
      trailer_attached: true,
      air_warning: false,
      battery_warning: false,
      water_temp_warning: false,
    };
    expect(parseServerMessage(JSON.stringify(fullTelemetry))).toEqual(fullTelemetry);

    expect(parseServerMessage(JSON.stringify({ type: 'telemetry', active: false }))).toEqual({
      type: 'telemetry',
      active: false,
    });

    expect(
      parseServerMessage(
        JSON.stringify({ type: 'telemetry', active: true, speed_kmh: 64, gear_label: 'R1' })
      )
    ).toEqual({ type: 'telemetry', active: true, speed_kmh: 64, gear_label: 'R1' });

    expect(parseServerMessage(JSON.stringify({ type: 'telemetry' }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: 'telemetry', active: 'yes' }))).toBeNull();
    expect(
      parseServerMessage(JSON.stringify({ type: 'telemetry', active: true, speed_kmh: 'fast' }))
    ).toBeNull();
    expect(
      parseServerMessage(JSON.stringify({ type: 'telemetry', active: true, rpm: null }))
    ).toBeNull();
    expect(
      parseServerMessage(JSON.stringify({ type: 'telemetry', active: true, engine_on: 1 }))
    ).toBeNull();
    expect(
      parseServerMessage(JSON.stringify({ type: 'telemetry', active: true, gear_label: 10 }))
    ).toBeNull();
  });
});
