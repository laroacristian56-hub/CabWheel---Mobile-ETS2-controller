import { ActionId, ConnectionMode, SteeringMode, TransmissionType } from './core/protocol';
import {
  AppConfig,
  ControllerSettings,
  loadConfig,
  removeSavedHost,
  saveConfig,
  upsertSavedHost,
} from './core/storage';
import {
  ConnectionStatus,
  ControllerTransport,
  TransportSnapshot,
} from './core/transport';
import { ButtonController } from './input/buttons';
import { PedalController } from './input/pedals';
import { SteeringController } from './input/steering';
import { WheelController } from './input/wheel';
import { NativeBridge } from './native/bridge';
import { CockpitUI } from './ui/cockpit';
import { ConnectionModal } from './ui/connection-modal';
import { SettingsModal } from './ui/settings-modal';

const STEER_CYCLE: SteeringMode[] = ['gyro', 'wheel', 'slider'];
const TRANS_CYCLE: TransmissionType[] = ['h_shifter', 'sequential', 'auto'];

async function bootstrap(): Promise<void> {
  const mountEl = document.getElementById('app');
  if (!mountEl) return;

  let cockpitRef: CockpitUI | null = null;
  let errorBannerTimer: ReturnType<typeof setTimeout> | null = null;

  const showRuntimeError = (rawErr: unknown): void => {
    const msg = rawErr instanceof Error ? rawErr.message : String(rawErr ?? 'Unexpected error');
    const shortMsg = msg.length > 110 ? `${msg.slice(0, 107)}…` : msg;
    if (cockpitRef) {
      cockpitRef.showToast(`Error: ${shortMsg}`, 'error');
      return;
    }
    let banner = document.getElementById('runtime-error-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'runtime-error-banner';
      banner.style.cssText =
        'position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;padding:8px 12px;border-radius:8px;background:#2e1619;border:1px solid #ef4444;color:#fecaca;font-family:monospace;font-size:11px;line-height:1.3;';
      document.body.appendChild(banner);
    }
    banner.textContent = `Runtime error: ${shortMsg}`;
    if (errorBannerTimer !== null) clearTimeout(errorBannerTimer);
    errorBannerTimer = setTimeout(() => {
      banner?.remove();
      errorBannerTimer = null;
    }, 5000);
  };

  const handleGlobalError = (event: ErrorEvent): void => {
    showRuntimeError(event.error ?? event.message);
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
    showRuntimeError(event.reason);
  };

  window.addEventListener('error', handleGlobalError);
  window.addEventListener('unhandledrejection', handleUnhandledRejection);

  let config: AppConfig = loadConfig();
  const axes = { steer: 0, gas: 0, brake: 0, clutch: 0, camera: 0 };

  let lastStatus: ConnectionStatus = 'disconnected';
  let userInitiatedConnect = false;
  let lastGyroAvailable = false;
  let latestSpeedKmh = 0;
  let telemetryActive = false;
  let rightMirrorShown = false;
  let localLeftBlinkOn = false;
  let localRightBlinkOn = false;
  let localHazardsOn = false;
  let mirrorTimers: ReturnType<typeof setTimeout>[] = [];

  // Render-loop state (zero DOM writes inside input event callbacks)
  let rawSteerDeg = 0;
  let rafId: number | null = null;
  let lastFrameMs = 0;
  let steerDirty = true;
  let pedalsDirty = true;

  const isWheelModeActive = (): boolean =>
    config.settings.layoutMode === 'wheel' || config.settings.steeringMode === 'wheel';

  const bridge = new NativeBridge();
  await bridge.init();
  bridge.setHapticsEnabled(config.settings.hapticsEnabled);

  let steering!: SteeringController;
  let wheel!: WheelController;
  let pedals!: PedalController;
  let buttons!: ButtonController;
  let transport!: ControllerTransport;
  let connectionModal!: ConnectionModal;
  let settingsModal!: SettingsModal;

  const persistConfig = (next: AppConfig): void => {
    config = next;
    saveConfig(config);
  };

  const clearMirrorTimers = (): void => {
    while (mirrorTimers.length > 0) {
      const t = mirrorTimers.pop();
      if (t !== undefined) clearTimeout(t);
    }
  };

  const pulseMirrorF2 = (taps: 1 | 3): void => {
    const pressMs = 70;
    const gapMs = 95;
    for (let i = 0; i < taps; i++) {
      const startDelay = i * (pressMs + gapMs);
      const downTimer = setTimeout(() => {
        transport.sendButton('mirror_toggle', true);
      }, startDelay);
      const upTimer = setTimeout(() => {
        transport.sendButton('mirror_toggle', false);
      }, startDelay + pressMs);
      mirrorTimers.push(downTimer, upTimer);
    }
  };

  const syncAutoRightMirror = (rightActive: boolean, hazardsOn: boolean): void => {
    if (!config.settings.autoRightMirror) return;
    // Right indicator ONLY (left side mirror is not auto-toggled).
    const wantShown = rightActive && !hazardsOn;
    if (wantShown === rightMirrorShown) return;
    rightMirrorShown = wantShown;
    if (config.settings.autoRightMirrorTaps === 3) {
      // ETS2 default 4-state F2 cycle: Off -> Both(1) -> Left(2) -> Right(3) -> Off(4).
      pulseMirrorF2(wantShown ? 3 : 1);
    } else {
      pulseMirrorF2(1);
    }
  };

  const resetMirrorState = (): void => {
    clearMirrorTimers();
    rightMirrorShown = false;
    localLeftBlinkOn = false;
    localRightBlinkOn = false;
    localHazardsOn = false;
    telemetryActive = false;
  };

  const emitAction = (action: ActionId, pressed: boolean): void => {
    if (pressed) {
      bridge.impact('light');
      cockpit.recordActionVisual(action);
    }
    transport.sendButton(action, pressed);

    // Non-telemetry fallback so Auto Right Mirror also works without scs-telemetry.dll.
    if (pressed && !telemetryActive && config.settings.autoRightMirror) {
      if (action === 'left_blinker') {
        localLeftBlinkOn = !localLeftBlinkOn;
        if (localLeftBlinkOn) localRightBlinkOn = false;
        syncAutoRightMirror(localRightBlinkOn, localHazardsOn);
      } else if (action === 'right_blinker') {
        localRightBlinkOn = !localRightBlinkOn;
        if (localRightBlinkOn) localLeftBlinkOn = false;
        syncAutoRightMirror(localRightBlinkOn, localHazardsOn);
      } else if (action === 'hazards') {
        localHazardsOn = !localHazardsOn;
        syncAutoRightMirror(localRightBlinkOn, localHazardsOn);
      }
    }
  };

  const applySettings = (next: ControllerSettings): void => {
    const prevMode = config.settings.steeringMode;
    const prevLayout = config.settings.layoutMode;
    const prevSpeedUnit = config.settings.speedUnit;
    persistConfig({ ...config, settings: { ...next } });

    bridge.setHapticsEnabled(next.hapticsEnabled);
    steering.updateSettings(next);
    steering.setAutoCenter(next.autoCenter);
    pedals.setCurveOptions({ deadzone: next.pedalDeadzone, curve: next.pedalCurve });

    cockpit.applyLayout(
      next.layoutMode,
      next.steeringMode,
      next.transmissionType,
      next.swapPedals,
      next.showClutch,
      next.lowEndMode,
      next.shifterMode,
    );
    cockpit.updateSteeringMode(next.steeringMode, steering.isGyroAvailable());
    if (prevSpeedUnit !== next.speedUnit) {
      cockpit.setSpeedUnit(next.speedUnit);
    }
    if (!next.autoRightMirror && rightMirrorShown) {
      rightMirrorShown = false;
      clearMirrorTimers();
    }
    settingsModal.sync(next);

    if (prevMode !== next.steeringMode || prevLayout !== next.layoutMode) {
      const wheelActive = next.layoutMode === 'wheel' || next.steeringMode === 'wheel';
      cockpit.wheelView.setInteractive(wheelActive);
      if (wheelActive) {
        axes.steer = wheel.getValue();
        rawSteerDeg = wheel.getAngleDeg();
      } else {
        axes.steer = steering.getValue();
        rawSteerDeg = steering.getRawAngle();
      }
      transport.setAxes(axes);
      steerDirty = true;
    }
  };

  const handleRecenter = async (): Promise<void> => {
    if (isWheelModeActive()) {
      wheel.reset();
      axes.steer = 0;
      rawSteerDeg = 0;
      transport.setAxes(axes);
      transport.forceSendState();
      bridge.selectionTick();
      steerDirty = true;
      cockpit.showToast('Wheel centered', 'success');
      return;
    }

    if (config.settings.steeringMode === 'gyro') {
      const permission = await steering.requestPermissionIfNeeded();
      if (permission === 'denied') {
        cockpit.showToast('Motion sensor denied — try Wheel or Slider', 'warning');
        return;
      }
    }

    const zeroOffset = steering.recenter();
    persistConfig({
      ...config,
      settings: { ...config.settings, zeroOffset },
    });
    axes.steer = 0;
    rawSteerDeg = steering.getRawAngle();
    transport.setAxes(axes);
    transport.forceSendState();
    bridge.selectionTick();
    steerDirty = true;
    cockpit.showToast('Steering recentered', 'success');
  };

  const handleSteeringModeChange = async (
    mode: SteeringMode,
    baseSettings: ControllerSettings = config.settings,
  ): Promise<void> => {
    if (mode === 'gyro') {
      const permission = await steering.requestPermissionIfNeeded();
      if (permission === 'denied') {
        cockpit.showToast('Motion permission denied — switching to Wheel', 'warning');
        applySettings({ ...baseSettings, steeringMode: 'wheel' });
        return;
      }
    }

    if (config.settings.steeringMode === mode && baseSettings === config.settings) {
      cockpit.updateSteeringMode(mode, steering.isGyroAvailable());
      return;
    }

    const nextSettings: ControllerSettings = {
      ...baseSettings,
      steeringMode: mode,
      // Moving away from wheel steering when layout was locked to 'wheel' returns to 'classic'
      layoutMode:
        mode !== 'wheel' && baseSettings.layoutMode === 'wheel'
          ? 'classic'
          : baseSettings.layoutMode,
    };
    applySettings(nextSettings);
    bridge.selectionTick();

    const labels: Record<SteeringMode, string> = {
      gyro: 'Gyro steering',
      wheel: 'Rotary wheel',
      slider: 'Touch slider',
    };
    cockpit.showToast(labels[mode], 'info');
  };

  const handleCycleSteeringMode = (): void => {
    const idx = STEER_CYCLE.indexOf(config.settings.steeringMode);
    const nextMode = STEER_CYCLE[(idx + 1) % STEER_CYCLE.length];
    void handleSteeringModeChange(nextMode);
  };

  const handleCycleTransmission = (): void => {
    const idx = TRANS_CYCLE.indexOf(config.settings.transmissionType);
    const nextType = TRANS_CYCLE[(idx + 1) % TRANS_CYCLE.length];
    cockpit.shifterView.releaseAll();
    applySettings({ ...config.settings, transmissionType: nextType });
    bridge.selectionTick();
    const labels: Record<TransmissionType, string> = {
      h_shifter: 'H-Shifter mode',
      sequential: 'Sequential manual',
      auto: 'Automatic (R / N / D)',
    };
    cockpit.showToast(labels[nextType], 'info');
  };

  const openConnectionModal = (): void => {
    const snap = transport.getSnapshot();
    connectionModal.open({
      host: config.host,
      port: config.port,
      mode: config.connectionMode,
      savedHosts: config.savedHosts,
      status: snap.status,
      error: snap.lastError,
    });
  };

  const cockpit = new CockpitUI(mountEl, {
    onOpenConnect: openConnectionModal,
    onOpenSettings: () => settingsModal.open(config.settings),
    onCameraChange: (value) => {
      axes.camera = value;
      transport.setAxes(axes);
    },
    onCameraCenter: () => {
      // ETS2 keeps look-axis camera position after the axis returns to neutral.
      // Interior Camera (default key 1) restores the forward cab view.
      transport.sendButton('cam_in', true);
      transport.sendButton('cam_in', false);
    },
    onRecenter: () => {
      void handleRecenter();
    },
    onCycleSteeringMode: handleCycleSteeringMode,
    onCycleTransmission: handleCycleTransmission,
    onShifterAction: (action, pressed) => emitAction(action, pressed),
    onWheelHorn: (pressed) => emitAction('horn', pressed),
  });
  cockpitRef = cockpit;

  const handleConnect = (
    host: string,
    port: number,
    mode: ConnectionMode,
    label: string,
  ): void => {
    userInitiatedConnect = true;
    const updated = upsertSavedHost(config, { label, host, port, mode });
    persistConfig(updated);
    connectionModal.setSavedHosts(config.savedHosts);
    connectionModal.setError(null);
    transport.connect(host, port, mode);
    cockpit.showToast(`Connecting to ${host}:${port}…`, 'info');
  };

  connectionModal = new ConnectionModal(mountEl, {
    onConnect: handleConnect,
    onDisconnect: () => {
      userInitiatedConnect = false;
      latestSpeedKmh = 0;
      resetMirrorState();
      cockpit.clearPendingTimers();
      cockpit.shifterView.releaseAll();
      cockpit.updateTelemetry(null, config.settings.speedUnit);
      transport.disconnect();
      connectionModal.setError(null);
      cockpit.showToast('Disconnected', 'info');
    },
    onDeleteSaved: (id) => {
      persistConfig(removeSavedHost(config, id));
      connectionModal.setSavedHosts(config.savedHosts);
    },
  });

  settingsModal = new SettingsModal(mountEl, {
    onChange: (next) => {
      if (next.steeringMode === 'gyro' && config.settings.steeringMode !== 'gyro') {
        void handleSteeringModeChange('gyro', next);
        return;
      }
      if (next.layoutMode === 'wheel' && config.settings.layoutMode !== 'wheel') {
        applySettings({ ...next, steeringMode: 'wheel' });
        return;
      }
      if (
        next.layoutMode !== 'wheel' &&
        next.layoutMode !== 'all_in_one' &&
        config.settings.layoutMode === 'wheel' &&
        next.steeringMode === 'wheel'
      ) {
        void handleSteeringModeChange('gyro', next);
        return;
      }
      applySettings(next);
    },
    onRecenter: () => {
      void handleRecenter();
    },
  });

  const handleTransportSnapshot = (snap: TransportSnapshot): void => {
    cockpit.updateTransport(snap);
    connectionModal.setStatus(snap.status);
    connectionModal.setError(snap.lastError);

    if (snap.status !== lastStatus) {
      if (snap.status === 'connected') {
        bridge.impact('light');
        cockpit.showToast('Connected', 'success');
        if (userInitiatedConnect && connectionModal.getIsOpen()) {
          connectionModal.close();
        }
        userInitiatedConnect = false;
      } else if (snap.status === 'disconnected' && lastStatus === 'connected') {
        latestSpeedKmh = 0;
        resetMirrorState();
        cockpit.clearPendingTimers();
        cockpit.shifterView.releaseAll();
        cockpit.updateTelemetry(null, config.settings.speedUnit);
        cockpit.resetBlinkerVisuals();
        cockpit.showToast(
          snap.reconnectAttempt > 0 ? 'Connection lost — retrying…' : 'Disconnected',
          'warning',
        );
      } else if (snap.status === 'disconnected' && snap.lastError && userInitiatedConnect) {
        cockpit.showToast(snap.lastError, 'error');
      }
      lastStatus = snap.status;
    }
  };

  transport = new ControllerTransport({
    isNative: bridge.isNative(),
    onSnapshot: handleTransportSnapshot,
    onServerMessage: (msg) => {
      if (msg.type === 'telemetry') {
        telemetryActive = msg.active === true;
        latestSpeedKmh =
          msg.active && typeof msg.speed_kmh === 'number' && Number.isFinite(msg.speed_kmh)
            ? Math.abs(msg.speed_kmh)
            : 0;
        if (msg.active) {
          const leftActive =
            msg.blinker_left_active !== undefined
              ? msg.blinker_left_active
              : Boolean(msg.blinker_left);
          const rightActive =
            msg.blinker_right_active !== undefined
              ? msg.blinker_right_active
              : Boolean(msg.blinker_right);
          const hazardsOn =
            msg.hazards !== undefined
              ? msg.hazards
              : leftActive && rightActive;
          syncAutoRightMirror(rightActive, hazardsOn);
        }
        cockpit.updateTelemetry(msg, config.settings.speedUnit);
      }
    },
  });

  steering = new SteeringController({
    sliderEl: cockpit.sliderEl,
    getScreenAngle: () => bridge.getScreenAngle(),
    settings: config.settings,
    onChange: (value, meta) => {
      if (isWheelModeActive()) return;
      axes.steer = value;
      rawSteerDeg = meta.rawDeg;
      transport.setAxes(axes);

      const gyroAvail = steering.isGyroAvailable();
      if (gyroAvail !== lastGyroAvailable) {
        lastGyroAvailable = gyroAvail;
        cockpit.updateSteeringMode(config.settings.steeringMode, gyroAvail);
      }
      steerDirty = true;

      if (meta.crossedCenter) {
        bridge.selectionTick();
      }
    },
  });

  wheel = new WheelController({
    wheelEl: cockpit.wheelEl,
    isEnabled: () => isWheelModeActive(),
    getLockDeg: () => config.settings.wheelLockDeg,
    getDeadzone: () => config.settings.deadzone,
    getSensitivity: () => config.settings.sensitivity,
    getLinearity: () => config.settings.steerLinearity,
    getSmoothing: () => config.settings.wheelSmoothing,
    getMaxDegPerSec: () => config.settings.wheelMaxDegPerSec,
    getDragMode: () => config.settings.wheelDragMode,
    getSwipeFactor: () => config.settings.wheelSwipeFactor,
    getSpeedKmh: () => latestSpeedKmh,
    getSpeedSensitive: () => config.settings.speedSensitiveSteering,
    getInvert: () => config.settings.invertWheel,
    getAutoCenter: () => config.settings.autoCenter,
    getAutoCenterSpeed: () => config.settings.autoCenterSpeed,
    onChange: (value, meta) => {
      if (!isWheelModeActive()) return;
      axes.steer = value;
      rawSteerDeg = meta.angleDeg;
      transport.setAxes(axes);
      steerDirty = true;

      if (meta.crossedCenter && config.settings.centerDetent) {
        bridge.selectionTick();
      }
    },
  });

  pedals = new PedalController({
    deadzone: config.settings.pedalDeadzone,
    curve: config.settings.pedalCurve,
    onChange: ({ brake, gas, clutch }) => {
      axes.brake = brake;
      axes.gas = gas;
      axes.clutch = clutch;
      transport.setAxes(axes);
      pedalsDirty = true;
    },
  });

  buttons = new ButtonController({
    onAction: (action, pressed) => emitAction(action, pressed),
  });

  // Single requestAnimationFrame render loop for maximum smoothness on low-end devices
  const stopRafLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const renderFrame = (nowMs: number): void => {
    if (document.visibilityState === 'hidden') {
      rafId = null;
      return;
    }

    const dtSec = lastFrameMs > 0 ? Math.min(0.1, (nowMs - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = nowMs;

    const wheelActive = isWheelModeActive();
    if (wheelActive) {
      if (wheel.step(dtSec)) {
        steerDirty = true;
      }
    } else if (steering.step(dtSec)) {
      steerDirty = true;
    }

    if (steerDirty) {
      steerDirty = false;
      cockpit.updateSteering(
        axes.steer,
        wheelActive ? wheel.getAngleDeg() : rawSteerDeg,
        config.settings.wheelLockDeg,
        wheelActive && wheel.isActive(),
        steering.isGyroAvailable(),
      );
    }

    if (pedalsDirty) {
      pedalsDirty = false;
      cockpit.updatePedals(axes.brake, axes.gas, axes.clutch);
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  const startRafLoop = (): void => {
    if (rafId !== null || document.visibilityState === 'hidden') return;
    lastFrameMs = 0;
    rafId = requestAnimationFrame(renderFrame);
  };

  steering.start();
  wheel.bind();
  pedals.bind(cockpit.brakeEl, cockpit.gasEl, cockpit.clutchEl);
  buttons.bindAll(cockpit.root);

  lastGyroAvailable = steering.isGyroAvailable();
  cockpit.applyLayout(
    config.settings.layoutMode,
    config.settings.steeringMode,
    config.settings.transmissionType,
    config.settings.swapPedals,
    config.settings.showClutch,
    config.settings.lowEndMode,
    config.settings.shifterMode,
  );
  cockpit.wheelView.setInteractive(isWheelModeActive());
  cockpit.updateSteeringMode(config.settings.steeringMode, lastGyroAvailable);
  cockpit.updateSteering(0, 0, config.settings.wheelLockDeg, false, lastGyroAvailable);
  cockpit.updatePedals(0, 0, 0);
  cockpit.updateTransport(transport.getSnapshot());

  startRafLoop();

  // Safety cleanup when app is backgrounded or closed
  const releaseAllInputs = (): void => {
    buttons.releaseAll();
    cockpit.clearPendingTimers();
    cockpit.shifterView.releaseAll();
    pedals.reset();
    steering.resetSlider();
    axes.brake = 0;
    axes.gas = 0;
    axes.clutch = 0;
    if (config.settings.steeringMode === 'slider') {
      axes.steer = 0;
    }
    transport.setAxes(axes);
    transport.forceSendState();
    steerDirty = true;
    pedalsDirty = true;
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopRafLoop();
      releaseAllInputs();
    } else {
      void bridge.setKeepAwake(true);
      startRafLoop();
    }
  });

  window.addEventListener('beforeunload', () => {
    stopRafLoop();
    clearMirrorTimers();
    window.removeEventListener('error', handleGlobalError);
    window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    if (errorBannerTimer !== null) {
      clearTimeout(errorBannerTimer);
      errorBannerTimer = null;
    }
    releaseAllInputs();
    buttons.destroy();
    pedals.destroy();
    wheel.destroy();
    steering.destroy();
    cockpit.destroy();
    transport.destroy();
  });

  // Auto-connect if a PC host is saved; otherwise open Connect modal
  if (config.host) {
    transport.connect(config.host, config.port, config.connectionMode);
  } else {
    openConnectionModal();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((err) => {
    const mountEl = document.getElementById('app');
    if (mountEl) {
      mountEl.innerHTML = `<div style="padding:20px;color:#ef4444;background:#090c10;font-family:monospace;font-size:13px;">Startup error: ${String(err instanceof Error ? err.message : err)}</div>`;
    }
  });
});
