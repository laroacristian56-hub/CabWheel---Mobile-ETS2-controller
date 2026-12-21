import {
  ACTION_META,
  ActionId,
  ConnectionMode,
  DASH_ACTIONS,
  LayoutMode,
  ShifterMode,
  SpeedUnit,
  SteeringMode,
  TRUCK_ACTIONS,
  TelemetryPacket,
  TransmissionType,
} from '../core/protocol';
import { TransportSnapshot } from '../core/transport';
import { icons } from './icons';
import { ShifterView, GearSlot } from './shifter-view';
import { WheelView } from './wheel-view';

export type PanelTab = 'drive' | 'truck' | 'gears';

export interface CockpitCallbacks {
  onOpenConnect: () => void;
  onOpenSettings: () => void;
  onRecenter: () => void;
  onCycleSteeringMode: () => void;
  onCycleTransmission: () => void;
  onShifterAction: (action: ActionId, pressed: boolean) => void;
  onCameraChange: (value: number) => void;
  onCameraCenter: () => void;
  onWheelHorn?: (pressed: boolean) => void;
}

interface ActionVisual {
  icon: string;
  accent: 'emerald' | 'amber' | 'sky' | 'crimson';
  shortLabel?: string;
}

const ACTION_VISUALS: Partial<Record<ActionId, ActionVisual>> = {
  engine: { icon: icons.engine(19), accent: 'emerald' },
  lights: { icon: icons.lights(19), accent: 'amber' },
  high_beam: { icon: icons.highBeam(19), accent: 'sky' },
  wipers: { icon: icons.wipers(19), accent: 'sky' },
  cruise: { icon: icons.cruise(19), accent: 'sky' },
  horn: { icon: icons.horn(19), accent: 'amber' },
  cam_in: { icon: icons.cam1(19), accent: 'emerald' },
  cam_out: { icon: icons.cam2(19), accent: 'emerald' },

  engine_brake: { icon: icons.engineBrake(19), accent: 'amber' },
  retarder_down: { icon: icons.retarderDown(19), accent: 'crimson' },
  retarder_up: { icon: icons.retarderUp(19), accent: 'crimson' },
  diff_lock: { icon: icons.diffLock(19), accent: 'amber' },
  trailer_attach: { icon: icons.trailer(19), accent: 'emerald' },
  beacon: { icon: icons.beacon(19), accent: 'amber' },
  axle_lift: { icon: icons.axleLift(19), accent: 'sky' },
  cruise_res: { icon: icons.cruiseResume(19), accent: 'sky' },
};

const MODE_SHORT: Record<ConnectionMode, string> = {
  wifi: 'WIFI',
  usb_adb: 'USB',
  usb_tether: 'TETHER',
};

const STEER_MODE_LABELS: Record<SteeringMode, { text: string; icon: string }> = {
  gyro: { text: 'GYRO', icon: icons.gyro(13) },
  wheel: { text: 'WHEEL', icon: icons.wheel(13) },
  slider: { text: 'SLIDER', icon: icons.slider(13) },
};

const TRANS_LABELS: Record<TransmissionType, string> = {
  auto: 'AUTO',
  sequential: 'SEQ',
  h_shifter: 'H-SHIFT',
};

const AIO_MAIN_ACTIONS: ActionId[] = [
  'lights',
  'high_beam',
  'wipers',
  'beacon',
  'diff_lock',
  'axle_lift',
  'trailer_attach',
  'cruise',
  'engine',
  'hazards',
  'handbrake',
  'horn',
];

const AIO_SUB_ACTIONS: ActionId[] = [
  'engine_brake',
  'retarder_down',
  'retarder_up',
  'cruise_res',
  'cam_in',
  'cam_out',
];

const AIO_H_TOP: GearSlot[] = ['R', '1', '3', '5'];
const AIO_H_BOT: GearSlot[] = ['N', '2', '4', '6'];

function renderAioMainBtn(id: ActionId): string {
  const meta = ACTION_META[id];
  const vis = ACTION_VISUALS[id] ?? {
    icon:
      id === 'handbrake'
        ? icons.handbrake(17)
        : id === 'hazards'
          ? icons.hazards(17)
          : icons.dash(17),
    accent: (id === 'handbrake' || id === 'hazards' ? 'crimson' : 'sky') as ActionVisual['accent'],
  };
  const isDangerKey = id === 'handbrake' || id === 'hazards' || id === 'engine';
  const accent = id === 'engine' ? 'crimson' : vis.accent;
  const label =
    id === 'high_beam'
      ? 'HI BM'
      : id === 'trailer_attach'
        ? 'TRLR'
        : id === 'hazards'
          ? 'HAZ'
          : meta.shortLabel;
  const iconHtml = vis.icon.replace(/width="19" height="19"/g, 'width="16" height="16"');
  const holdCls = meta.mode === 'hold' ? ' is-hold' : '';
  const roundCls = isDangerKey ? ' is-round' : '';
  return `
    <button
      type="button"
      class="aio-btn${holdCls}${roundCls}"
      data-action="${id}"
      data-accent="${accent}"
      aria-label="${meta.label}"
    >
      <span class="aio-led" aria-hidden="true"></span>
      ${iconHtml}
      <span class="aio-label">${label}</span>
    </button>
  `;
}

function renderAioSubBtn(id: ActionId): string {
  const meta = ACTION_META[id];
  const short: Record<string, string> = {
    engine_brake: 'EBRK',
    retarder_down: 'RET−',
    retarder_up: 'RET+',
    cruise_res: 'RES',
    cam_in: 'C1',
    cam_out: 'C2',
  };
  return `
    <button
      type="button"
      class="aio-sub-btn"
      data-action="${id}"
      aria-label="${meta.label}"
    >${short[id] ?? meta.shortLabel}</button>
  `;
}

const KM_TO_MI = 0.621371;

const TELEMETRY_SYNCED_ACTIONS = new Set<ActionId>([
  'left_blinker',
  'right_blinker',
  'hazards',
  'beacon',
  'lights',
  'wipers',
  'engine',
  'handbrake',
  'high_beam',
  'cruise',
  'engine_brake',
  'diff_lock',
  'axle_lift',
  'trailer_attach',
]);

function renderAioTelemetryStrip(): string {
  return `
    <div class="aio-telem-strip" data-role="aio-telem-strip" aria-label="Live truck telemetry">
      <div class="aio-telem-top">
        <div class="aio-telem-speed-wrap">
          <span class="aio-telem-speed" data-role="telem-speed">0</span>
          <span class="aio-telem-unit" data-role="telem-unit">km/h</span>
        </div>
        <span class="aio-telem-limit is-hidden" data-role="telem-limit">80</span>
        <div class="aio-telem-badges">
          <span class="aio-telem-gear is-neutral" data-role="telem-gear">N</span>
          <span class="aio-telem-cc is-hidden" data-role="telem-cc">CC</span>
        </div>
        <div class="aio-telem-warns">
          <span class="aio-telem-warn is-hidden" data-role="telem-warn-air">AIR</span>
          <span class="aio-telem-warn is-hidden" data-role="telem-warn-batt">BATT</span>
          <span class="aio-telem-warn is-hidden" data-role="telem-warn-temp">TEMP</span>
        </div>
      </div>
      <div class="aio-telem-bars">
        <div class="aio-telem-meter">
          <span class="aio-telem-meter-lbl">RPM</span>
          <div class="aio-telem-track">
            <div class="aio-telem-fill is-rpm" data-role="telem-rpm-fill"></div>
          </div>
          <span class="aio-telem-meter-val" data-role="telem-rpm-val">0</span>
        </div>
        <div class="aio-telem-meter">
          <span class="aio-telem-meter-lbl">FUEL</span>
          <div class="aio-telem-track">
            <div class="aio-telem-fill is-fuel" data-role="telem-fuel-fill"></div>
          </div>
          <span class="aio-telem-meter-val" data-role="telem-fuel-val">--%</span>
        </div>
      </div>
    </div>
  `;
}

function renderAioButtons(): string {
  return `
    ${renderAioTelemetryStrip()}
    <div class="aio-main-grid">${AIO_MAIN_ACTIONS.map(renderAioMainBtn).join('')}</div>
    <div class="aio-sub-row">${AIO_SUB_ACTIONS.map(renderAioSubBtn).join('')}</div>
  `;
}

