import { icons } from './icons';

export interface WheelViewCallbacks {
  onReset: () => void;
  onHorn?: (pressed: boolean) => void;
}

/**
 * Lightweight flat-matte rotary steering wheel.
 * Uses pure GPU compositor rotation (`rotate3d`) and caches text writes
 * so 60Hz updates stay silky smooth on very low-end Android devices.
 */
export class WheelView {
  readonly root: HTMLDivElement;
  /** Stationary circular hit-target bound to WheelController. */
  readonly wheelEl: HTMLDivElement;

  private readonly rotorEl: HTMLDivElement;
  private readonly angleEl: HTMLSpanElement;
  private readonly lockEl: HTMLSpanElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly hubHornBtn: HTMLButtonElement;

  private lastDegRounded = Number.NaN;
  private lastDegFormatted = '';
  private lastLockDeg = -1;
  private lastActive = false;
  private lastInteractive = true;
  private readonly cleanupFns: Array<() => void> = [];
  private cancelHorn: (() => void) | null = null;

  constructor(callbacks: WheelViewCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'wheel-stage';
    this.root.innerHTML = `
      <div class="wheel-hit" data-role="wheel-hit" aria-label="Rotary Steering Wheel">
        <svg class="wheel-outer-ticks" viewBox="0 0 240 240" aria-hidden="true">
          <rect x="111" y="2" width="18" height="8" rx="4" fill="#ff758f"/>
        </svg>

        <div class="wheel-rotor" data-role="wheel-rotor">
          <svg class="wheel-svg" viewBox="0 0 240 240" aria-hidden="true">
            <!-- Chunky matte outer rim -->
            <circle cx="120" cy="120" r="94" fill="none" stroke="#343c4d" stroke-width="28"/>

            <!-- Cozy rounded side thumb grip pads (9 & 3 o'clock) -->
            <path d="M 26 100 A 94 94 0 0 0 26 140" fill="none" stroke="#414b60" stroke-width="28" stroke-linecap="round"/>
            <path d="M 214 100 A 94 94 0 0 1 214 140" fill="none" stroke="#414b60" stroke-width="28" stroke-linecap="round"/>

            <!-- Cute chunky rounded Coral 12-o'clock centering stripe -->
            <path d="M 109 26.6 A 94 94 0 0 1 131 26.6" fill="none" stroke="#ff758f" stroke-width="29" stroke-linecap="round"/>

            <!-- Clean flat solid rounded 3-spoke core -->
            <rect x="26" y="106" width="66" height="28" rx="14" fill="#2a3140"/>
            <rect x="148" y="106" width="66" height="28" rx="14" fill="#2a3140"/>
            <rect x="104" y="146" width="32" height="68" rx="16" fill="#2a3140"/>

            <!-- Solid plump dark center disc with soft outer ring fill -->
            <circle cx="120" cy="120" r="44" fill="#2a3140"/>
            <circle cx="120" cy="120" r="36" fill="#1c2029"/>
          </svg>
        </div>

        <button
          type="button"
          class="wheel-hub-readout"
          data-role="wheel-hub"
          aria-label="Air Horn"
          style="width:32%;height:32%;"
        >
          <span class="wheel-horn-icon" aria-hidden="true">${icons.horn(16)}</span>
          <span class="wheel-horn-label">HORN</span>
          <span class="wheel-angle" data-role="wheel-angle">0°</span>
        </button>
      </div>

      <span class="wheel-lock-badge" data-role="wheel-lock">540°</span>

      <button
        type="button"
        class="wheel-reset-btn"
        data-role="wheel-reset"
        aria-label="Center steering wheel"
      >
        ${icons.recenter(14)}<span>0°</span>
      </button>
    `;

    this.wheelEl = this.root.querySelector<HTMLDivElement>('[data-role="wheel-hit"]')!;
    this.rotorEl = this.root.querySelector<HTMLDivElement>('[data-role="wheel-rotor"]')!;
    this.angleEl = this.root.querySelector<HTMLSpanElement>('[data-role="wheel-angle"]')!;
    this.lockEl = this.root.querySelector<HTMLSpanElement>('[data-role="wheel-lock"]')!;
    this.resetBtn = this.root.querySelector<HTMLButtonElement>('[data-role="wheel-reset"]')!;
    this.hubHornBtn = this.root.querySelector<HTMLButtonElement>('[data-role="wheel-hub"]')!;

    this.wheelEl.dataset.interactive = 'true';

    const onResetClick = (e: Event): void => {
      e.stopPropagation();
      callbacks.onReset();
    };
    this.resetBtn.addEventListener('click', onResetClick);
    this.cleanupFns.push(() => this.resetBtn.removeEventListener('click', onResetClick));

    if (callbacks.onHorn) {
      this.hubHornBtn.style.pointerEvents = 'auto';
      let hornActive = false;
      let activeTouchId: number | null = null;
      let activePointerId: number | null = null;

      const startHorn = (): void => {
        if (hornActive) return;
        hornActive = true;
        this.hubHornBtn.classList.add('is-active');
        callbacks.onHorn?.(true);
      };

      const endHorn = (): void => {
        activeTouchId = null;
        activePointerId = null;
        if (!hornActive) return;
        hornActive = false;
        this.hubHornBtn.classList.remove('is-active');
        callbacks.onHorn?.(false);
      };

      this.cancelHorn = endHorn;

      const onTouchStart = (e: TouchEvent): void => {
        if (activeTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        e.stopPropagation();
        activeTouchId = touch.identifier;
        startHorn();
      };

      const onTouchEnd = (e: TouchEvent): void => {
        if (activeTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === activeTouchId) {
            endHorn();
            return;
          }
        }
      };

      const onPointerDown = (e: PointerEvent): void => {
        if (e.pointerType === 'touch') return;
        if (activePointerId !== null) return;
        e.stopPropagation();
        activePointerId = e.pointerId;
        startHorn();
      };

      const onPointerUp = (e: PointerEvent): void => {
        if (e.pointerType === 'touch') return;
        if (e.pointerId !== activePointerId) return;
        endHorn();
      };

      const onWindowBlur = (): void => {
        if (hornActive) endHorn();
      };

      this.hubHornBtn.addEventListener('touchstart', onTouchStart, { passive: true });
      window.addEventListener('touchend', onTouchEnd, { passive: true });
      window.addEventListener('touchcancel', onTouchEnd, { passive: true });
      this.hubHornBtn.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      window.addEventListener('blur', onWindowBlur);

      this.cleanupFns.push(() => {
        this.hubHornBtn.removeEventListener('touchstart', onTouchStart);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
        this.hubHornBtn.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('blur', onWindowBlur);
      });
    }
  }

