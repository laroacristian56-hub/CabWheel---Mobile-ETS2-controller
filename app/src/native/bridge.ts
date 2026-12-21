import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { KeepAwake } from '@capawesome/capacitor-keep-awake';
import { OrientationType, ScreenOrientation } from '@capawesome/capacitor-screen-orientation';

function orientationTypeToAngle(type: OrientationType): number {
  switch (type) {
    case OrientationType.LANDSCAPE_PRIMARY:
    case OrientationType.LANDSCAPE:
      return 90;
    case OrientationType.LANDSCAPE_SECONDARY:
      return 270;
    case OrientationType.PORTRAIT_SECONDARY:
      return 180;
    case OrientationType.PORTRAIT_PRIMARY:
    case OrientationType.PORTRAIT:
    default:
      return 0;
  }
}

export class NativeBridge {
  private hapticsEnabled = true;
  private native = false;
  private cachedAngle = 0;

  constructor() {
    this.native = this.detectNative();
    this.cachedAngle = this.native ? 90 : 0;
  }

  async init(): Promise<void> {
    this.native = this.detectNative();
    this.syncScreenAngle();

    if (!this.native) {
      // On desktop/mobile web, still try keep-awake safely if supported.
      await this.setKeepAwake(true);
      return;
    }

    try {
      await ScreenOrientation.lock({ type: OrientationType.LANDSCAPE });
    } catch {
      // Ignore on devices/platforms that refuse orientation lock.
    }

    try {
      const current = await ScreenOrientation.getCurrentOrientation();
      this.cachedAngle = orientationTypeToAngle(current.type);
    } catch {
      // Keep fallback angle.
    }

    try {
      await ScreenOrientation.addListener('screenOrientationChange', (change) => {
        this.cachedAngle = orientationTypeToAngle(change.type);
      });
    } catch {
      // Ignore listener registration errors.
    }

    await this.setKeepAwake(true);
  }

  isNative(): boolean {
    return this.native;
  }

  async impact(style: 'light' | 'medium' | 'heavy' = 'light'): Promise<void> {
    if (!this.hapticsEnabled) return;
    if (!this.native) {
      this.webVibrate(style === 'heavy' ? 25 : style === 'medium' ? 14 : 8);
      return;
    }
    const mapped =
      style === 'heavy'
        ? ImpactStyle.Heavy
        : style === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
    try {
      await Haptics.impact({ style: mapped });
    } catch {
      // Ignore haptic errors.
    }
  }

  async selectionTick(): Promise<void> {
    if (!this.hapticsEnabled) return;
    if (!this.native) {
      this.webVibrate(6);
      return;
    }
    try {
      await Haptics.selectionStart();
      await Haptics.selectionChanged();
      await Haptics.selectionEnd();
    } catch {
      try {
        await Haptics.impact({ style: ImpactStyle.Light });
      } catch {
        // Ignore haptic errors.
      }
    }
  }

  async setKeepAwake(enabled: boolean): Promise<void> {
    try {
      if (enabled) {
        await KeepAwake.keepAwake();
      } else {
        await KeepAwake.allowSleep();
      }
    } catch {
      // Ignore wake lock errors on unsupported browsers/devices.
    }
  }

  setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = Boolean(enabled);
  }

  getScreenAngle(): number {
    this.syncScreenAngle();
    return this.cachedAngle;
  }

  private detectNative(): boolean {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }

  private syncScreenAngle(): void {
    if (typeof window === 'undefined') return;
    const orientationAngle = window.screen?.orientation?.angle;
    if (typeof orientationAngle === 'number' && Number.isFinite(orientationAngle)) {
      this.cachedAngle = orientationAngle;
      return;
    }
    const legacyAngle = (window as unknown as { orientation?: number }).orientation;
    if (typeof legacyAngle === 'number' && Number.isFinite(legacyAngle)) {
      this.cachedAngle = legacyAngle;
    }
  }

  private webVibrate(ms: number): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore vibrate restrictions.
    }
  }
}
