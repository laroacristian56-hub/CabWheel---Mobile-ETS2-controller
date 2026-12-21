import {
  LayoutMode,
  ShifterMode,
  SpeedUnit,
  SteerFeelPreset,
  SteeringMode,
  TransmissionType,
  WheelDragMode,
} from '../core/protocol';
import { ControllerSettings, DEFAULT_SETTINGS } from '../core/storage';
import { icons } from './icons';

export interface SettingsModalCallbacks {
  onChange: (next: ControllerSettings) => void;
  onRecenter: () => void;
  onClose?: () => void;
}

type SettingsTab = 'driving' | 'feel' | 'system';

const LOCK_PRESETS = [180, 360, 540, 720, 900] as const;

const STEER_FEEL_PRESETS: Record<
  SteerFeelPreset,
  {
    label: string;
    wheelLockDeg: number;
    steerLinearity: number;
    wheelSmoothing: number;
    wheelSwipeFactor: number;
    wheelMaxDegPerSec: number;
    smoothing: number;
  }
> = {
  highway: {
    label: 'Highway',
    wheelLockDeg: 900,
    steerLinearity: 0.65,
    wheelSmoothing: 0.5,
    wheelSwipeFactor: 1.65,
    wheelMaxDegPerSec: 320,
    smoothing: 0.5,
  },
  balanced: {
    label: 'Balanced',
    wheelLockDeg: 720,
    steerLinearity: 0.45,
    wheelSmoothing: 0.4,
    wheelSwipeFactor: 1.45,
    wheelMaxDegPerSec: 450,
    smoothing: 0.35,
  },
  responsive: {
    label: 'Responsive',
    wheelLockDeg: 540,
    steerLinearity: 0.2,
    wheelSmoothing: 0.2,
    wheelSwipeFactor: 1.15,
    wheelMaxDegPerSec: 700,
    smoothing: 0.2,
  },
};

function detectFeelPreset(s: ControllerSettings): SteerFeelPreset | null {
  for (const key of ['highway', 'balanced', 'responsive'] as const) {
    const p = STEER_FEEL_PRESETS[key];
    if (
      Math.round(s.wheelLockDeg) === p.wheelLockDeg &&
      Math.abs(s.steerLinearity - p.steerLinearity) < 0.01 &&
      Math.abs(s.wheelSmoothing - p.wheelSmoothing) < 0.01 &&
      Math.abs(s.wheelSwipeFactor - p.wheelSwipeFactor) < 0.01 &&
      Math.round(s.wheelMaxDegPerSec) === p.wheelMaxDegPerSec &&
      Math.abs(s.smoothing - p.smoothing) < 0.01
    ) {
      return key;
    }
  }
  return null;
}

export class SettingsModal {
  private readonly backdrop: HTMLDivElement;
  private readonly callbacks: SettingsModalCallbacks;

  private tabBtns: HTMLButtonElement[] = [];
  private tabPanels: Record<SettingsTab, HTMLDivElement>;

  private feelPresetBtns: HTMLButtonElement[] = [];
  private feelPresetValue!: HTMLSpanElement;
  private layoutBtns: HTMLButtonElement[] = [];
  private transBtns: HTMLButtonElement[] = [];
  private steerBtns: HTMLButtonElement[] = [];
  private wheelDragModeBtns: HTMLButtonElement[] = [];
  private lockBtns: HTMLButtonElement[] = [];
  private shifterBtns: HTMLButtonElement[] = [];
  private speedUnitBtns: HTMLButtonElement[] = [];

  private maxTiltInput!: HTMLInputElement;
  private maxTiltValue!: HTMLSpanElement;
  private autoCenterInput!: HTMLInputElement;
  private autoCenterSpeedInput!: HTMLInputElement;
  private autoCenterSpeedValue!: HTMLSpanElement;

