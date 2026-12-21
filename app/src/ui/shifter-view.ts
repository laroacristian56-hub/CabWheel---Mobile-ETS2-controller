import { ActionId, ShifterMode } from '../core/protocol';
import { icons } from './icons';

export type GearSlot = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';

const GEAR_ACTION_MAP: Record<GearSlot, ActionId> = {
  R: 'gear_r',
  N: 'gear_n',
  '1': 'gear_1',
  '2': 'gear_2',
  '3': 'gear_3',
  '4': 'gear_4',
  '5': 'gear_5',
  '6': 'gear_6',
};

const TOP_SLOTS: GearSlot[] = ['R', '1', '3', '5'];
const BOTTOM_SLOTS: GearSlot[] = ['N', '2', '4', '6'];

export interface ShifterViewCallbacks {
  onAction: (action: ActionId, pressed: boolean) => void;
  onGearDisplayChange: (label: string) => void;
  onStateChange?: (state: { gear: GearSlot; rangeHigh: boolean; splitterHigh: boolean }) => void;
}

/**
 * Interactive 6-speed + R H-Shifter gate with Range & Splitter toggles.
 * Supports:
 * - 'hold' mode: keeps the selected gear key held until another gear or N is chosen.
 * - 'tap' mode: sends a clean press+release pulse on gear selection.
 */
export class ShifterView {
  readonly root: HTMLDivElement;

  private readonly callbacks: ShifterViewCallbacks;
  private readonly slotButtons = new Map<GearSlot, HTMLButtonElement>();
  private readonly subLabels = new Map<GearSlot, HTMLSpanElement>();
  private readonly rangeBtn: HTMLButtonElement;
  private readonly rangeTag: HTMLSpanElement;
  private readonly splitBtn: HTMLButtonElement;
  private readonly splitTag: HTMLSpanElement;
  private readonly modeBadge: HTMLSpanElement;

