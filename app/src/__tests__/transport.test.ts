import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControllerTransport, TransportSnapshot } from '../core/transport';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readonly url: string;
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];

  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  simulateMessage(payload: object): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  simulateUnexpectedDrop(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }
}

describe('ControllerTransport', () => {
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    (globalThis as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWebSocket;
  });

  it('connects, sends hello + ping, computes RTT, and parses status', () => {
    const snapshots: TransportSnapshot[] = [];
    const transport = new ControllerTransport({
      onSnapshot: (s) => snapshots.push(s),
      isNative: true,
    });

    transport.connect('192.168.1.5', 8765, 'wifi');
    expect(transport.getSnapshot().status).toBe('connecting');
    expect(MockWebSocket.instances).toHaveLength(1);

    const ws = MockWebSocket.instances[0];
    expect(ws.url).toBe('ws://192.168.1.5:8765');
    ws.simulateOpen();

    expect(transport.getSnapshot().status).toBe('connected');
    const firstMessages = ws.sent.map((m) => JSON.parse(m));
    expect(firstMessages[0]).toEqual({
      type: 'hello',
      client: 'ets2-wheel-android',
      version: '3.0.0',
      mode: 'wifi',
    });
    expect(firstMessages[1].type).toBe('ping');

    vi.advanceTimersByTime(12);
    ws.simulateMessage({ type: 'pong', t: firstMessages[1].t });
    expect(transport.getSnapshot().rttMs).toBe(12);

    ws.simulateMessage({
      type: 'status',
      gamepad_ready: true,
      gamepad_backend: 'vgamepad',
      keyboard_backend: 'pynput',
      dry_run: false,
      watchdog_ms: 500,
      message: 'OK',
    });
    expect(transport.getSnapshot().serverInfo).toEqual({
      gamepadReady: true,
      gamepadBackend: 'vgamepad',
      keyboardBackend: 'pynput',
      dryRun: false,
      watchdogMs: 500,
      message: 'OK',
    });

    transport.destroy();
  });

  it('deduplicates unchanged states and sends periodic heartbeat', () => {
    const transport = new ControllerTransport({
      onSnapshot: () => {},
      sendIntervalMs: 16,
      deltaThreshold: 0.005,
      heartbeatIntervalMs: 250,
    });

    transport.connect('127.0.0.1', 8765, 'usb_adb');
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.sent = [];

    // First flush sends initial state
    vi.advanceTimersByTime(16);
    expect(ws.sent.filter((s) => JSON.parse(s).type === 'state')).toHaveLength(1);

    // Sub-threshold delta does not trigger immediate send
    transport.setAxes({ steer: 0.001, gas: 0, brake: 0, clutch: 0.001 });
    vi.advanceTimersByTime(80);
    expect(ws.sent.filter((s) => JSON.parse(s).type === 'state')).toHaveLength(1);

    // Significant delta triggers send on next tick
    transport.setAxes({ steer: 0.25, gas: 0.5, brake: 0, clutch: 0.75 });
    vi.advanceTimersByTime(16);
    const stateMsgs = ws.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'state');
    expect(stateMsgs).toHaveLength(2);
    expect(stateMsgs[1].steer).toBe(0.25);
    expect(stateMsgs[1].gas).toBe(0.5);
    expect(stateMsgs[1].clutch).toBe(0.75);

    // Partial update to clutch triggers send on next tick
    transport.setAxes({ clutch: 0.1 });
    vi.advanceTimersByTime(16);
    const afterClutch = ws.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'state');
    expect(afterClutch).toHaveLength(3);
    expect(afterClutch[2].clutch).toBe(0.1);
    expect(afterClutch[2].steer).toBe(0.25);

    // Holding constant triggers heartbeat after ~250ms
    vi.advanceTimersByTime(260);
    const afterHeartbeat = ws.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'state');
    expect(afterHeartbeat.length).toBeGreaterThanOrEqual(4);

    transport.destroy();
  });

  it('auto-reconnects after unexpected drop, cancels on explicit disconnect, and zeroes state', () => {
    const transport = new ControllerTransport({
      onSnapshot: () => {},
      reconnectDelayMs: 2000,
    });

    transport.connect('192.168.1.5', 8765, 'wifi');
    const ws1 = MockWebSocket.instances[0];
    ws1.simulateOpen();
    ws1.simulateUnexpectedDrop();

    expect(transport.getSnapshot().status).toBe('disconnected');
    expect(transport.getSnapshot().reconnectAttempt).toBe(1);

    vi.advanceTimersByTime(2000);
    expect(MockWebSocket.instances).toHaveLength(2);

    const ws2 = MockWebSocket.instances[1];
    ws2.simulateOpen();
    ws2.sent = [];

    transport.sendButton('horn', true);
    expect(JSON.parse(ws2.sent[0])).toEqual({ type: 'btn', action: 'horn', pressed: true });

    transport.disconnect();
    const zeroPacket = JSON.parse(ws2.sent[1]);
    expect(zeroPacket.type).toBe('state');
    expect(zeroPacket.steer).toBe(0);
    expect(zeroPacket.gas).toBe(0);
    expect(zeroPacket.brake).toBe(0);
    expect(zeroPacket.clutch).toBe(0);

    // Explicit disconnect must not trigger reconnect
    vi.advanceTimersByTime(5000);
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(transport.getSnapshot().status).toBe('disconnected');

    transport.destroy();
  });

  it('computes O(1) rolling TX rate across windows and skips redundant snapshots', () => {
    const snapshots: TransportSnapshot[] = [];
    const transport = new ControllerTransport({
      onSnapshot: (s) => snapshots.push(s),
      sendIntervalMs: 100,
      pingIntervalMs: 1000,
      heartbeatIntervalMs: 1000,
    });

    transport.connect('192.168.1.5', 8765, 'wifi');
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    // 2 packets sent on open (hello + ping)
    expect(transport.getSnapshot().txRateHz).toBe(2);

    // Send 8 button events in the first window -> 10 total in window
    for (let i = 0; i < 8; i++) {
      transport.sendButton('horn', i % 2 === 0);
    }
    expect(transport.getSnapshot().txRateHz).toBe(10);

    // Identical status message does not emit a redundant snapshot
    ws.simulateMessage({
      type: 'status',
      gamepad_ready: true,
      gamepad_backend: 'vgamepad',
      keyboard_backend: 'pynput',
      dry_run: false,
      watchdog_ms: 500,
      message: 'OK',
    });
    const afterFirstStatus = snapshots.length;
    ws.simulateMessage({
      type: 'status',
      gamepad_ready: true,
      gamepad_backend: 'vgamepad',
      keyboard_backend: 'pynput',
      dry_run: false,
      watchdog_ms: 500,
      message: 'OK',
    });
    expect(snapshots.length).toBe(afterFirstStatus);

    // Advance 1000ms -> previous bucket rolls over with full weight at t=1000
    vi.setSystemTime(new Date('2026-01-01T00:00:01.000Z'));
    expect(transport.getSnapshot().txRateHz).toBe(10);

    // Advance another 500ms with no packets -> decays halfway to 5
    vi.setSystemTime(new Date('2026-01-01T00:00:01.500Z'));
    expect(transport.getSnapshot().txRateHz).toBe(5);

    // Advance past 2000ms -> decays cleanly to 0
    vi.setSystemTime(new Date('2026-01-01T00:00:03.000Z'));
    expect(transport.getSnapshot().txRateHz).toBe(0);

    transport.destroy();
  });
});