  /**
   * Toggle touch/pointer interactivity while allowing live visual rotation in all steering modes.
   */
  setInteractive(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.lastInteractive && this.wheelEl.dataset.interactive === String(next)) {
      return;
    }
    this.lastInteractive = next;
    this.wheelEl.dataset.interactive = String(next);
    this.wheelEl.style.pointerEvents = next ? '' : 'none';
    this.wheelEl.style.cursor = next ? '' : 'default';
    if (!next) {
      if (this.lastActive) {
        this.lastActive = false;
        this.root.classList.remove('is-active');
      }
    }
  }

  destroy(): void {
    this.cancelHorn?.();
    this.cancelHorn = null;
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
  }

  /**
   * Pure GPU compositor update called from the single rAF loop.
   * Writes DOM only when values meaningfully change.
   */
  render(angleDeg: number, lockDeg: number, isActive: boolean): void {
    const safeDeg = Number.isFinite(angleDeg) ? angleDeg : 0;
    const rounded = Math.round(safeDeg * 10) / 10;

    if (rounded !== this.lastDegRounded) {
      this.lastDegRounded = rounded;
      this.rotorEl.style.transform = `rotate3d(0, 0, 1, ${rounded}deg)`;
    }

    const intDeg = Math.round(safeDeg);
    const formatted = intDeg > 0 ? `+${intDeg}°` : `${intDeg}°`;
    if (formatted !== this.lastDegFormatted) {
      this.lastDegFormatted = formatted;
      this.angleEl.textContent = formatted;
    }

    const safeLock = Math.round(lockDeg);
    if (safeLock !== this.lastLockDeg) {
      this.lastLockDeg = safeLock;
      this.lockEl.textContent = `${safeLock}°`;
    }

    if (isActive !== this.lastActive) {
      this.lastActive = isActive;
      this.root.classList.toggle('is-active', isActive);
    }
  }
}