  private deadzoneInput!: HTMLInputElement;
  private deadzoneValue!: HTMLSpanElement;
  private sensitivityInput!: HTMLInputElement;
  private sensitivityValue!: HTMLSpanElement;
  private steerLinearityInput!: HTMLInputElement;
  private steerLinearityValue!: HTMLSpanElement;
  private wheelSmoothingInput!: HTMLInputElement;
  private wheelSmoothingValue!: HTMLSpanElement;
  private wheelSwipeFactorInput!: HTMLInputElement;
  private wheelSwipeFactorValue!: HTMLSpanElement;
  private wheelMaxDegPerSecInput!: HTMLInputElement;
  private wheelMaxDegPerSecValue!: HTMLSpanElement;
  private speedSensitiveInput!: HTMLInputElement;
  private autoRightMirrorInput!: HTMLInputElement;
  private autoRightMirrorTapBtns: HTMLButtonElement[] = [];
  private smoothingInput!: HTMLInputElement;
  private smoothingValue!: HTMLSpanElement;
  private pedalDeadzoneInput!: HTMLInputElement;
  private pedalDeadzoneValue!: HTMLSpanElement;
  private pedalCurveInput!: HTMLInputElement;
  private pedalCurveValue!: HTMLSpanElement;

  private invertGyroInput!: HTMLInputElement;
  private invertWheelInput!: HTMLInputElement;
  private swapPedalsInput!: HTMLInputElement;
  private showClutchInput!: HTMLInputElement;

  private lowEndModeInput!: HTMLInputElement;
  private hapticsInput!: HTMLInputElement;
  private centerDetentInput!: HTMLInputElement;

  private draft: ControllerSettings = { ...DEFAULT_SETTINGS };
  private isOpen = false;