function renderAioTransmissionBox(): string {
  const renderSlot = (slot: GearSlot): string => {
    const cls =
      slot === 'R'
        ? 'aio-gear is-reverse'
        : slot === 'N'
          ? 'aio-gear is-neutral is-engaged'
          : 'aio-gear';
    return `<button type="button" class="${cls}" data-aio-gear="${slot}" aria-label="Gear ${slot}">${slot}</button>`;
  };

  return `
    <div class="aio-trans-box" data-role="aio-trans-box" data-trans="h_shifter" aria-label="Transmission controls">
      <!-- H-SHIFTER GATE -->
      <div class="aio-trans-view aio-trans-h">
        <div class="aio-h-gate">
          <div class="aio-h-row">${AIO_H_TOP.map(renderSlot).join('')}</div>
          <div class="aio-h-rail" aria-hidden="true">
            <span></span><span></span><span></span><span></span>
            <i></i>
          </div>
          <div class="aio-h-row">${AIO_H_BOT.map(renderSlot).join('')}</div>
        </div>
        <div class="aio-h-side">
          <button type="button" class="aio-toggle-pill" data-role="aio-range-btn" aria-pressed="false">R:L</button>
          <button type="button" class="aio-toggle-pill" data-role="aio-split-btn" aria-pressed="false">S:L</button>
        </div>
      </div>

      <!-- SEQUENTIAL MANUAL -->
      <div class="aio-trans-view aio-trans-seq">
        <button type="button" class="aio-seq-paddle" data-action="shift_down" aria-label="Shift Down">
          <span>−</span><small>DOWN</small>
        </button>
        <div class="aio-seq-readout" data-role="aio-seq-gear">N</div>
        <button type="button" class="aio-seq-paddle is-up" data-action="shift_up" aria-label="Shift Up">
          <span>+</span><small>UP</small>
        </button>
      </div>

      <!-- AUTOMATIC (R / N / D) -->
      <div class="aio-trans-view aio-trans-auto">
        <button type="button" class="aio-auto-btn is-rev" data-aio-auto="R" aria-label="Reverse">R</button>
        <button type="button" class="aio-auto-btn is-neu is-engaged" data-aio-auto="N" aria-label="Neutral">N</button>
        <button type="button" class="aio-auto-btn is-drv" data-aio-auto="D" aria-label="Drive">D</button>
      </div>
    </div>
  `;
}

function renderGridButtons(ids: ActionId[]): string {
  return ids
    .map((id) => {
      const meta = ACTION_META[id];
      const vis = ACTION_VISUALS[id] ?? { icon: icons.dash(18), accent: 'sky' as const };
      const label = vis.shortLabel ?? meta.shortLabel;
      const holdTag = meta.mode === 'hold' ? '<span class="dash-hold-tag">HOLD</span>' : '';
      return `
        <button
          type="button"
          class="dash-btn"
          data-action="${id}"
          data-accent="${vis.accent}"
          aria-label="${meta.label}"
        >
          <span class="dash-led" aria-hidden="true"></span>
          ${vis.icon}
          <span class="dash-label">${label}</span>
          ${holdTag}
        </button>
      `;
    })
    .join('');
}

function renderPedalMarkup(
  kind: 'brake' | 'gas' | 'clutch',
  label: string,
  role: string,
): string {
  return `
    <div
      class="pedal pedal-${kind}"
      data-pedal="${kind}"
      data-role="${role}"
      role="slider"
      aria-label="${label} Pedal"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow="0"
    >
      <div class="pedal-fill" data-role="${kind}-fill"></div>
      <div class="pedal-ticks" aria-hidden="true">
        <span class="pedal-tick" style="bottom:75%"><em>75</em></span>
        <span class="pedal-tick" style="bottom:50%"><em>50</em></span>
        <span class="pedal-tick" style="bottom:25%"><em>25</em></span>
      </div>
      <div class="pedal-top">
        <span class="pedal-name">${label}</span>
        <span class="pedal-pct" data-role="${kind}-pct">0%</span>
      </div>
      <div class="pedal-ribs" aria-hidden="true">
        <span class="pedal-rib"></span>
        <span class="pedal-rib"></span>
        <span class="pedal-rib"></span>
      </div>
    </div>
  `;
}

export class CockpitUI {
  readonly root: HTMLDivElement;
  readonly sliderEl: HTMLDivElement;
  readonly wheelEl: HTMLDivElement;
  readonly brakeEl: HTMLDivElement;
  readonly gasEl: HTMLDivElement;
  readonly clutchEl: HTMLDivElement;
  readonly cameraEl: HTMLInputElement;
  readonly wheelView: WheelView;
  readonly shifterView: ShifterView;

  private readonly statusPill: HTMLButtonElement;
  private readonly statusText: HTMLSpanElement;
  private readonly gearBadgeBtn: HTMLButtonElement;
  private readonly gearBadgeText: HTMLSpanElement;
  private readonly steerCycleBtn: HTMLButtonElement;
  private readonly transCycleBtn: HTMLButtonElement;
  private readonly recenterBtn: HTMLButtonElement;
  private readonly dashToggleBtn: HTMLButtonElement;

  private readonly steerStrip: HTMLDivElement;
  private readonly steerFillLeft: HTMLDivElement;
  private readonly steerFillRight: HTMLDivElement;
  private readonly steerThumb: HTMLDivElement;
  private readonly steerReadout: HTMLSpanElement;

  private readonly cockpitMain: HTMLDivElement;
  private readonly brakeFill: HTMLDivElement;
  private readonly brakePct: HTMLSpanElement;
  private readonly gasFill: HTMLDivElement;
  private readonly gasPct: HTMLSpanElement;
  private readonly clutchFill: HTMLDivElement;
  private readonly clutchPct: HTMLSpanElement;

  private readonly panelShell: HTMLDivElement;
  private readonly tabBtns: HTMLButtonElement[];
  private readonly tabPanels: Record<PanelTab, HTMLDivElement>;
  private readonly drawerCloseBtn: HTMLButtonElement;

  private readonly bridgeText: HTMLSpanElement;
  private readonly bridgeDot: HTMLSpanElement;
  private readonly txText: HTMLSpanElement;

  private readonly wheelCenterStatus: HTMLSpanElement;
  private readonly toastEl: HTMLDivElement;
  private readonly aioGearBtns = new Map<GearSlot, HTMLButtonElement>();
  private readonly aioAutoBtns = new Map<'R' | 'N' | 'D', HTMLButtonElement>();
  private readonly actionButtons = new Map<ActionId, HTMLElement[]>();
  private leftBlinkOn = false;
  private rightBlinkOn = false;
  private hazardsOn = false;
  private beaconOn = false;
  private lightsStage = 0;
  private wipersStage = 0;
  private readonly toggleStates = new Map<ActionId, boolean>();
  private readonly aioTransBox: HTMLDivElement;
  private readonly aioSeqGearEl: HTMLDivElement;
  private readonly aioRangeBtn: HTMLButtonElement;
  private readonly aioSplitBtn: HTMLButtonElement;

  private readonly telemStrip: HTMLDivElement;
  private readonly telemSpeedEl: HTMLSpanElement;
  private readonly telemUnitEl: HTMLSpanElement;
  private readonly telemLimitEl: HTMLSpanElement;
  private readonly telemGearEl: HTMLSpanElement;
  private readonly telemCcEl: HTMLSpanElement;
  private readonly telemWarnAirEl: HTMLSpanElement;
  private readonly telemWarnBattEl: HTMLSpanElement;
  private readonly telemWarnTempEl: HTMLSpanElement;
  private readonly telemRpmFill: HTMLDivElement;
  private readonly telemRpmValEl: HTMLSpanElement;
  private readonly telemFuelFill: HTMLDivElement;
  private readonly telemFuelValEl: HTMLSpanElement;

