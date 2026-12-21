import { ALL_ACTIONS, ActionId } from '../core/protocol';

export interface ButtonControllerOptions {
  onAction: (action: ActionId, pressed: boolean) => void;
}

interface ActivePress {
  el: HTMLElement;
  action: ActionId;
}

const ACTION_SET = new Set<string>(ALL_ACTIONS);

function isActionId(value: string | undefined): value is ActionId {
  return typeof value === 'string' && ACTION_SET.has(value);
}

export class ButtonController {
  private readonly onAction: (action: ActionId, pressed: boolean) => void;
  private readonly elements: HTMLElement[] = [];
  private readonly cleanups: Array<() => void> = [];
  private readonly activeTouches = new Map<number, ActivePress>();
  private readonly activePointers = new Map<number, ActivePress>();
  private readonly pressCounts = new Map<ActionId, number>();
  private windowBound = false;

  constructor(options: ButtonControllerOptions) {
    this.onAction = options.onAction;
  }

  bindAll(root: ParentNode): void {
    this.unbindAll();

    const nodes = root.querySelectorAll<HTMLElement>('[data-action]');
    nodes.forEach((el) => {
      const actionAttr = el.dataset.action;
      if (!isActionId(actionAttr)) return;
      this.bindElement(el, actionAttr);
    });

    if (!this.windowBound) {
      this.windowBound = true;
      window.addEventListener('touchcancel', this.handleWindowTouchEnd, { passive: true });
      window.addEventListener('touchend', this.handleWindowTouchEnd, { passive: true });
      window.addEventListener('pointerup', this.handleWindowPointerEnd);
      window.addEventListener('pointercancel', this.handleWindowPointerEnd);
      window.addEventListener('blur', this.handleBlur);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  unbindAll(): void {
    this.releaseAll();

    while (this.cleanups.length > 0) {
      const fn = this.cleanups.pop();
      fn?.();
    }
    this.elements.length = 0;
  }

  releaseAll(): void {
    const activeActions = Array.from(this.pressCounts.keys());

    for (const press of this.activeTouches.values()) {
      press.el.classList.remove('is-active');
    }
    for (const press of this.activePointers.values()) {
      press.el.classList.remove('is-active');
    }

    this.activeTouches.clear();
    this.activePointers.clear();
    this.pressCounts.clear();

    for (const action of activeActions) {
      this.onAction(action, false);
    }
  }

  destroy(): void {
    this.unbindAll();

    if (this.windowBound) {
      this.windowBound = false;
      window.removeEventListener('touchcancel', this.handleWindowTouchEnd);
      window.removeEventListener('touchend', this.handleWindowTouchEnd);
      window.removeEventListener('pointerup', this.handleWindowPointerEnd);
      window.removeEventListener('pointercancel', this.handleWindowPointerEnd);
      window.removeEventListener('blur', this.handleBlur);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private bindElement(el: HTMLElement, action: ActionId): void {
    this.elements.push(el);

    const onTouchStart = (event: TouchEvent): void => {
      event.preventDefault();
      for (let i = 0; i < event.changedTouches.length; i++) {
        const touch = event.changedTouches[i];
        if (!this.activeTouches.has(touch.identifier)) {
          this.activeTouches.set(touch.identifier, { el, action });
          el.classList.add('is-active');
          this.incrementAction(action);
        }
      }
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      if (event.button !== 0) return;
      if (this.activePointers.has(event.pointerId)) return;
      this.activePointers.set(event.pointerId, { el, action });
      el.classList.add('is-active');
      this.incrementAction(action);
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('contextmenu', onContextMenu);

    this.cleanups.push(() => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('contextmenu', onContextMenu);
    });
  }

  private readonly handleWindowTouchEnd = (event: TouchEvent): void => {
    for (let i = 0; i < event.changedTouches.length; i++) {
      const id = event.changedTouches[i].identifier;
      const press = this.activeTouches.get(id);
      if (!press) continue;
      this.activeTouches.delete(id);
      this.syncElementActiveClass(press.el);
      this.decrementAction(press.action);
    }
  };

  private readonly handleWindowPointerEnd = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const press = this.activePointers.get(event.pointerId);
    if (!press) return;
    this.activePointers.delete(event.pointerId);
    this.syncElementActiveClass(press.el);
    this.decrementAction(press.action);
  };

  private readonly handleBlur = (): void => {
    this.releaseAll();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.releaseAll();
    }
  };

  private syncElementActiveClass(el: HTMLElement): void {
    for (const press of this.activeTouches.values()) {
      if (press.el === el) return;
    }
    for (const press of this.activePointers.values()) {
      if (press.el === el) return;
    }
    el.classList.remove('is-active');
  }

  private incrementAction(action: ActionId): void {
    const prev = this.pressCounts.get(action) ?? 0;
    this.pressCounts.set(action, prev + 1);
    if (prev === 0) {
      this.onAction(action, true);
    }
  }

  private decrementAction(action: ActionId): void {
    const prev = this.pressCounts.get(action) ?? 0;
    if (prev <= 1) {
      this.pressCounts.delete(action);
      if (prev === 1) {
        this.onAction(action, false);
      }
    } else {
      this.pressCounts.set(action, prev - 1);
    }
  }
}