  constructor(mountEl: HTMLElement, callbacks: SettingsModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Settings');

    const lockChipsHtml = LOCK_PRESETS.map(
      (deg) =>
        `<button type="button" class="chip-btn" data-lock-deg="${deg}">${deg}°</button>`,
    ).join('');

    this.backdrop.innerHTML = `
      <div class="modal-card modal-settings">
        <div class="modal-header">
          <h2 class="modal-title">${icons.settings(16)}<span>Settings</span></h2>
          <div class="modal-tabs" role="tablist" aria-label="Settings tabs">
            <button type="button" class="modal-tab is-active" role="tab" data-stab="driving">Driving</button>
            <button type="button" class="modal-tab" role="tab" data-stab="feel">Feel &amp; Sim</button>
            <button type="button" class="modal-tab" role="tab" data-stab="system">System</button>
          </div>
          <button type="button" class="modal-close" data-action="close" aria-label="Close">
            ${icons.close(16)}
          </button>
        </div>

        <div class="modal-body">
          <!-- TAB 1: DRIVING -->
          <div class="settings-tab-panel is-active" data-spanel="driving">
            <div class="settings-grid">
              <div class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Steering Feel</span>
                  <span class="setting-value" data-value="steerFeelPreset">Custom</span>
                </div>
                <div class="chip-row" style="grid-template-columns: repeat(3, 1fr);" role="group" aria-label="Steering Feel Presets">
                  <button type="button" class="chip-btn" data-feel-preset="highway">Highway</button>
                  <button type="button" class="chip-btn" data-feel-preset="balanced">Balanced</button>
                  <button type="button" class="chip-btn" data-feel-preset="responsive">Responsive</button>
                </div>
              </div>

              <div class="setting-row">
                <span class="setting-label">Layout Mode</span>
                <div class="segmented segmented-4" role="group" aria-label="Layout Mode">
                  <button type="button" class="segmented-btn" data-layout-mode="all_in_one">All-in-1</button>
                  <button type="button" class="segmented-btn" data-layout-mode="classic">Classic</button>
                  <button type="button" class="segmented-btn" data-layout-mode="manual">Manual</button>
                  <button type="button" class="segmented-btn" data-layout-mode="wheel">Wheel</button>
                </div>
              </div>

              <div class="setting-row">
                <span class="setting-label">Transmission Control</span>
                <div class="segmented segmented-3" role="group" aria-label="Transmission Control">
                  <button type="button" class="segmented-btn" data-trans-type="auto">Auto</button>
                  <button type="button" class="segmented-btn" data-trans-type="sequential">Sequential</button>
                  <button type="button" class="segmented-btn" data-trans-type="h_shifter">H-Shifter</button>
                </div>
              </div>

              <div class="setting-row">
                <span class="setting-label">Steering Mode</span>
                <div class="segmented segmented-3" role="group" aria-label="Steering Mode">
                  <button type="button" class="segmented-btn" data-steer-mode="gyro">Gyro</button>
                  <button type="button" class="segmented-btn" data-steer-mode="wheel">Wheel</button>
                  <button type="button" class="segmented-btn" data-steer-mode="slider">Slider</button>
                </div>
              </div>

              <div class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Wheel Lock-to-Lock</span>
                  <span class="setting-value" data-value="wheelLockDeg">900°</span>
                </div>
                <div class="chip-row" role="group" aria-label="Wheel Lock Presets">
                  ${lockChipsHtml}
                </div>
              </div>

              <div class="setting-row">
                <span class="setting-label">Wheel Drag Mode</span>
                <div class="segmented segmented-3" role="group" aria-label="Wheel Drag Mode">
                  <button type="button" class="segmented-btn" data-wheel-drag-mode="smart">Smart</button>
                  <button type="button" class="segmented-btn" data-wheel-drag-mode="horizontal">Swipe L/R</button>
                  <button type="button" class="segmented-btn" data-wheel-drag-mode="rotary">Rotary</button>
                </div>
              </div>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Gyro Max Tilt</span>
                  <span class="setting-value" data-value="maxTiltDeg">45°</span>
                </div>
                <input type="range" class="range-input" data-field="maxTiltDeg" min="20" max="90" step="1" />
              </label>

              <label class="toggle-row">
                <div>
                  <div class="setting-label">Wheel Auto-Center</div>
                  <div class="setting-sub">Return wheel toward 0° on release</div>
                </div>
                <input type="checkbox" data-toggle="autoCenter" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <div>
                  <div class="setting-label">Auto Right Mirror (F2)</div>
                  <div class="setting-sub">Show right mirror when right blinker is active</div>
                </div>
                <input type="checkbox" data-toggle="autoRightMirror" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <div class="setting-row">
                <span class="setting-label">Right Mirror F2 Mode</span>
                <div class="segmented" role="group" aria-label="Right Mirror F2 Mode">
                  <button type="button" class="segmented-btn" data-mirror-taps="3">Right 3×/1×</button>
                  <button type="button" class="segmented-btn" data-mirror-taps="1">Toggle 1×</button>
                </div>
              </div>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Return Speed</span>
                  <span class="setting-value" data-value="autoCenterSpeed">0.18</span>
                </div>
                <input type="range" class="range-input" data-field="autoCenterSpeed" min="0.02" max="0.60" step="0.02" />
              </label>
            </div>
          </div>

          <!-- TAB 2: FEEL & SIM -->
          <div class="settings-tab-panel" data-spanel="feel">
            <div class="settings-grid">
              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Center Deadzone</span>
                  <span class="setting-value" data-value="deadzone">2%</span>
                </div>
                <input type="range" class="range-input" data-field="deadzone" min="0" max="12" step="0.5" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Steering Curve</span>
                  <span class="setting-value" data-value="sensitivity">1.00</span>
                </div>
                <input type="range" class="range-input" data-field="sensitivity" min="0.50" max="2.20" step="0.05" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Center Curve (Linearity)</span>
                  <span class="setting-value" data-value="steerLinearity">45%</span>
                </div>
                <input type="range" class="range-input" data-field="steerLinearity" min="0" max="100" step="5" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Wheel Smoothing</span>
                  <span class="setting-value" data-value="wheelSmoothing">42%</span>
                </div>
                <input type="range" class="range-input" data-field="wheelSmoothing" min="0" max="85" step="5" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Swipe Range</span>
                  <span class="setting-value" data-value="wheelSwipeFactor">1.45×</span>
                </div>
                <input type="range" class="range-input" data-field="wheelSwipeFactor" min="0.80" max="2.40" step="0.05" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Max Turn Speed</span>
                  <span class="setting-value" data-value="wheelMaxDegPerSec">420°/s</span>
                </div>
                <input type="range" class="range-input" data-field="wheelMaxDegPerSec" min="180" max="900" step="10" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Smoothing</span>
                  <span class="setting-value" data-value="smoothing">25%</span>
                </div>
                <input type="range" class="range-input" data-field="smoothing" min="0" max="85" step="5" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Pedal Deadzone</span>
                  <span class="setting-value" data-value="pedalDeadzone">2%</span>
                </div>
                <input type="range" class="range-input" data-field="pedalDeadzone" min="0" max="12" step="0.5" />
              </label>

              <label class="setting-row">
                <div class="setting-head">
                  <span class="setting-label">Pedal Curve</span>
                  <span class="setting-value" data-value="pedalCurve">1.00</span>
                </div>
                <input type="range" class="range-input" data-field="pedalCurve" min="0.50" max="2.20" step="0.05" />
              </label>

              <div class="setting-row">
                <span class="setting-label">H-Shifter Mode</span>
                <div class="segmented" role="group" aria-label="H-Shifter Mode">
                  <button type="button" class="segmented-btn" data-shifter-mode="hold">Hold</button>
                  <button type="button" class="segmented-btn" data-shifter-mode="tap">Tap</button>
                </div>
              </div>
            </div>

            <div class="toggle-list">
              <label class="toggle-row">
                <div>
                  <div class="setting-label">Speed-Sensitive Steering</div>
                  <div class="setting-sub">Steadier highway feel using live ETS2 speed</div>
                </div>
                <input type="checkbox" data-toggle="speedSensitiveSteering" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <span class="setting-label">Invert Gyro</span>
                <input type="checkbox" data-toggle="invertGyro" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <span class="setting-label">Invert Wheel</span>
                <input type="checkbox" data-toggle="invertWheel" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <span class="setting-label">Swap Gas / Brake</span>
                <input type="checkbox" data-toggle="swapPedals" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <span class="setting-label">Show Clutch Pedal</span>
                <input type="checkbox" data-toggle="showClutch" />
                <span class="switch" aria-hidden="true"></span>
              </label>
            </div>
          </div>

          <!-- TAB 3: SYSTEM -->
          <div class="settings-tab-panel" data-spanel="system">
            <div class="setting-row" style="margin-bottom: 10px;">
              <span class="setting-label">Speed Unit</span>
              <div class="segmented" role="group" aria-label="Speed Unit">
                <button type="button" class="segmented-btn" data-speed-unit="kmh">km/h</button>
                <button type="button" class="segmented-btn" data-speed-unit="mph">mph</button>
              </div>
            </div>

            <div class="toggle-list toggle-list-single">
              <label class="toggle-row">
                <div>
                  <div class="setting-label">Low-End Fast Mode</div>
                  <div class="setting-sub">Disable animations, transitions &amp; extra labels for max FPS</div>
                </div>
                <input type="checkbox" data-toggle="lowEndMode" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <div>
                  <div class="setting-label">Haptics Feedback</div>
                  <div class="setting-sub">Tactile vibration on presses and recenter</div>
                </div>
                <input type="checkbox" data-toggle="hapticsEnabled" />
                <span class="switch" aria-hidden="true"></span>
              </label>

              <label class="toggle-row">
                <div>
                  <div class="setting-label">Center Detent</div>
                  <div class="setting-sub">Tick feedback when steering crosses straight ahead</div>
                </div>
                <input type="checkbox" data-toggle="centerDetent" />
                <span class="switch" aria-hidden="true"></span>
              </label>
            </div>
          </div>
        </div>

        <div class="modal-footer modal-footer-split">
          <div class="footer-btn-group">
            <button type="button" class="btn btn-amber btn-sm" data-action="recenter">
              ${icons.recenter(14)}<span>Recenter Now</span>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="reset">
              Reset Defaults
            </button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-action="close">
            ${icons.check(14)}<span>Done</span>
          </button>
        </div>
      </div>
    `;

    mountEl.appendChild(this.backdrop);

    this.tabPanels = {
      driving: this.backdrop.querySelector('[data-spanel="driving"]')!,
      feel: this.backdrop.querySelector('[data-spanel="feel"]')!,
      system: this.backdrop.querySelector('[data-spanel="system"]')!,
    };

    this.cacheRefs();
    this.bindEvents();
    this.applyToControls(this.draft);
  }