  private telemetryActive = false;
  private lastTelemetryPacket: TelemetryPacket | null = null;
  private lastSpeedUnit: SpeedUnit = 'kmh';
  private lastTelemStripActive = false;
  private lastTelemPaused = false;
  private lastTelemSpeed = '';
  private lastTelemUnit = 'km/h';
  private lastTelemLimitShow = false;
  private lastTelemLimitText = '';
  private lastTelemLimitOver = false;
  private lastTelemGearText = 'N';
  private lastTelemGearRev = false;
  private lastTelemGearNeu = true;
  private lastTelemCcShow = false;
  private lastTelemCcText = '';
  private lastTelemRpmScale = -1;
  private lastTelemRpmLevel = 'normal';
  private lastTelemRpmText = '0';
  private lastTelemFuelScale = -1;
  private lastTelemFuelLevel = 'ok';
  private lastTelemFuelText = '--%';
  private lastTelemWarnAir = false;
  private lastTelemWarnBatt = false;
  private lastTelemWarnTemp = false;

  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private autoShiftTimer: ReturnType<typeof setTimeout> | null = null;
  private trackObserver: ResizeObserver | null = null;
  private cachedTrackWidth = 0;
  private readonly onShifterAction: CockpitCallbacks['onShifterAction'];
  private readonly cleanupFns: Array<() => void> = [];

  private currentLayout: LayoutMode = 'all_in_one';
  private currentSteerMode: SteeringMode = 'gyro';
  private isWheelLayoutActive = false;
  private isWheelVisible = true;
  private currentTab: PanelTab = 'drive';
  private dashDrawerOpen = false;
  private gyroAvailable = true;

  // Cached formatted strings for zero-churn 60Hz DOM updates
  private lastSteerRounded = Number.NaN;
  private lastSteerText = '';
  private lastBrakePct = -1;
  private lastGasPct = -1;
  private lastClutchPct = -1;
  private lastGearText = 'N';
  private lastBrakeActive = false;
  private lastGasActive = false;
  private lastClutchActive = false;
  private lastStatusAttr = 'disconnected';
  private lastStatusText = 'OFFLINE';
  private lastBridgeState = '';
  private lastBridgeText = 'OFFLINE';
  private lastTxText = 'TX 0Hz';

