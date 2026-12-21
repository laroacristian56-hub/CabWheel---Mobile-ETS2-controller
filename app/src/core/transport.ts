import { hasSignificantDelta } from './input-math';
import {
  ActionId,
  AxisState,
  ConnectionMode,
  ServerMessage,
  StatePacket,
  buildButtonPacket,
  buildHelloPacket,
  buildPingPacket,
  buildStatePacket,
  buildWsUrl,
  parseServerMessage,
} from './protocol';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface ServerInfo {
  gamepadReady: boolean;
  gamepadBackend: string;
  keyboardBackend: string;
  dryRun: boolean;
  watchdogMs: number;
  message: string;
  telemetryActive?: boolean;
}

export interface TransportSnapshot {
  status: ConnectionStatus;
  url: string;
  mode: ConnectionMode;
  rttMs: number | null;
  txRateHz: number;
  lastError: string | null;
  reconnectAttempt: number;
  serverInfo: ServerInfo | null;
}

export interface TransportOptions {
  onSnapshot: (snap: TransportSnapshot) => void;
  onServerMessage?: (msg: ServerMessage) => void;
  isNative?: boolean;
  sendIntervalMs?: number;
  deltaThreshold?: number;
  pingIntervalMs?: number;
  reconnectDelayMs?: number;
  heartbeatIntervalMs?: number;
}

const ZERO_AXES: AxisState = { steer: 0, gas: 0, brake: 0, clutch: 0, camera: 0 };
const DEFAULT_SEND_INTERVAL_MS = 16;
const DEFAULT_DELTA_THRESHOLD = 0.005;
const DEFAULT_PING_INTERVAL_MS = 1000;
const DEFAULT_RECONNECT_DELAY_MS = 2000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 100;
const TX_WINDOW_MS = 1000;

function clampUnit(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < min ? min : v > max ? max : v;
}