  open(settings: ControllerSettings): void {
    this.draft = { ...settings };
    this.applyToControls(this.draft);
    this.isOpen = true;
    this.backdrop.classList.add('is-open');
  }

  sync(settings: ControllerSettings): void {
    this.draft = { ...settings };
    this.applyToControls(this.draft);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdrop.classList.remove('is-open');
    this.callbacks.onClose?.();
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  private cacheRefs(): void {
    this.tabBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-stab]'));
    this.feelPresetBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-feel-preset]'));
    this.feelPresetValue = this.backdrop.querySelector('[data-value="steerFeelPreset"]')!;
    this.layoutBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-layout-mode]'));
    this.transBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-trans-type]'));
    this.steerBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-steer-mode]'));
    this.wheelDragModeBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-wheel-drag-mode]'));
    this.lockBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-lock-deg]'));
    this.shifterBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-shifter-mode]'));
    this.speedUnitBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-speed-unit]'));

    this.maxTiltInput = this.backdrop.querySelector('[data-field="maxTiltDeg"]')!;
    this.maxTiltValue = this.backdrop.querySelector('[data-value="maxTiltDeg"]')!;
    this.autoCenterInput = this.backdrop.querySelector('[data-toggle="autoCenter"]')!;
    this.autoCenterSpeedInput = this.backdrop.querySelector('[data-field="autoCenterSpeed"]')!;
    this.autoCenterSpeedValue = this.backdrop.querySelector('[data-value="autoCenterSpeed"]')!;

    this.deadzoneInput = this.backdrop.querySelector('[data-field="deadzone"]')!;
    this.deadzoneValue = this.backdrop.querySelector('[data-value="deadzone"]')!;
    this.sensitivityInput = this.backdrop.querySelector('[data-field="sensitivity"]')!;
    this.sensitivityValue = this.backdrop.querySelector('[data-value="sensitivity"]')!;
    this.steerLinearityInput = this.backdrop.querySelector('[data-field="steerLinearity"]')!;
    this.steerLinearityValue = this.backdrop.querySelector('[data-value="steerLinearity"]')!;
    this.wheelSmoothingInput = this.backdrop.querySelector('[data-field="wheelSmoothing"]')!;
    this.wheelSmoothingValue = this.backdrop.querySelector('[data-value="wheelSmoothing"]')!;
    this.wheelSwipeFactorInput = this.backdrop.querySelector('[data-field="wheelSwipeFactor"]')!;
    this.wheelSwipeFactorValue = this.backdrop.querySelector('[data-value="wheelSwipeFactor"]')!;
    this.wheelMaxDegPerSecInput = this.backdrop.querySelector('[data-field="wheelMaxDegPerSec"]')!;
    this.wheelMaxDegPerSecValue = this.backdrop.querySelector('[data-value="wheelMaxDegPerSec"]')!;
    this.speedSensitiveInput = this.backdrop.querySelector('[data-toggle="speedSensitiveSteering"]')!;
    this.autoRightMirrorInput = this.backdrop.querySelector('[data-toggle="autoRightMirror"]')!;
    this.autoRightMirrorTapBtns = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('[data-mirror-taps]'));
    this.smoothingInput = this.backdrop.querySelector('[data-field="smoothing"]')!;
    this.smoothingValue = this.backdrop.querySelector('[data-value="smoothing"]')!;
    this.pedalDeadzoneInput = this.backdrop.querySelector('[data-field="pedalDeadzone"]')!;
    this.pedalDeadzoneValue = this.backdrop.querySelector('[data-value="pedalDeadzone"]')!;
    this.pedalCurveInput = this.backdrop.querySelector('[data-field="pedalCurve"]')!;
    this.pedalCurveValue = this.backdrop.querySelector('[data-value="pedalCurve"]')!;

    this.invertGyroInput = this.backdrop.querySelector('[data-toggle="invertGyro"]')!;
    this.invertWheelInput = this.backdrop.querySelector('[data-toggle="invertWheel"]')!;
    this.swapPedalsInput = this.backdrop.querySelector('[data-toggle="swapPedals"]')!;
    this.showClutchInput = this.backdrop.querySelector('[data-toggle="showClutch"]')!;

    this.lowEndModeInput = this.backdrop.querySelector('[data-toggle="lowEndMode"]')!;
    this.hapticsInput = this.backdrop.querySelector('[data-toggle="hapticsEnabled"]')!;
    this.centerDetentInput = this.backdrop.querySelector('[data-toggle="centerDetent"]')!;
  }

  private bindEvents(): void {
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => this.close());
    });

    this.backdrop.querySelector('[data-action="recenter"]')?.addEventListener('click', () => {
      this.callbacks.onRecenter();
    });

    this.backdrop.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      this.draft = { ...DEFAULT_SETTINGS, zeroOffset: this.draft.zeroOffset };
      this.applyToControls(this.draft);
      this.emit();
    });

    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.stab as SettingsTab;
        this.tabBtns.forEach((b) => {
          const active = b.dataset.stab === tab;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        (Object.keys(this.tabPanels) as SettingsTab[]).forEach((k) => {
          this.tabPanels[k].classList.toggle('is-active', k === tab);
        });
      });
    });

    this.feelPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.feelPreset as SteerFeelPreset;
        const preset = STEER_FEEL_PRESETS[key];
        if (!preset) return;
        this.draft = {
          ...this.draft,
          wheelLockDeg: preset.wheelLockDeg,
          steerLinearity: preset.steerLinearity,
          wheelSmoothing: preset.wheelSmoothing,
          wheelSwipeFactor: preset.wheelSwipeFactor,
          wheelMaxDegPerSec: preset.wheelMaxDegPerSec,
          smoothing: preset.smoothing,
        };
        this.applyToControls(this.draft);
        this.emit();
      });
    });

    this.layoutBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.layoutMode as LayoutMode;
        this.draft = { ...this.draft, layoutMode: mode };
        this.updateSegmentButtons(this.layoutBtns, 'layoutMode', mode);
        this.emit();
      });
    });

    this.transBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.transType as TransmissionType;
        this.draft = { ...this.draft, transmissionType: type };
        this.updateSegmentButtons(this.transBtns, 'transType', type);
        this.emit();
      });
    });

    this.steerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.steerMode as SteeringMode;
        this.draft = { ...this.draft, steeringMode: mode };
        this.updateSegmentButtons(this.steerBtns, 'steerMode', mode);
        this.emit();
      });
    });

    this.wheelDragModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.wheelDragMode as WheelDragMode;
        this.draft = { ...this.draft, wheelDragMode: mode };
        this.updateSegmentButtons(this.wheelDragModeBtns, 'wheelDragMode', mode);
        this.emit();
      });
    });

    this.lockBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const deg = Number.parseInt(btn.dataset.lockDeg ?? '900', 10);
        this.draft = { ...this.draft, wheelLockDeg: deg };
        this.updateLockButtons(deg);
        this.updateFeelPresetButtons(this.draft);
        this.emit();
      });
    });

    this.shifterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.shifterMode as ShifterMode;
        this.draft = { ...this.draft, shifterMode: mode };
        this.updateSegmentButtons(this.shifterBtns, 'shifterMode', mode);
        this.emit();
      });
    });

    this.speedUnitBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const unit = btn.dataset.speedUnit as SpeedUnit;
        this.draft = { ...this.draft, speedUnit: unit };
        this.updateSegmentButtons(this.speedUnitBtns, 'speedUnit', unit);
        this.emit();
      });
    });

    this.maxTiltInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.maxTiltInput.value);
      this.draft = { ...this.draft, maxTiltDeg: val };
      this.maxTiltValue.textContent = `${Math.round(val)}°`;
      this.emit();
    });

    this.autoCenterSpeedInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.autoCenterSpeedInput.value);
      this.draft = { ...this.draft, autoCenterSpeed: val };
      this.autoCenterSpeedValue.textContent = val.toFixed(2);
      this.emit();
    });

    this.deadzoneInput.addEventListener('input', () => {
      const pct = Number.parseFloat(this.deadzoneInput.value);
      this.draft = { ...this.draft, deadzone: pct / 100 };
      this.deadzoneValue.textContent = `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`;
      this.emit();
    });

    this.sensitivityInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.sensitivityInput.value);
      this.draft = { ...this.draft, sensitivity: val };
      this.sensitivityValue.textContent = val.toFixed(2);
      this.emit();
    });

    this.steerLinearityInput.addEventListener('input', () => {
      const pct = Number.parseFloat(this.steerLinearityInput.value);
      this.draft = { ...this.draft, steerLinearity: pct / 100 };
      this.steerLinearityValue.textContent = `${Math.round(pct)}%`;
      this.updateFeelPresetButtons(this.draft);
      this.emit();
    });

    this.wheelSmoothingInput.addEventListener('input', () => {
      const pct = Number.parseFloat(this.wheelSmoothingInput.value);
      this.draft = { ...this.draft, wheelSmoothing: pct / 100 };
      this.wheelSmoothingValue.textContent = `${Math.round(pct)}%`;
      this.updateFeelPresetButtons(this.draft);
      this.emit();
    });

    this.wheelSwipeFactorInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.wheelSwipeFactorInput.value);
      this.draft = { ...this.draft, wheelSwipeFactor: val };
      this.wheelSwipeFactorValue.textContent = `${val.toFixed(2)}×`;
      this.updateFeelPresetButtons(this.draft);
      this.emit();
    });

    this.wheelMaxDegPerSecInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.wheelMaxDegPerSecInput.value);
      this.draft = { ...this.draft, wheelMaxDegPerSec: val };
      this.wheelMaxDegPerSecValue.textContent = `${Math.round(val)}°/s`;
      this.updateFeelPresetButtons(this.draft);
      this.emit();
    });

    this.smoothingInput.addEventListener('input', () => {
      const pct = Number.parseFloat(this.smoothingInput.value);
      this.draft = { ...this.draft, smoothing: pct / 100 };
      this.smoothingValue.textContent = `${Math.round(pct)}%`;
      this.updateFeelPresetButtons(this.draft);
      this.emit();
    });

    this.pedalDeadzoneInput.addEventListener('input', () => {
      const pct = Number.parseFloat(this.pedalDeadzoneInput.value);
      this.draft = { ...this.draft, pedalDeadzone: pct / 100 };
      this.pedalDeadzoneValue.textContent = `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`;
      this.emit();
    });

    this.pedalCurveInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.pedalCurveInput.value);
      this.draft = { ...this.draft, pedalCurve: val };
      this.pedalCurveValue.textContent = val.toFixed(2);
      this.emit();
    });

    this.autoRightMirrorTapBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const taps = btn.dataset.mirrorTaps === '1' ? 1 : 3;
        this.draft = { ...this.draft, autoRightMirrorTaps: taps };
        this.autoRightMirrorTapBtns.forEach((b) => {
          b.classList.toggle('is-active', b.dataset.mirrorTaps === String(taps));
        });
        this.emit();
      });
    });

    const bindToggle = (
      input: HTMLInputElement,
      key:
        | 'autoCenter'
        | 'speedSensitiveSteering'
        | 'autoRightMirror'
        | 'invertGyro'
        | 'invertWheel'
        | 'swapPedals'
        | 'showClutch'
        | 'lowEndMode'
        | 'hapticsEnabled'
        | 'centerDetent',
    ): void => {
      input.addEventListener('change', () => {
        this.draft = { ...this.draft, [key]: input.checked };
        this.emit();
      });
    };

    bindToggle(this.autoCenterInput, 'autoCenter');
    bindToggle(this.speedSensitiveInput, 'speedSensitiveSteering');
    bindToggle(this.autoRightMirrorInput, 'autoRightMirror');
    bindToggle(this.invertGyroInput, 'invertGyro');
    bindToggle(this.invertWheelInput, 'invertWheel');
    bindToggle(this.swapPedalsInput, 'swapPedals');
    bindToggle(this.showClutchInput, 'showClutch');
    bindToggle(this.lowEndModeInput, 'lowEndMode');
    bindToggle(this.hapticsInput, 'hapticsEnabled');
    bindToggle(this.centerDetentInput, 'centerDetent');
  }

  private applyToControls(s: ControllerSettings): void {
    this.updateFeelPresetButtons(s);
    this.updateSegmentButtons(this.layoutBtns, 'layoutMode', s.layoutMode);
    this.updateSegmentButtons(this.transBtns, 'transType', s.transmissionType);
    this.updateSegmentButtons(this.steerBtns, 'steerMode', s.steeringMode);
    this.updateSegmentButtons(this.wheelDragModeBtns, 'wheelDragMode', s.wheelDragMode);
    this.updateSegmentButtons(this.shifterBtns, 'shifterMode', s.shifterMode);
    this.updateSegmentButtons(this.speedUnitBtns, 'speedUnit', s.speedUnit);
    this.updateLockButtons(s.wheelLockDeg);

    this.maxTiltInput.value = String(Math.round(s.maxTiltDeg));
    this.maxTiltValue.textContent = `${Math.round(s.maxTiltDeg)}°`;

    this.autoCenterInput.checked = s.autoCenter;
    this.autoCenterSpeedInput.value = s.autoCenterSpeed.toFixed(2);
    this.autoCenterSpeedValue.textContent = s.autoCenterSpeed.toFixed(2);

    const dzPct = Math.round(s.deadzone * 1000) / 10;
    this.deadzoneInput.value = String(dzPct);
    this.deadzoneValue.textContent = `${dzPct % 1 === 0 ? dzPct.toFixed(0) : dzPct.toFixed(1)}%`;

    this.sensitivityInput.value = s.sensitivity.toFixed(2);
    this.sensitivityValue.textContent = s.sensitivity.toFixed(2);

    const linPct = Math.round(s.steerLinearity * 100);
    this.steerLinearityInput.value = String(linPct);
    this.steerLinearityValue.textContent = `${linPct}%`;

    const wSmPct = Math.round(s.wheelSmoothing * 100);
    this.wheelSmoothingInput.value = String(wSmPct);
    this.wheelSmoothingValue.textContent = `${wSmPct}%`;

    this.wheelSwipeFactorInput.value = s.wheelSwipeFactor.toFixed(2);
    this.wheelSwipeFactorValue.textContent = `${s.wheelSwipeFactor.toFixed(2)}×`;

    const maxDegSec = Math.round(s.wheelMaxDegPerSec);
    this.wheelMaxDegPerSecInput.value = String(maxDegSec);
    this.wheelMaxDegPerSecValue.textContent = `${maxDegSec}°/s`;

    this.speedSensitiveInput.checked = s.speedSensitiveSteering;
    this.autoRightMirrorInput.checked = s.autoRightMirror;
    this.autoRightMirrorTapBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mirrorTaps === String(s.autoRightMirrorTaps));
    });

    const smPct = Math.round(s.smoothing * 100);
    this.smoothingInput.value = String(smPct);
    this.smoothingValue.textContent = `${smPct}%`;

    const pdzPct = Math.round(s.pedalDeadzone * 1000) / 10;
    this.pedalDeadzoneInput.value = String(pdzPct);
    this.pedalDeadzoneValue.textContent = `${pdzPct % 1 === 0 ? pdzPct.toFixed(0) : pdzPct.toFixed(1)}%`;

    this.pedalCurveInput.value = s.pedalCurve.toFixed(2);
    this.pedalCurveValue.textContent = s.pedalCurve.toFixed(2);

    this.invertGyroInput.checked = s.invertGyro;
    this.invertWheelInput.checked = s.invertWheel;
    this.swapPedalsInput.checked = s.swapPedals;
    this.showClutchInput.checked = s.showClutch;

    this.lowEndModeInput.checked = s.lowEndMode;
    this.hapticsInput.checked = s.hapticsEnabled;
    this.centerDetentInput.checked = s.centerDetent;
  }

  private updateFeelPresetButtons(s: ControllerSettings): void {
    const active = detectFeelPreset(s);
    this.feelPresetValue.textContent = active ? STEER_FEEL_PRESETS[active].label : 'Custom';
    this.feelPresetBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.feelPreset === active);
    });
  }

  private updateSegmentButtons(
    btns: HTMLButtonElement[],
    dataKey: 'layoutMode' | 'transType' | 'steerMode' | 'shifterMode' | 'wheelDragMode' | 'speedUnit',
    activeVal: string,
  ): void {
    btns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset[dataKey] === activeVal);
    });
  }

  private updateLockButtons(deg: number): void {
    const valEl = this.backdrop.querySelector<HTMLSpanElement>('[data-value="wheelLockDeg"]');
    if (valEl) valEl.textContent = `${Math.round(deg)}°`;
    this.lockBtns.forEach((btn) => {
      btn.classList.toggle('is-active', Number.parseInt(btn.dataset.lockDeg ?? '0', 10) === Math.round(deg));
    });
  }

  private emit(): void {
    this.callbacks.onChange({ ...this.draft });
  }
}