  constructor(mountEl: HTMLElement, callbacks: CockpitCallbacks) {
    this.onShifterAction = callbacks.onShifterAction;
    this.root = document.createElement('div');
    this.root.className = 'cockpit';

    this.wheelView = new WheelView({
      onReset: () => callbacks.onRecenter(),
      onHorn: callbacks.onWheelHorn,
    });
    this.wheelEl = this.wheelView.wheelEl;

    this.shifterView = new ShifterView({
      onAction: callbacks.onShifterAction,
      onGearDisplayChange: (label) => this.setGearDisplay(label),
      onStateChange: (st) => this.syncAioShifter(st),
    });

    this.root.innerHTML = `
      <header class="topbar">
        <div class="topbar-left">
          <button
            type="button"
            class="status-pill"
            data-role="status-pill"
            data-status="disconnected"
            aria-label="Open connection menu"
          >
            <span class="status-dot" aria-hidden="true"></span>
            <span class="status-text" data-role="status-text">OFFLINE</span>
          </button>

          <button
            type="button"
            class="gear-badge"
            data-role="gear-badge"
            aria-label="Toggle shifter panel"
          >
            <span data-role="gear-text">N</span>
          </button>
        </div>

        <div class="topbar-right">
          <button
            type="button"
            class="top-btn top-btn-trans"
            data-role="trans-cycle-btn"
            aria-label="Switch transmission type"
          >
            <span>H-SHIFT</span>
          </button>

          <button
            type="button"
            class="top-btn top-btn-mode"
            data-role="steer-cycle-btn"
            aria-label="Switch steering mode"
          >
            ${icons.gyro(13)}<span>GYRO</span>
          </button>

          <button
            type="button"
            class="top-btn top-btn-zero"
            data-role="recenter-btn"
            aria-label="Recenter steering"
          >
            ${icons.recenter(13)}<span>ZERO</span>
          </button>

          <button
            type="button"
            class="top-btn top-btn-dash"
            data-role="dash-toggle-btn"
            aria-label="Toggle dash drawer"
          >
            ${icons.dash(13)}<span>DASH</span>
          </button>

          <button
            type="button"
            class="top-btn top-btn-icon"
            data-role="settings-btn"
            aria-label="Settings"
          >
            ${icons.settings(16)}
          </button>
        </div>
      </header>

      <section class="steer-strip" data-role="steer-strip" aria-label="Steering indicator">
        <div class="steer-track" data-role="steer-slider">
          <div class="steer-fill-left" data-role="steer-fill-left"></div>
          <div class="steer-fill-right" data-role="steer-fill-right"></div>
          <span class="steer-center-line" aria-hidden="true"></span>
          <span class="steer-quarter-mark" style="left:25%" aria-hidden="true"></span>
          <span class="steer-quarter-mark" style="left:75%" aria-hidden="true"></span>
          <div class="steer-thumb" data-role="steer-thumb"></div>
        </div>
        <span class="steer-readout" data-role="steer-readout">0°</span>
      </section>

      <main class="cockpit-main" data-role="cockpit-main">
        <section class="wheel-mount" data-role="wheel-mount" aria-label="Steering wheel">
          <div class="aio-blinker-row" aria-label="Indicators">
            <button type="button" class="aio-blink-btn" data-action="left_blinker" aria-label="Left Blinker">
              ${icons.leftBlinker(18)}
            </button>
            <button type="button" class="aio-blink-btn" data-action="right_blinker" aria-label="Right Blinker">
              ${icons.rightBlinker(18)}
            </button>
          </div>
        </section>

        <section class="zone-left" aria-label="Left controls">
          <div class="quick-row quick-row-left">
            <button type="button" class="quick-btn is-amber" data-action="left_blinker" aria-label="Left Blinker">
              ${icons.leftBlinker(17)}
              <span class="quick-label">L</span>
            </button>
            <button type="button" class="quick-btn is-amber" data-action="hazards" aria-label="Hazard Lights">
              ${icons.hazards(17)}
              <span class="quick-label">HAZ</span>
            </button>
            <button type="button" class="quick-btn is-crimson" data-action="handbrake" aria-label="Parking Brake">
              ${icons.handbrake(17)}
              <span class="quick-label">PARK</span>
            </button>
          </div>

          <div class="pedal-slot-left">
            ${renderPedalMarkup('clutch', 'CLUTCH', 'clutch-pedal')}
            ${renderPedalMarkup('brake', 'BRAKE', 'brake-pedal')}
          </div>
        </section>

        <section class="zone-center" aria-label="Center controls">
          <div class="paddle-row">
            <button type="button" class="paddle-btn" data-action="shift_down" aria-label="Shift Down">
              ${icons.shiftDown(17)}<span>SHIFT −</span>
            </button>
            <button type="button" class="paddle-btn is-up" data-action="shift_up" aria-label="Shift Up">
              <span>SHIFT +</span>${icons.shiftUp(17)}
            </button>
          </div>

          <div class="wheel-quick-col" aria-label="Quick wheel controls">
            <button type="button" class="wq-btn is-shift" data-action="shift_up" aria-label="Shift Up">
              ${icons.shiftUp(16)}<span>SHIFT +</span>
            </button>
            <button type="button" class="wq-btn is-shift" data-action="shift_down" aria-label="Shift Down">
              ${icons.shiftDown(16)}<span>SHIFT −</span>
            </button>
            <div class="wq-pair">
              <button type="button" class="wq-btn is-amber" data-action="left_blinker" aria-label="Left Blinker">
                ${icons.leftBlinker(16)}<span>L</span>
              </button>
              <button type="button" class="wq-btn is-amber" data-action="right_blinker" aria-label="Right Blinker">
                ${icons.rightBlinker(16)}<span>R</span>
              </button>
            </div>
            <button type="button" class="wq-btn is-crimson" data-action="handbrake" aria-label="Parking Brake">
              ${icons.handbrake(15)}<span>PARK</span>
            </button>
            <button type="button" class="wq-btn is-dash" data-role="wheel-dash-btn" aria-label="Open Dash Controls">
              ${icons.dash(15)}<span>DASH</span>
            </button>
            <span class="wq-status" data-role="wheel-center-status">TX 0Hz</span>
          </div>

          <div class="aio-panel" data-role="aio-panel" aria-label="All truck controls">
            ${renderAioButtons()}
          </div>

          <div class="panel-shell" data-role="panel-shell">
            <div class="panel-tabs" role="tablist" aria-label="Control tabs">
              <button type="button" class="panel-tab is-active" role="tab" data-tab="drive">DRIVE</button>
              <button type="button" class="panel-tab" role="tab" data-tab="truck">TRUCK</button>
              <button type="button" class="panel-tab" role="tab" data-tab="gears">GEARS</button>
              <button type="button" class="drawer-close-btn" data-role="drawer-close" aria-label="Close dash drawer">
                ${icons.close(16)}
              </button>
            </div>

            <div class="panel-body">
              <div class="tab-panel is-active" data-panel="drive">
                <div class="button-box">
                  ${renderGridButtons(DASH_ACTIONS)}
                </div>
              </div>
              <div class="tab-panel" data-panel="truck">
                <div class="button-box">
                  ${renderGridButtons(TRUCK_ACTIONS)}
                </div>
              </div>
              <div class="tab-panel" data-panel="gears" data-role="gears-panel"></div>
            </div>
          </div>

          <div class="status-footer">
            <span class="footer-health">
              <span class="footer-dot" data-role="bridge-dot" aria-hidden="true"></span>
              <span data-role="bridge-text">OFFLINE</span>
            </span>
            <span class="footer-tx" data-role="tx-text">TX 0Hz</span>
          </div>
        </section>

        <section class="zone-right" aria-label="Right controls">
          <div class="quick-row quick-row-right">
            <button type="button" class="quick-btn is-amber" data-action="right_blinker" aria-label="Right Blinker">
              ${icons.rightBlinker(17)}
              <span class="quick-label">R</span>
            </button>
            <button type="button" class="quick-btn is-sky is-classic-only" data-action="shift_down" aria-label="Shift Down">
              ${icons.shiftDown(16)}
              <span class="quick-label">−</span>
            </button>
            <button type="button" class="quick-btn is-sky is-classic-only" data-action="shift_up" aria-label="Shift Up">
              ${icons.shiftUp(16)}
              <span class="quick-label">+</span>
            </button>
            <button type="button" class="quick-btn is-amber is-manual-only" data-action="engine_brake" aria-label="Engine Brake">
              ${icons.engineBrake(16)}
              <span class="quick-label">EBRK</span>
            </button>
          </div>

          <div class="pedal-slot-right">
            <div class="camera-trans-stack">
              <label class="camera-control">
                <span class="camera-control-title">CAMERA</span>
                <span class="camera-track-wrap">
                  <span class="camera-end-label">L</span>
                  <input type="range" class="camera-slider" data-role="camera-slider" min="-100" max="100" value="0" aria-label="Look left or right; returns to center when released" />
                  <span class="camera-end-label">R</span>
                </span>
                <span class="camera-control-hint">RELEASE TO CENTER</span>
              </label>
              ${renderAioTransmissionBox()}
            </div>
            ${renderPedalMarkup('gas', 'GAS', 'gas-pedal')}
          </div>
        </section>
      </main>
    `;

    // Mount WheelView BELOW the blinker row inside wheel-mount
    const wheelMount = this.root.querySelector<HTMLElement>('[data-role="wheel-mount"]')!;
    wheelMount.appendChild(this.wheelView.root);
    this.root.querySelector<HTMLElement>('[data-role="gears-panel"]')!.appendChild(this.shifterView.root);

    // Toast & Portrait Hint
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');

    const rotateHint = document.createElement('div');
    rotateHint.className = 'rotate-hint';
    rotateHint.innerHTML = `
      ${icons.rotate(40)}
      <h2>Rotate to Landscape</h2>
      <p>Turn your phone sideways for full cockpit controls and dual-thumb pedals.</p>
      <button type="button" class="btn btn-amber" data-action="dismiss-rotate">Continue Anyway</button>
    `;
    const on = <K extends keyof HTMLElementEventMap>(
      el: EventTarget | null,
      type: K,
      handler: (ev: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ): void => {
      if (!el) return;
      el.addEventListener(type, handler as EventListener, options);
      this.cleanupFns.push(() => el.removeEventListener(type, handler as EventListener, options));
    };

    on(rotateHint.querySelector('[data-action="dismiss-rotate"]'), 'click', () => {
      rotateHint.classList.add('is-dismissed');
    });

    mountEl.appendChild(this.root);
    mountEl.appendChild(this.toastEl);
    mountEl.appendChild(rotateHint);

    // Cache DOM references
    this.statusPill = this.root.querySelector('[data-role="status-pill"]')!;
    this.statusText = this.root.querySelector('[data-role="status-text"]')!;
    this.gearBadgeBtn = this.root.querySelector('[data-role="gear-badge"]')!;
    this.gearBadgeText = this.root.querySelector('[data-role="gear-text"]')!;
    this.steerCycleBtn = this.root.querySelector('[data-role="steer-cycle-btn"]')!;
    this.transCycleBtn = this.root.querySelector('[data-role="trans-cycle-btn"]')!;
    this.recenterBtn = this.root.querySelector('[data-role="recenter-btn"]')!;
    this.dashToggleBtn = this.root.querySelector('[data-role="dash-toggle-btn"]')!;

    this.steerStrip = this.root.querySelector('[data-role="steer-strip"]')!;
    this.sliderEl = this.root.querySelector('[data-role="steer-slider"]')!;
    this.steerFillLeft = this.root.querySelector('[data-role="steer-fill-left"]')!;
    this.steerFillRight = this.root.querySelector('[data-role="steer-fill-right"]')!;
    this.steerThumb = this.root.querySelector('[data-role="steer-thumb"]')!;
    this.steerReadout = this.root.querySelector('[data-role="steer-readout"]')!;

    this.cockpitMain = this.root.querySelector('[data-role="cockpit-main"]')!;
    this.brakeEl = this.root.querySelector('[data-role="brake-pedal"]')!;
    this.brakeFill = this.root.querySelector('[data-role="brake-fill"]')!;
    this.brakePct = this.root.querySelector('[data-role="brake-pct"]')!;
    this.gasEl = this.root.querySelector('[data-role="gas-pedal"]')!;
    this.gasFill = this.root.querySelector('[data-role="gas-fill"]')!;
    this.gasPct = this.root.querySelector('[data-role="gas-pct"]')!;
    this.clutchEl = this.root.querySelector('[data-role="clutch-pedal"]')!;
    this.cameraEl = this.root.querySelector('[data-role="camera-slider"]')!;
    this.clutchFill = this.root.querySelector('[data-role="clutch-fill"]')!;
    this.clutchPct = this.root.querySelector('[data-role="clutch-pct"]')!;

    this.panelShell = this.root.querySelector('[data-role="panel-shell"]')!;
    this.tabBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-tab]'));
    this.tabPanels = {
      drive: this.root.querySelector('[data-panel="drive"]')!,
      truck: this.root.querySelector('[data-panel="truck"]')!,
      gears: this.root.querySelector('[data-panel="gears"]')!,
    };
    this.drawerCloseBtn = this.root.querySelector('[data-role="drawer-close"]')!;

    this.bridgeText = this.root.querySelector('[data-role="bridge-text"]')!;
    this.bridgeDot = this.root.querySelector('[data-role="bridge-dot"]')!;
    this.txText = this.root.querySelector('[data-role="tx-text"]')!;
    this.wheelCenterStatus = this.root.querySelector('[data-role="wheel-center-status"]')!;
    this.aioTransBox = this.root.querySelector('[data-role="aio-trans-box"]')!;
    this.aioSeqGearEl = this.root.querySelector('[data-role="aio-seq-gear"]')!;
    this.aioRangeBtn = this.root.querySelector('[data-role="aio-range-btn"]')!;
    this.aioSplitBtn = this.root.querySelector('[data-role="aio-split-btn"]')!;

    this.telemStrip = this.root.querySelector('[data-role="aio-telem-strip"]')!;
    this.telemSpeedEl = this.root.querySelector('[data-role="telem-speed"]')!;
    this.telemUnitEl = this.root.querySelector('[data-role="telem-unit"]')!;
    this.telemLimitEl = this.root.querySelector('[data-role="telem-limit"]')!;
    this.telemGearEl = this.root.querySelector('[data-role="telem-gear"]')!;
    this.telemCcEl = this.root.querySelector('[data-role="telem-cc"]')!;
    this.telemWarnAirEl = this.root.querySelector('[data-role="telem-warn-air"]')!;
    this.telemWarnBattEl = this.root.querySelector('[data-role="telem-warn-batt"]')!;
    this.telemWarnTempEl = this.root.querySelector('[data-role="telem-warn-temp"]')!;
    this.telemRpmFill = this.root.querySelector('[data-role="telem-rpm-fill"]')!;
    this.telemRpmValEl = this.root.querySelector('[data-role="telem-rpm-val"]')!;
    this.telemFuelFill = this.root.querySelector('[data-role="telem-fuel-fill"]')!;
    this.telemFuelValEl = this.root.querySelector('[data-role="telem-fuel-val"]')!;

    let cameraWasMoved = false;
    const reportCamera = (): void => {
      const value = Number(this.cameraEl.value) / 100;
      cameraWasMoved ||= value !== 0;
      callbacks.onCameraChange(value);
    };
    const recenterCamera = (): void => {
      if (!cameraWasMoved) return;
      cameraWasMoved = false;
      this.cameraEl.value = '0';
      callbacks.onCameraChange(0);
      callbacks.onCameraCenter();
    };
    on(this.cameraEl, 'input', reportCamera);
    on(this.cameraEl, 'pointerup', recenterCamera);
    on(this.cameraEl, 'pointercancel', recenterCamera);
    on(this.cameraEl, 'blur', recenterCamera);
    on(window, 'blur', recenterCamera);
    const onVisibilityChange = (): void => {
      if (document.hidden) recenterCamera();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.cleanupFns.push(() => document.removeEventListener('visibilitychange', onVisibilityChange));

    this.root.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
      const action = el.dataset.action as ActionId | undefined;
      if (!action) return;
      const list = this.actionButtons.get(action);
      if (list) list.push(el);
      else this.actionButtons.set(action, [el]);
    });
    this.syncAioShifter({
      gear: this.shifterView.getActiveGear(),
      rangeHigh: false,
      splitterHigh: false,
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-aio-gear]').forEach((btn) => {
      const slot = btn.dataset.aioGear as GearSlot;
      this.aioGearBtns.set(slot, btn);
      const press = (e: Event): void => {
        e.preventDefault();
        this.shifterView.selectGear(slot);
      };
      on(btn, 'touchstart', press, { passive: false });
      on(btn, 'pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        press(e);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-aio-auto]').forEach((btn) => {
      const mode = btn.dataset.aioAuto as 'R' | 'N' | 'D';
      this.aioAutoBtns.set(mode, btn);
      const press = (e: Event): void => {
        e.preventDefault();
        this.aioAutoBtns.forEach((b, k) => b.classList.toggle('is-engaged', k === mode));
        if (mode === 'R') {
          this.shifterView.selectGear('R');
        } else if (mode === 'N') {
          this.shifterView.selectGear('N');
        } else {
          if (this.autoShiftTimer !== null) {
            clearTimeout(this.autoShiftTimer);
            this.autoShiftTimer = null;
          }
          callbacks.onShifterAction('shift_up', true);
          this.autoShiftTimer = setTimeout(() => {
            this.autoShiftTimer = null;
            callbacks.onShifterAction('shift_up', false);
          }, 70);
          this.setGearDisplay('D');
        }
      };
      on(btn, 'touchstart', press, { passive: false });
      on(btn, 'pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        press(e);
      });
    });