function round4(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

export class ControllerTransport {
  private readonly onSnapshot: (snap: TransportSnapshot) => void;
  private readonly onServerMessage?: (msg: ServerMessage) => void;
  private readonly isNative: boolean;
  private readonly sendIntervalMs: number;
  private readonly deltaThreshold: number;
  private readonly pingIntervalMs: number;
  private readonly reconnectDelayMs: number;
  private readonly heartbeatIntervalMs: number;

  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'disconnected';
  private url = '';
  private mode: ConnectionMode = 'wifi';
  private rttMs: number | null = null;
  private lastError: string | null = null;
  private reconnectAttempt = 0;
  private serverInfo: ServerInfo | null = null;

  private pendingAxes: AxisState = { steer: 0, gas: 0, brake: 0, clutch: 0, camera: 0 };
  private lastSentAxes: AxisState = { steer: 0, gas: 0, brake: 0, clutch: 0, camera: 0 };
  private readonly outboundStatePacket: StatePacket = {
    type: 'state',
    steer: 0,
    gas: 0,
    brake: 0,
    clutch: 0,
    camera: 0,
    seq: 0,
  };
  private hasSentAnyState = false;
  private lastSendTimeMs = 0;
  private seq = 0;
  private txWindowStartMs = 0;
  private txCurrentCount = 0;
  private txPrevCount = 0;

  private lastEmitSnapshot: {
    status: ConnectionStatus;
    url: string;
    mode: ConnectionMode;
    rttMs: number | null;
    txRateHz: number;
    lastError: string | null;
    reconnectAttempt: number;
    serverInfo: ServerInfo | null;
  } | null = null;

  private manualDisconnect = false;
  private destroyed = false;

  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TransportOptions) {
    this.onSnapshot = options.onSnapshot;
    this.onServerMessage = options.onServerMessage;
    this.isNative = Boolean(options.isNative);
    this.sendIntervalMs = options.sendIntervalMs ?? DEFAULT_SEND_INTERVAL_MS;
    this.deltaThreshold = options.deltaThreshold ?? DEFAULT_DELTA_THRESHOLD;
    this.pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.reconnectDelayMs = options.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  }

  connect(host: string, port: number, mode: ConnectionMode): void {
    if (this.destroyed) return;
    const url = buildWsUrl(host, port);
    if (!url) {
      this.lastError = 'Invalid host address';
      this.status = 'disconnected';
      this.emitSnapshot();
      return;
    }

    this.manualDisconnect = false;
    this.clearReconnectTimer();
    this.closeSocketSilent();

    this.url = url;
    this.mode = mode;
    this.lastError = null;
    this.serverInfo = null;
    this.rttMs = null;
    this.hasSentAnyState = false;
    this.status = 'connecting';
    this.emitSnapshot();

    this.openSocket();
  }

  disconnect(): void {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.stopLoops();

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(buildStatePacket(ZERO_AXES, ++this.seq)));
      } catch {
        // Ignore send error while shutting down.
      }
    }

    this.closeSocketSilent();
    this.status = 'disconnected';
    this.rttMs = null;
    this.reconnectAttempt = 0;
    this.resetTxCounter();
    this.hasSentAnyState = false;
    this.lastSentAxes.steer = 0;
    this.lastSentAxes.gas = 0;
    this.lastSentAxes.brake = 0;
    this.lastSentAxes.clutch = 0;
    this.lastSentAxes.camera = 0;
    this.emitSnapshot();
  }

  setAxes(axes: Partial<AxisState> | AxisState): void {
    if (axes.steer !== undefined) this.pendingAxes.steer = axes.steer;
    if (axes.gas !== undefined) this.pendingAxes.gas = axes.gas;
    if (axes.brake !== undefined) this.pendingAxes.brake = axes.brake;
    if (axes.clutch !== undefined) this.pendingAxes.clutch = axes.clutch;
    if (axes.camera !== undefined) this.pendingAxes.camera = axes.camera;
  }

  forceSendState(): void {
    if (!this.isOpen()) return;
    this.sendStatePacket(this.pendingAxes);
  }

  sendButton(action: ActionId, pressed: boolean): void {
    if (!this.isOpen()) return;
    this.sendJson(buildButtonPacket(action, pressed));
  }

  getSnapshot(): TransportSnapshot {
    return {
      status: this.status,
      url: this.url,
      mode: this.mode,
      rttMs: this.rttMs,
      txRateHz: this.computeTxRate(),
      lastError: this.lastError,
      reconnectAttempt: this.reconnectAttempt,
      serverInfo: this.serverInfo,
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.stopLoops();
    this.closeSocketSilent();
    this.status = 'disconnected';
    this.resetTxCounter();
  }

  private openSocket(): void {
    if (this.destroyed || !this.url) return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to open WebSocket';
      this.status = 'disconnected';
      this.emitSnapshot();
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || this.destroyed) return;
      this.status = 'connected';
      this.lastError = null;
      this.reconnectAttempt = 0;
      this.hasSentAnyState = false;
      this.resetTxCounter();

      this.sendJson(buildHelloPacket(this.isNative, this.mode));
      this.sendPing();
      this.startLoops();
      this.emitSnapshot();
    };

    socket.onmessage = (event: MessageEvent) => {
      if (this.ws !== socket || this.destroyed) return;
      if (typeof event.data !== 'string') return;
      const msg = parseServerMessage(event.data);
      if (!msg) return;

      if (msg.type === 'pong') {
        const sample = Math.max(0, Date.now() - msg.t);
        this.rttMs = this.rttMs === null ? sample : Math.round(this.rttMs * 0.7 + sample * 0.3);
        this.emitSnapshot();
      } else if (msg.type === 'status') {
        const prev = this.serverInfo;
        const gamepadReady = msg.gamepad_ready ?? prev?.gamepadReady ?? false;
        const gamepadBackend = msg.gamepad_backend ?? prev?.gamepadBackend ?? '';
        const keyboardBackend = msg.keyboard_backend ?? prev?.keyboardBackend ?? '';
        const dryRun = msg.dry_run ?? prev?.dryRun ?? false;
        const watchdogMs = msg.watchdog_ms ?? prev?.watchdogMs ?? 0;
        const message = msg.message ?? prev?.message ?? '';
        const telemetryActive =
          msg.telemetry_active !== undefined ? msg.telemetry_active : prev?.telemetryActive;

        const unchanged =
          prev !== null &&
          prev.gamepadReady === gamepadReady &&
          prev.gamepadBackend === gamepadBackend &&
          prev.keyboardBackend === keyboardBackend &&
          prev.dryRun === dryRun &&
          prev.watchdogMs === watchdogMs &&
          prev.message === message &&
          prev.telemetryActive === telemetryActive;

        if (!unchanged) {
          const nextInfo: ServerInfo = {
            gamepadReady,
            gamepadBackend,
            keyboardBackend,
            dryRun,
            watchdogMs,
            message,
          };
          if (telemetryActive !== undefined) {
            nextInfo.telemetryActive = telemetryActive;
          }
          this.serverInfo = nextInfo;
          this.emitSnapshot();
        }
      }

      this.onServerMessage?.(msg);
    };

    socket.onerror = () => {
      if (this.ws !== socket || this.destroyed) return;
      this.lastError = 'Connection error';
      this.emitSnapshot();
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopLoops();
      this.rttMs = null;
      this.resetTxCounter();
      this.hasSentAnyState = false;

      if (this.destroyed) return;

      this.status = 'disconnected';
      this.emitSnapshot();

      if (!this.manualDisconnect) {
        this.scheduleReconnect();
      }
    };
  }

  private closeSocketSilent(): void {
    const socket = this.ws;
    this.ws = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    } catch {
      // Ignore close errors.
    }
  }

  private startLoops(): void {
    this.stopLoops();

    this.flushTimer = setInterval(() => {
      this.flushTick();
    }, this.sendIntervalMs);

    this.pingTimer = setInterval(() => {
      this.sendPing();
      // Keep txRateHz fresh even when no packets were sent recently.
      this.emitSnapshot();
    }, this.pingIntervalMs);
  }

  private stopLoops(): void {
    if (this.flushTimer !== null) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.manualDisconnect || !this.url) return;
    this.clearReconnectTimer();
    this.reconnectAttempt += 1;
    this.emitSnapshot();

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed || this.manualDisconnect) return;
      this.status = 'connecting';
      this.emitSnapshot();
      this.openSocket();
    }, this.reconnectDelayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private flushTick(): void {
    if (!this.isOpen()) return;
    const now = Date.now();
    const changed =
      !this.hasSentAnyState ||
      hasSignificantDelta(this.lastSentAxes, this.pendingAxes, this.deltaThreshold);
    const heartbeatDue = now - this.lastSendTimeMs >= this.heartbeatIntervalMs;

    if (changed || heartbeatDue) {
      this.sendStatePacket(this.pendingAxes, now);
    }
  }

  private sendStatePacket(axes: AxisState, now: number = Date.now()): void {
    const packet = this.outboundStatePacket;
    packet.steer = round4(clampUnit(axes.steer, -1, 1));
    packet.gas = round4(clampUnit(axes.gas, 0, 1));
    packet.brake = round4(clampUnit(axes.brake, 0, 1));
    packet.clutch = round4(clampUnit(axes.clutch ?? 0, 0, 1));
    packet.camera = round4(clampUnit(axes.camera ?? 0, -1, 1));
    packet.seq = ++this.seq;
    if (this.sendJson(packet)) {
      this.lastSentAxes.steer = packet.steer;
      this.lastSentAxes.gas = packet.gas;
      this.lastSentAxes.brake = packet.brake;
      this.lastSentAxes.clutch = packet.clutch ?? 0;
      this.lastSentAxes.camera = packet.camera ?? 0;
      this.hasSentAnyState = true;
      this.lastSendTimeMs = now;
    }
  }

  private sendPing(): void {
    if (!this.isOpen()) return;
    this.sendJson(buildPingPacket(Date.now()));
  }

  private sendJson(payload: object): boolean {
    if (!this.isOpen() || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      this.recordTx();
      return true;
    } catch {
      return false;
    }
  }

  private isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private resetTxCounter(): void {
    this.txWindowStartMs = 0;
    this.txCurrentCount = 0;
    this.txPrevCount = 0;
  }

  private advanceTxWindow(now: number): void {
    if (this.txWindowStartMs === 0) {
      this.txWindowStartMs = now;
      return;
    }
    const elapsed = now - this.txWindowStartMs;
    if (elapsed >= TX_WINDOW_MS * 2) {
      this.txPrevCount = 0;
      this.txCurrentCount = 0;
      this.txWindowStartMs = now;
    } else if (elapsed >= TX_WINDOW_MS) {
      this.txPrevCount = this.txCurrentCount;
      this.txCurrentCount = 0;
      this.txWindowStartMs += TX_WINDOW_MS;
    }
  }

  private recordTx(): void {
    const now = Date.now();
    this.advanceTxWindow(now);
    this.txCurrentCount += 1;
  }

  private computeTxRate(): number {
    if (this.txWindowStartMs === 0) return 0;
    const now = Date.now();
    this.advanceTxWindow(now);
    const elapsed = Math.max(0, Math.min(TX_WINDOW_MS, now - this.txWindowStartMs));
    const prevWeight = 1 - elapsed / TX_WINDOW_MS;
    return Math.round(this.txPrevCount * prevWeight + this.txCurrentCount);
  }

  private emitSnapshot(): void {
    if (this.destroyed) return;
    const txRateHz = this.computeTxRate();
    const prev = this.lastEmitSnapshot;
    if (
      prev !== null &&
      prev.status === this.status &&
      prev.url === this.url &&
      prev.mode === this.mode &&
      prev.rttMs === this.rttMs &&
      prev.txRateHz === txRateHz &&
      prev.lastError === this.lastError &&
      prev.reconnectAttempt === this.reconnectAttempt &&
      prev.serverInfo === this.serverInfo
    ) {
      return;
    }

    const snap: TransportSnapshot = {
      status: this.status,
      url: this.url,
      mode: this.mode,
      rttMs: this.rttMs,
      txRateHz,
      lastError: this.lastError,
      reconnectAttempt: this.reconnectAttempt,
      serverInfo: this.serverInfo,
    };

    if (prev === null) {
      this.lastEmitSnapshot = {
        status: snap.status,
        url: snap.url,
        mode: snap.mode,
        rttMs: snap.rttMs,
        txRateHz: snap.txRateHz,
        lastError: snap.lastError,
        reconnectAttempt: snap.reconnectAttempt,
        serverInfo: snap.serverInfo,
      };
    } else {
      prev.status = snap.status;
      prev.url = snap.url;
      prev.mode = snap.mode;
      prev.rttMs = snap.rttMs;
      prev.txRateHz = snap.txRateHz;
      prev.lastError = snap.lastError;
      prev.reconnectAttempt = snap.reconnectAttempt;
      prev.serverInfo = snap.serverInfo;
    }

    this.onSnapshot(snap);
  }
}