  private activeGear: GearSlot = 'N';
  private heldGearAction: ActionId | null = null;
  private rangeHigh = false;
  private splitterHigh = false;
  private mode: ShifterMode = 'hold';
  private tapTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(callbacks: ShifterViewCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'shifter-gate';

    const renderSlot = (slot: GearSlot): string => {
      const cls =
        slot === 'R' ? 'shifter-slot is-reverse' : slot === 'N' ? 'shifter-slot is-neutral' : 'shifter-slot';
      return `
        <button
          type="button"
          class="${cls}${slot === 'N' ? ' is-engaged' : ''}"
          data-gear="${slot}"
          aria-label="Gear ${slot}"
        >
          <span class="shifter-slot-num">${slot}</span>
          <span class="shifter-slot-sub" data-gear-sub="${slot}">${slot === 'R' || slot === 'N' ? '' : `${slot}L`}</span>
        </button>
      `;
    };

    this.root.innerHTML = `
      <div class="shifter-matrix">
        <div class="shifter-row">
          ${TOP_SLOTS.map(renderSlot).join('')}
        </div>
        <div class="shifter-rail" aria-hidden="true">
          <span class="shifter-rail-stem"></span>
          <span class="shifter-rail-stem"></span>
          <span class="shifter-rail-stem"></span>
          <span class="shifter-rail-stem"></span>
          <span class="shifter-rail-bar"></span>
        </div>
        <div class="shifter-row">
          ${BOTTOM_SLOTS.map(renderSlot).join('')}
        </div>
      </div>

      <div class="shifter-side">
        <button type="button" class="shifter-toggle" data-role="range-btn" aria-pressed="false">
          <span class="shifter-toggle-name">RANGE</span>
          <span class="shifter-toggle-val" data-role="range-val">LO</span>
        </button>
        <button type="button" class="shifter-toggle" data-role="split-btn" aria-pressed="false">
          <span class="shifter-toggle-name">SPLIT</span>
          <span class="shifter-toggle-val" data-role="split-val">LO</span>
        </button>
        <div class="shifter-seq-row">
          <button type="button" class="shifter-seq-btn" data-action="shift_down" aria-label="Shift Down">
            ${icons.shiftDown(15)}<span>−</span>
          </button>
          <button type="button" class="shifter-seq-btn" data-action="shift_up" aria-label="Shift Up">
            ${icons.shiftUp(15)}<span>+</span>
          </button>
        </div>
        <span class="shifter-mode-tag" data-role="shifter-mode-tag">HOLD</span>
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('[data-gear]').forEach((btn) => {
      const slot = btn.dataset.gear as GearSlot;
      this.slotButtons.set(slot, btn);
      const sub = btn.querySelector<HTMLSpanElement>(`[data-gear-sub="${slot}"]`);
      if (sub) this.subLabels.set(slot, sub);

      const handlePress = (e: Event): void => {
        e.preventDefault();
        this.selectGear(slot);
      };

      btn.addEventListener('touchstart', handlePress, { passive: false });
      btn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        handlePress(e);
      });
    });

    this.rangeBtn = this.root.querySelector<HTMLButtonElement>('[data-role="range-btn"]')!;
    this.rangeTag = this.root.querySelector<HTMLSpanElement>('[data-role="range-val"]')!;
    this.splitBtn = this.root.querySelector<HTMLButtonElement>('[data-role="split-btn"]')!;
    this.splitTag = this.root.querySelector<HTMLSpanElement>('[data-role="split-val"]')!;
    this.modeBadge = this.root.querySelector<HTMLSpanElement>('[data-role="shifter-mode-tag"]')!;

    const bindToggle = (btn: HTMLButtonElement, fn: () => void): void => {
      btn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        fn();
      }, { passive: false });
      btn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        e.preventDefault();
        fn();
      });
    };

    bindToggle(this.rangeBtn, () => this.toggleRange());
    bindToggle(this.splitBtn, () => this.toggleSplitter());

    this.refreshVisuals();
  }

  setMode(mode: ShifterMode): void {
    if (this.mode === mode) return;
    if (this.heldGearAction) {
      this.callbacks.onAction(this.heldGearAction, false);
      this.heldGearAction = null;
    }
    this.mode = mode;
    this.modeBadge.textContent = mode === 'hold' ? 'HOLD' : 'TAP';
  }

  getActiveGear(): GearSlot {
    return this.activeGear;
  }

  getDisplayGear(): string {
    if (this.activeGear === 'N') return 'N';
    if (this.activeGear === 'R') {
      return this.splitterHigh ? 'RH' : 'R';
    }
    const base = Number.parseInt(this.activeGear, 10);
    const num = this.rangeHigh ? base + 6 : base;
    return `${num}${this.splitterHigh ? 'H' : 'L'}`;
  }

  selectGear(slot: GearSlot): void {
    // Tapping the currently engaged gear returns to Neutral cleanly
    const target: GearSlot =
      this.mode === 'hold' && this.activeGear === slot && slot !== 'N' ? 'N' : slot;

    if (this.mode === 'hold') {
      if (this.heldGearAction) {
        this.callbacks.onAction(this.heldGearAction, false);
        this.heldGearAction = null;
      }

      if (target === 'N') {
        this.pulseAction('gear_n');
      } else {
        const action = GEAR_ACTION_MAP[target];
        this.heldGearAction = action;
        this.callbacks.onAction(action, true);
      }
    } else {
      this.pulseAction(GEAR_ACTION_MAP[target]);
    }

    this.activeGear = target;
    this.refreshVisuals();
    this.callbacks.onGearDisplayChange(this.getDisplayGear());
  }

  releaseAll(): void {
    for (const timer of this.tapTimers) {
      clearTimeout(timer);
    }
    this.tapTimers = [];

    if (this.heldGearAction) {
      this.callbacks.onAction(this.heldGearAction, false);
      this.heldGearAction = null;
    }

    if (this.activeGear !== 'N') {
      this.activeGear = 'N';
      this.refreshVisuals();
      this.callbacks.onGearDisplayChange('N');
    }
  }

  toggleRange(): void {
    this.rangeHigh = !this.rangeHigh;
    this.pulseAction('range_toggle');
    this.refreshVisuals();
    this.callbacks.onGearDisplayChange(this.getDisplayGear());
  }

  toggleSplitter(): void {
    this.splitterHigh = !this.splitterHigh;
    this.pulseAction('splitter_toggle');
    this.refreshVisuals();
    this.callbacks.onGearDisplayChange(this.getDisplayGear());
  }

  private pulseAction(action: ActionId): void {
    this.callbacks.onAction(action, true);
    const timer = setTimeout(() => {
      this.callbacks.onAction(action, false);
      this.tapTimers = this.tapTimers.filter((t) => t !== timer);
    }, 70);
    this.tapTimers.push(timer);
  }

  private refreshVisuals(): void {
    this.slotButtons.forEach((btn, slot) => {
      btn.classList.toggle('is-engaged', slot === this.activeGear);
      const sub = this.subLabels.get(slot);
      if (sub && slot !== 'N' && slot !== 'R') {
        const base = Number.parseInt(slot, 10);
        const eff = this.rangeHigh ? base + 6 : base;
        sub.textContent = `${eff}${this.splitterHigh ? 'H' : 'L'}`;
      } else if (sub && slot === 'R') {
        sub.textContent = this.splitterHigh ? 'RH' : '';
      }
    });

    this.rangeBtn.classList.toggle('is-high', this.rangeHigh);
    this.rangeBtn.setAttribute('aria-pressed', String(this.rangeHigh));
    this.rangeTag.textContent = this.rangeHigh ? 'HI' : 'LO';

    this.splitBtn.classList.toggle('is-high', this.splitterHigh);
    this.splitBtn.setAttribute('aria-pressed', String(this.splitterHigh));
    this.splitTag.textContent = this.splitterHigh ? 'HI' : 'LO';

    this.callbacks.onStateChange?.({
      gear: this.activeGear,
      rangeHigh: this.rangeHigh,
      splitterHigh: this.splitterHigh,
    });
  }
}