    const bindAioToggle = (btn: HTMLButtonElement, fn: () => void): void => {
      on(
        btn,
        'touchstart',
        (e) => {
          e.preventDefault();
          fn();
        },
        { passive: false },
      );
      on(btn, 'pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        e.preventDefault();
        fn();
      });
    };
    bindAioToggle(this.aioRangeBtn, () => this.shifterView.toggleRange());
    bindAioToggle(this.aioSplitBtn, () => this.shifterView.toggleSplitter());

    // Cache slider track width without hitting layout in rAF
    if (typeof ResizeObserver !== 'undefined') {
      this.trackObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) {
          this.cachedTrackWidth = entry.contentRect.width;
        }
      });
      this.trackObserver.observe(this.sliderEl);
    }

    // Bind top bar & drawer events
    on(this.statusPill, 'click', () => callbacks.onOpenConnect());
    on(this.transCycleBtn, 'click', () => callbacks.onCycleTransmission());
    on(this.steerCycleBtn, 'click', () => callbacks.onCycleSteeringMode());
    on(this.recenterBtn, 'click', () => callbacks.onRecenter());
    on(this.dashToggleBtn, 'click', () => this.toggleDashDrawer());
    on(this.root.querySelector('[data-role="wheel-dash-btn"]'), 'click', () => {
      this.toggleDashDrawer();
    });
    on(this.drawerCloseBtn, 'click', () => this.setDashDrawerOpen(false));
    on(this.root.querySelector('[data-role="settings-btn"]'), 'click', () => {
      callbacks.onOpenSettings();
    });

    on(this.gearBadgeBtn, 'click', () => {
      if (this.isWheelLayoutActive) {
        if (this.dashDrawerOpen && this.currentTab === 'gears') {
          this.setDashDrawerOpen(false);
        } else {
          this.setActiveTab('gears');
          this.setDashDrawerOpen(true);
        }
      } else {
        this.setActiveTab(this.currentTab === 'gears' ? 'drive' : 'gears');
      }
    });

    this.tabBtns.forEach((btn) => {
      on(btn, 'click', () => {
        const tab = btn.dataset.tab as PanelTab;
        this.setActiveTab(tab);
      });
    });

    this.setActiveTab('drive');
  }

  applyLayout(
    layoutMode: LayoutMode,
    steeringMode: SteeringMode,
    transmissionType: TransmissionType,
    swapPedals: boolean,
    showClutch: boolean,
    lowEndMode: boolean,
    shifterMode: ShifterMode,
  ): void {
    const prevLayout = this.currentLayout;
    this.currentLayout = layoutMode;
    this.currentSteerMode = steeringMode;
    this.isWheelLayoutActive = layoutMode === 'wheel' || (layoutMode !== 'all_in_one' && steeringMode === 'wheel');
    this.isWheelVisible = layoutMode === 'all_in_one' || this.isWheelLayoutActive;

    document.documentElement.classList.toggle('is-low-end', lowEndMode);

    const visualLayout = layoutMode === 'all_in_one' ? 'all_in_one' : this.isWheelLayoutActive ? 'wheel' : layoutMode;
    this.root.dataset.layout = visualLayout;
    this.root.dataset.steerMode = steeringMode;
    this.root.dataset.trans = transmissionType;
    this.aioTransBox.dataset.trans = transmissionType;
    this.transCycleBtn.innerHTML = `<span>${TRANS_LABELS[transmissionType]}</span>`;
    this.cockpitMain.classList.toggle('is-swapped', swapPedals);
    this.cockpitMain.classList.toggle('has-clutch', showClutch || layoutMode === 'manual');

    this.shifterView.setMode(shifterMode);

    // Hide steering strip when rotary wheel is active (show slider strip in all_in_one + slider mode)
    const showSteerStrip =
      layoutMode === 'all_in_one'
        ? steeringMode === 'slider'
        : !this.isWheelLayoutActive;
    this.steerStrip.classList.toggle('is-hidden', !showSteerStrip);
    this.steerStrip.classList.toggle('is-slider-mode', steeringMode === 'slider');

    // Top bar conditional controls
    this.recenterBtn.classList.toggle('is-hidden', steeringMode === 'slider');
    this.dashToggleBtn.classList.toggle('is-hidden', !this.isWheelLayoutActive);

    // Reset dash drawer when leaving wheel layout
    if (!this.isWheelLayoutActive && this.dashDrawerOpen) {
      this.setDashDrawerOpen(false);
    }

    // Default active tab when switching into Manual layout
    if (layoutMode === 'manual' && prevLayout !== 'manual') {
      this.setActiveTab('gears');
    } else if (layoutMode === 'classic' && prevLayout === 'manual' && this.currentTab === 'gears') {
      this.setActiveTab('drive');
    }

    // Refresh cached track width after layout transition
    if (!this.isWheelLayoutActive) {
      requestAnimationFrame(() => {
        this.cachedTrackWidth = this.sliderEl.clientWidth;
      });
    }
  }

  setActiveTab(tab: PanelTab): void {
    this.currentTab = tab;
    this.tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    (Object.keys(this.tabPanels) as PanelTab[]).forEach((key) => {
      this.tabPanels[key].classList.toggle('is-active', key === tab);
    });
  }

  setDashDrawerOpen(open: boolean): void {
    this.dashDrawerOpen = open;
    this.panelShell.classList.toggle('is-drawer-open', open);
    this.dashToggleBtn.classList.toggle('is-active', open);
  }

  toggleDashDrawer(): void {
    this.setDashDrawerOpen(!this.dashDrawerOpen);
  }

  updateTransport(snap: TransportSnapshot): void {
    if (snap.status !== this.lastStatusAttr) {
      this.lastStatusAttr = snap.status;
      this.statusPill.dataset.status = snap.status;
    }

    const modeLabel = MODE_SHORT[snap.mode];
    let nextStatusText: string;
    if (snap.status === 'connected') {
      const rtt = snap.rttMs !== null ? ` ${snap.rttMs}ms` : '';
      nextStatusText = `${modeLabel}${rtt}`;
    } else if (snap.status === 'connecting') {
      nextStatusText = snap.reconnectAttempt > 0 ? `RETRY #${snap.reconnectAttempt}` : 'CONNECTING';
    } else {
      nextStatusText = 'OFFLINE';
    }
    if (nextStatusText !== this.lastStatusText) {
      this.lastStatusText = nextStatusText;
      this.statusText.textContent = nextStatusText;
    }

    const txLabel = `TX ${snap.txRateHz}Hz`;
    if (txLabel !== this.lastTxText) {
      this.lastTxText = txLabel;
      this.txText.textContent = txLabel;
      this.wheelCenterStatus.textContent = txLabel;
    }

    let nextBridgeState: string;
    let nextBridgeText: string;
    if (snap.status !== 'connected') {
      nextBridgeState = 'offline';
      nextBridgeText = snap.status === 'connecting' ? 'CONNECTING' : 'OFFLINE';
    } else {
      const info = snap.serverInfo;
      if (!info) {
        nextBridgeState = 'ready';
        nextBridgeText = 'LINKED';
      } else if (info.dryRun || !info.gamepadReady) {
        nextBridgeState = 'dryrun';
        nextBridgeText = 'DRY-RUN';
      } else {
        nextBridgeState = 'ready';
        nextBridgeText = 'ViGEmBus OK';
      }
    }

    if (nextBridgeState !== this.lastBridgeState) {
      this.lastBridgeState = nextBridgeState;
      this.bridgeDot.dataset.state = nextBridgeState;
    }
    if (nextBridgeText !== this.lastBridgeText) {
      this.lastBridgeText = nextBridgeText;
      this.bridgeText.textContent = nextBridgeText;
    }
  }

  updateSteeringMode(mode: SteeringMode, gyroAvailable: boolean): void {
    this.currentSteerMode = mode;
    this.gyroAvailable = gyroAvailable;
    const def = STEER_MODE_LABELS[mode];
    if (mode === 'gyro' && !gyroAvailable) {
      this.steerCycleBtn.innerHTML = `${icons.warning(13)}<span>NO GYRO</span>`;
      this.steerCycleBtn.classList.add('is-warn');
    } else {
      this.steerCycleBtn.innerHTML = `${def.icon}<span>${def.text}</span>`;
      this.steerCycleBtn.classList.remove('is-warn');
    }
    this.steerStrip.classList.toggle('is-slider-mode', mode === 'slider');
    const showSteerStrip =
      this.currentLayout === 'all_in_one'
        ? mode === 'slider'
        : !this.isWheelLayoutActive;
    this.steerStrip.classList.toggle('is-hidden', !showSteerStrip);
    this.recenterBtn.classList.toggle('is-hidden', mode === 'slider');
  }

  private syncAioShifter(state: { gear: GearSlot; rangeHigh: boolean; splitterHigh: boolean }): void {
    if (!this.aioRangeBtn || !this.aioSplitBtn) return;
    this.aioGearBtns.forEach((btn, slot) => {
      btn.classList.toggle('is-engaged', slot === state.gear);
    });
    this.aioRangeBtn.classList.toggle('is-high', state.rangeHigh);
    this.aioRangeBtn.setAttribute('aria-pressed', String(state.rangeHigh));
    this.aioRangeBtn.textContent = state.rangeHigh ? 'R:H' : 'R:L';
    this.aioSplitBtn.classList.toggle('is-high', state.splitterHigh);
    this.aioSplitBtn.setAttribute('aria-pressed', String(state.splitterHigh));
    this.aioSplitBtn.textContent = state.splitterHigh ? 'S:H' : 'S:L';
  }

  /**
   * High-frequency GPU-composited steering visual update.
   * Zero width/height/left mutations!
   */
  updateSteering(
    steer: number,
    rawAngleDeg: number,
    lockDeg: number,
    wheelActive: boolean,
    gyroAvailable?: boolean,
  ): void {
    if (gyroAvailable !== undefined && gyroAvailable !== this.gyroAvailable) {
      this.updateSteeringMode(this.currentSteerMode, gyroAvailable);
    }

    const clamped = Math.max(-1, Math.min(1, Number.isFinite(steer) ? steer : 0));

    if (this.isWheelVisible) {
      // Visually rotate the wheel in ALL steering modes so it always follows your phone!
      const visualDeg =
        this.currentSteerMode === 'wheel' || this.isWheelLayoutActive
          ? rawAngleDeg
          : clamped * (lockDeg * 0.5);
      this.wheelView.render(visualDeg, lockDeg, wheelActive);
      if (this.isWheelLayoutActive || this.currentSteerMode !== 'slider') {
        return;
      }
    }

    const rounded = Math.round(clamped * 1000) / 1000;

    if (rounded !== this.lastSteerRounded) {
      this.lastSteerRounded = rounded;
      const leftScale = rounded < 0 ? -rounded : 0;
      const rightScale = rounded > 0 ? rounded : 0;
      this.steerFillLeft.style.transform = `scaleX(${leftScale})`;
      this.steerFillRight.style.transform = `scaleX(${rightScale})`;

      if (this.cachedTrackWidth <= 0) {
        this.cachedTrackWidth = this.sliderEl.clientWidth || 240;
      }
      const thumbHalf = this.currentSteerMode === 'slider' ? 20 : 5;
      const travel = Math.max(0, this.cachedTrackWidth * 0.5 - thumbHalf);
      const offsetPx = rounded * travel;
      this.steerThumb.style.transform = `translate3d(${offsetPx}px, -50%, 0)`;
    }

    let text: string;
    if (this.currentSteerMode === 'gyro') {
      const deg = Math.round(Number.isFinite(rawAngleDeg) ? rawAngleDeg : 0);
      if (deg < 0) text = `L ${Math.abs(deg)}°`;
      else if (deg > 0) text = `R ${deg}°`;
      else text = '0°';
    } else {
      const pct = Math.round(Math.abs(clamped) * 100);
      if (clamped < -0.01) text = `L ${pct}%`;
      else if (clamped > 0.01) text = `R ${pct}%`;
      else text = '0%';
    }

    if (text !== this.lastSteerText) {
      this.lastSteerText = text;
      this.steerReadout.textContent = text;
    }
  }

  /**
   * High-frequency GPU-composited pedal fill update via scaleY.
   * Zero height writes!
   */
  updatePedals(brake: number, gas: number, clutch: number): void {
    const b = Math.max(0, Math.min(1, Number.isFinite(brake) ? brake : 0));
    const g = Math.max(0, Math.min(1, Number.isFinite(gas) ? gas : 0));
    const c = Math.max(0, Math.min(1, Number.isFinite(clutch) ? clutch : 0));

    const bPct = Math.round(b * 100);
    if (bPct !== this.lastBrakePct) {
      this.lastBrakePct = bPct;
      this.brakeFill.style.transform = `scaleY(${b})`;
      this.brakePct.textContent = `${bPct}%`;
      this.brakeEl.setAttribute('aria-valuenow', String(bPct));
    }
    const bActive = b > 0.01;
    if (bActive !== this.lastBrakeActive) {
      this.lastBrakeActive = bActive;
      this.brakeEl.classList.toggle('is-active', bActive);
    }

    const gPct = Math.round(g * 100);
    if (gPct !== this.lastGasPct) {
      this.lastGasPct = gPct;
      this.gasFill.style.transform = `scaleY(${g})`;
      this.gasPct.textContent = `${gPct}%`;
      this.gasEl.setAttribute('aria-valuenow', String(gPct));
    }
    const gActive = g > 0.01;
    if (gActive !== this.lastGasActive) {
      this.lastGasActive = gActive;
      this.gasEl.classList.toggle('is-active', gActive);
    }

    const cPct = Math.round(c * 100);
    if (cPct !== this.lastClutchPct) {
      this.lastClutchPct = cPct;
      this.clutchFill.style.transform = `scaleY(${c})`;
      this.clutchPct.textContent = `${cPct}%`;
      this.clutchEl.setAttribute('aria-valuenow', String(cPct));
    }
    const cActive = c > 0.01;
    if (cActive !== this.lastClutchActive) {
      this.lastClutchActive = cActive;
      this.clutchEl.classList.toggle('is-active', cActive);
    }
  }

  setGearDisplay(label: string): void {
    if (!this.gearBadgeText || label === this.lastGearText) return;
    this.lastGearText = label;
    this.gearBadgeText.textContent = label;
    if (this.aioSeqGearEl) {
      this.aioSeqGearEl.textContent = label;
    }
    this.gearBadgeBtn.classList.toggle('is-reverse', label.startsWith('R'));
    this.gearBadgeBtn.classList.toggle('is-neutral', label === 'N');
  }

  showToast(message: string, kind: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
    this.toastEl.textContent = message;
    this.toastEl.dataset.kind = kind;
    this.toastEl.classList.add('is-visible');

    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
      this.toastTimer = null;
    }, 1800);
  }

  setSpeedUnit(speedUnit: SpeedUnit): void {
    if (speedUnit === this.lastSpeedUnit) return;
    this.lastSpeedUnit = speedUnit;
    if (this.lastTelemetryPacket && this.telemetryActive) {
      this.updateTelemetry(this.lastTelemetryPacket, speedUnit);
    }
  }

  /**
   * Updates the flat borderless Mini Telemetry Cluster and auto-syncs
   * live ETS2 dashboard indicators with cached DOM writes.
   */
  updateTelemetry(t: TelemetryPacket | null, speedUnit: SpeedUnit): void {
    this.lastSpeedUnit = speedUnit;
    const active = t !== null && t.active === true;

    if (!active) {
      this.telemetryActive = false;
      this.lastTelemetryPacket = null;
      if (this.lastTelemStripActive) {
        this.lastTelemStripActive = false;
        this.telemStrip.classList.remove('is-active');
      }
      if (this.lastTelemPaused) {
        this.lastTelemPaused = false;
        this.telemStrip.classList.remove('is-paused');
      }
      return;
    }

    this.telemetryActive = true;
    this.lastTelemetryPacket = t;

    if (!this.lastTelemStripActive) {
      this.lastTelemStripActive = true;
      this.telemStrip.classList.add('is-active');
    }

    const paused = Boolean(t.paused);
    if (paused !== this.lastTelemPaused) {
      this.lastTelemPaused = paused;
      this.telemStrip.classList.toggle('is-paused', paused);
    }

    const isMph = speedUnit === 'mph';
    const factor = isMph ? KM_TO_MI : 1;

    // Speed
    const rawSpeedKmh = typeof t.speed_kmh === 'number' && Number.isFinite(t.speed_kmh) ? t.speed_kmh : 0;
    const speedText = String(Math.max(0, Math.round(Math.abs(rawSpeedKmh) * factor)));
    if (speedText !== this.lastTelemSpeed) {
      this.lastTelemSpeed = speedText;
      this.telemSpeedEl.textContent = speedText;
    }

    const unitText = isMph ? 'mph' : 'km/h';
    if (unitText !== this.lastTelemUnit) {
      this.lastTelemUnit = unitText;
      this.telemUnitEl.textContent = unitText;
    }

    // Speed Limit pill
    const limitKmh =
      typeof t.speed_limit_kmh === 'number' && Number.isFinite(t.speed_limit_kmh)
        ? t.speed_limit_kmh
        : 0;
    const showLimit = limitKmh > 0;
    if (showLimit !== this.lastTelemLimitShow) {
      this.lastTelemLimitShow = showLimit;
      this.telemLimitEl.classList.toggle('is-hidden', !showLimit);
    }
    if (showLimit) {
      const limitText = String(Math.round(limitKmh * factor));
      if (limitText !== this.lastTelemLimitText) {
        this.lastTelemLimitText = limitText;
        this.telemLimitEl.textContent = limitText;
      }
      const isOver = Math.abs(rawSpeedKmh) > limitKmh + 1;
      if (isOver !== this.lastTelemLimitOver) {
        this.lastTelemLimitOver = isOver;
        this.telemLimitEl.classList.toggle('is-over', isOver);
      }
    } else if (this.lastTelemLimitOver) {
      this.lastTelemLimitOver = false;
      this.telemLimitEl.classList.remove('is-over');
    }

    // Gear pill + top bar gear badge
    let gearText: string;
    if (typeof t.gear_label === 'string' && t.gear_label.trim()) {
      gearText = t.gear_label.trim();
    } else if (typeof t.gear === 'number' && Number.isFinite(t.gear)) {
      const g = Math.trunc(t.gear);
      gearText = g === 0 ? 'N' : g < 0 ? `R${Math.abs(g)}` : String(g);
    } else {
      gearText = this.lastGearText;
    }
    if (gearText !== this.lastTelemGearText) {
      this.lastTelemGearText = gearText;
      this.telemGearEl.textContent = gearText;
    }
    const gearRev = gearText.startsWith('R');
    if (gearRev !== this.lastTelemGearRev) {
      this.lastTelemGearRev = gearRev;
      this.telemGearEl.classList.toggle('is-reverse', gearRev);
    }
    const gearNeu = gearText === 'N';
    if (gearNeu !== this.lastTelemGearNeu) {
      this.lastTelemGearNeu = gearNeu;
      this.telemGearEl.classList.toggle('is-neutral', gearNeu);
    }
    this.setGearDisplay(gearText);

    // Cruise Control badge
    const ccOn = Boolean(t.cruise_on);
    if (ccOn !== this.lastTelemCcShow) {
      this.lastTelemCcShow = ccOn;
      this.telemCcEl.classList.toggle('is-hidden', !ccOn);
    }
    if (ccOn) {
      const ccKmh =
        typeof t.cruise_kmh === 'number' && Number.isFinite(t.cruise_kmh) ? t.cruise_kmh : 0;
      const ccText = ccKmh > 0 ? `CC ${Math.round(ccKmh * factor)}` : 'CC';
      if (ccText !== this.lastTelemCcText) {
        this.lastTelemCcText = ccText;
        this.telemCcEl.textContent = ccText;
      }
    }

    // Warning dots (visible only when active)
    const warnAir = Boolean(t.air_warning);
    if (warnAir !== this.lastTelemWarnAir) {
      this.lastTelemWarnAir = warnAir;
      this.telemWarnAirEl.classList.toggle('is-hidden', !warnAir);
    }
    const warnBatt = Boolean(t.battery_warning);
    if (warnBatt !== this.lastTelemWarnBatt) {
      this.lastTelemWarnBatt = warnBatt;
      this.telemWarnBattEl.classList.toggle('is-hidden', !warnBatt);
    }
    const warnTemp = Boolean(t.water_temp_warning);
    if (warnTemp !== this.lastTelemWarnTemp) {
      this.lastTelemWarnTemp = warnTemp;
      this.telemWarnTempEl.classList.toggle('is-hidden', !warnTemp);
    }

    // RPM bar (GPU scaleX)
    const rpm = typeof t.rpm === 'number' && Number.isFinite(t.rpm) ? Math.max(0, t.rpm) : 0;
    const rpmMax =
      typeof t.rpm_max === 'number' && Number.isFinite(t.rpm_max) && t.rpm_max > 0
        ? t.rpm_max
        : 2200;
    const rpmRatio = Math.max(0, Math.min(1, rpm / rpmMax));
    const rpmScale = Math.round(rpmRatio * 200) / 200;
    if (rpmScale !== this.lastTelemRpmScale) {
      this.lastTelemRpmScale = rpmScale;
      this.telemRpmFill.style.transform = `scaleX(${rpmScale})`;
    }
    const rpmLevel = rpmRatio > 0.86 ? 'redline' : rpmRatio > 0.72 ? 'warm' : 'normal';
    if (rpmLevel !== this.lastTelemRpmLevel) {
      this.lastTelemRpmLevel = rpmLevel;
      this.telemRpmFill.classList.toggle('is-warm', rpmLevel === 'warm');
      this.telemRpmFill.classList.toggle('is-redline', rpmLevel === 'redline');
    }
    const rpmText = String(Math.round(rpm));
    if (rpmText !== this.lastTelemRpmText) {
      this.lastTelemRpmText = rpmText;
      this.telemRpmValEl.textContent = rpmText;
    }

    // Fuel bar (GPU scaleX)
    let fuelPct = 0;
    if (typeof t.fuel_pct === 'number' && Number.isFinite(t.fuel_pct)) {
      fuelPct = Math.max(0, Math.min(100, t.fuel_pct));
    } else if (
      typeof t.fuel_l === 'number' &&
      Number.isFinite(t.fuel_l) &&
      typeof t.fuel_cap_l === 'number' &&
      Number.isFinite(t.fuel_cap_l) &&
      t.fuel_cap_l > 0
    ) {
      fuelPct = Math.max(0, Math.min(100, (t.fuel_l / t.fuel_cap_l) * 100));
    }
    const fuelScale = Math.round((fuelPct / 100) * 200) / 200;
    if (fuelScale !== this.lastTelemFuelScale) {
      this.lastTelemFuelScale = fuelScale;
      this.telemFuelFill.style.transform = `scaleX(${fuelScale})`;
    }
    const fuelWarn = Boolean(t.fuel_warning);
    const fuelLevel = fuelWarn ? 'danger' : fuelPct < 25 ? 'warn' : 'ok';
    if (fuelLevel !== this.lastTelemFuelLevel) {
      this.lastTelemFuelLevel = fuelLevel;
      this.telemFuelFill.classList.toggle('is-warn', fuelLevel === 'warn');
      this.telemFuelFill.classList.toggle('is-danger', fuelLevel === 'danger');
    }
    const rangeKm =
      typeof t.fuel_range_km === 'number' && Number.isFinite(t.fuel_range_km)
        ? t.fuel_range_km
        : 0;
    const rangeText =
      rangeKm > 0
        ? ` · ${Math.round(rangeKm * factor)}${isMph ? 'mi' : 'km'}`
        : '';
    const fuelText = `${Math.round(fuelPct)}%${rangeText}`;
    if (fuelText !== this.lastTelemFuelText) {
      this.lastTelemFuelText = fuelText;
      this.telemFuelValEl.textContent = fuelText;
    }

    // Auto-sync live truck indicators (prefer steady stalk flags over flashing bulb flags
    // so CSS blink animations run smoothly with zero forced reflows).
    const nextLeftBlink =
      t.blinker_left_active !== undefined
        ? t.blinker_left_active
        : Boolean(t.blinker_left);
    const nextRightBlink =
      t.blinker_right_active !== undefined
        ? t.blinker_right_active
        : Boolean(t.blinker_right);
    const nextHazards =
      t.hazards !== undefined
        ? t.hazards
        : nextLeftBlink && nextRightBlink;

    if (
      nextLeftBlink !== this.leftBlinkOn ||
      nextRightBlink !== this.rightBlinkOn ||
      nextHazards !== this.hazardsOn
    ) {
      this.leftBlinkOn = nextLeftBlink;
      this.rightBlinkOn = nextRightBlink;
      this.hazardsOn = nextHazards;
      this.syncBlinkersVisual(false);
    }

    const nextBeacon = Boolean(t.beacon);
    if (nextBeacon !== this.beaconOn) {
      this.beaconOn = nextBeacon;
      this.toggleActionClass('beacon', 'is-blinking', nextBeacon);
    }

    const nextLightsStage = t.lights_beam_low ? 2 : t.lights_parking ? 1 : 0;
    if (nextLightsStage !== this.lightsStage) {
      this.lightsStage = nextLightsStage;
      this.setActionStage('lights', nextLightsStage, 2);
    }

    const nextWipersStage = t.wipers ? 3 : 0;
    if (nextWipersStage !== this.wipersStage) {
      this.wipersStage = nextWipersStage;
      this.setActionStage('wipers', nextWipersStage, 3);
    }

    this.syncToggleState('engine', Boolean(t.engine_on));
    this.syncToggleState('handbrake', Boolean(t.park_brake));
    this.syncToggleState('high_beam', Boolean(t.lights_beam_high));
    this.syncToggleState('cruise', ccOn);
    this.syncToggleState('engine_brake', Boolean(t.engine_brake));
    this.syncToggleState('diff_lock', Boolean(t.diff_lock));
    this.syncToggleState('axle_lift', Boolean(t.axle_lift));
    this.syncToggleState('trailer_attach', Boolean(t.trailer_attached));
  }

  private syncToggleState(action: ActionId, next: boolean): void {
    const prev = this.toggleStates.get(action);
    if (prev === next) return;
    this.toggleStates.set(action, next);
    this.toggleActionClass(action, 'is-on', next);
  }

  /**
   * Updates dynamic visual states (blinking indicators, hazards, beacon, latched switches).
   * Ignored for telemetry-synced actions while live ETS2 telemetry is streaming.
   */
  recordActionVisual(action: ActionId): void {
    if (this.telemetryActive && TELEMETRY_SYNCED_ACTIONS.has(action)) {
      return;
    }
    switch (action) {
      case 'left_blinker':
        this.leftBlinkOn = !this.leftBlinkOn;
        if (this.leftBlinkOn) this.rightBlinkOn = false;
        this.syncBlinkersVisual();
        return;
      case 'right_blinker':
        this.rightBlinkOn = !this.rightBlinkOn;
        if (this.rightBlinkOn) this.leftBlinkOn = false;
        this.syncBlinkersVisual();
        return;
      case 'hazards':
        this.hazardsOn = !this.hazardsOn;
        this.syncBlinkersVisual(this.hazardsOn);
        return;
      case 'beacon':
        this.beaconOn = !this.beaconOn;
        this.toggleActionClass('beacon', 'is-blinking', this.beaconOn);
        return;
      case 'lights':
        this.lightsStage = (this.lightsStage + 1) % 3;
        this.setActionStage('lights', this.lightsStage, 2);
        return;
      case 'wipers':
        this.wipersStage = (this.wipersStage + 1) % 4;
        this.setActionStage('wipers', this.wipersStage, 3);
        return;
      case 'engine':
      case 'handbrake':
      case 'high_beam':
      case 'cruise':
      case 'engine_brake':
      case 'diff_lock':
      case 'axle_lift':
      case 'trailer_attach': {
        const next = !(this.toggleStates.get(action) ?? false);
        this.toggleStates.set(action, next);
        this.toggleActionClass(action, 'is-on', next);
        return;
      }
      default:
        return;
    }
  }

  resetBlinkerVisuals(): void {
    this.leftBlinkOn = false;
    this.rightBlinkOn = false;
    this.hazardsOn = false;
    this.beaconOn = false;
    this.syncBlinkersVisual();
    this.toggleActionClass('beacon', 'is-blinking', false);
  }

  private syncBlinkersVisual(forceRestart = false): void {
    const leftActive = this.hazardsOn || this.leftBlinkOn;
    const rightActive = this.hazardsOn || this.rightBlinkOn;
    if (forceRestart) {
      // Restart animations only on manual local hazards toggle so both blinkers flash in sync.
      this.toggleActionClass('left_blinker', 'is-blinking', false);
      this.toggleActionClass('right_blinker', 'is-blinking', false);
      this.toggleActionClass('hazards', 'is-blinking', false);
      if (leftActive || rightActive || this.hazardsOn) {
        void this.root.offsetWidth;
      }
    }
    this.toggleActionClass('left_blinker', 'is-blinking', leftActive);
    this.toggleActionClass('right_blinker', 'is-blinking', rightActive);
    this.toggleActionClass('hazards', 'is-blinking', this.hazardsOn);
  }

  private toggleActionClass(action: ActionId, cls: string, active: boolean): void {
    const nodes = this.actionButtons.get(action);
    if (!nodes) return;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle(cls, active);
    }
  }

  private setActionStage(action: ActionId, stage: number, maxStage: number): void {
    const nodes = this.actionButtons.get(action);
    if (!nodes) return;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      for (let s = 1; s <= maxStage; s++) {
        el.classList.toggle(`is-stage-${s}`, s === stage);
      }
    }
  }

  clearPendingTimers(): void {
    if (this.autoShiftTimer !== null) {
      clearTimeout(this.autoShiftTimer);
      this.autoShiftTimer = null;
      this.onShifterAction('shift_up', false);
    }
  }

  destroy(): void {
    this.trackObserver?.disconnect();
    this.trackObserver = null;
    this.clearPendingTimers();
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
    this.wheelView.destroy();
  }
}
