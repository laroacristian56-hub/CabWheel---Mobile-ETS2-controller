import {
  ConnectionMode,
  DEFAULT_PORT,
  USB_ADB_HOST,
  parseHostAndPort,
} from '../core/protocol';
import { SavedHost } from '../core/storage';
import { ConnectionStatus } from '../core/transport';
import { icons } from './icons';

export interface ConnectionModalCallbacks {
  onConnect: (host: string, port: number, mode: ConnectionMode, label: string) => void;
  onDisconnect: () => void;
  onDeleteSaved: (id: string) => void;
  onClose?: () => void;
}

export interface ConnectionModalState {
  host: string;
  port: number;
  mode: ConnectionMode;
  savedHosts: SavedHost[];
  status: ConnectionStatus;
  error: string | null;
}

const MODE_LABELS: Record<ConnectionMode, string> = {
  wifi: 'WIFI',
  usb_adb: 'ADB',
  usb_tether: 'TETHER',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function defaultLabelForMode(host: string, mode: ConnectionMode): string {
  if (mode === 'usb_adb') return 'USB ADB';
  if (mode === 'usb_tether') return `Tether (${host})`;
  return host;
}

export class ConnectionModal {
  private readonly backdrop: HTMLDivElement;
  private readonly callbacks: ConnectionModalCallbacks;

  private tabButtons: HTMLButtonElement[] = [];
  private hintBox!: HTMLDivElement;
  private hostInput!: HTMLInputElement;
  private portInput!: HTMLInputElement;
  private errorBanner!: HTMLDivElement;
  private errorText!: HTMLSpanElement;
  private savedList!: HTMLDivElement;
  private disconnectBtn!: HTMLButtonElement;
  private connectBtn!: HTMLButtonElement;

  private currentMode: ConnectionMode = 'wifi';
  private lastNonAdbHost = '';
  private savedHosts: SavedHost[] = [];
  private isOpen = false;

  constructor(mountEl: HTMLElement, callbacks: ConnectionModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Connect to PC');

    this.backdrop.innerHTML = `
      <div class="modal-card modal-connect">
        <div class="modal-header">
          <h2 class="modal-title">${icons.plug(16)}<span>Connect</span></h2>
          <button type="button" class="modal-close" data-action="close" aria-label="Close">
            ${icons.close(16)}
          </button>
        </div>

        <div class="modal-body">
          <div class="tab-group" role="tablist" aria-label="Connection Mode">
            <button type="button" class="tab-btn" role="tab" data-mode="wifi">
              ${icons.wifi(14)}<span>Wi-Fi / LAN</span>
            </button>
            <button type="button" class="tab-btn" role="tab" data-mode="usb_adb">
              ${icons.usb(14)}<span>USB ADB</span>
            </button>
            <button type="button" class="tab-btn" role="tab" data-mode="usb_tether">
              ${icons.tether(14)}<span>USB Tether</span>
            </button>
          </div>

          <div class="hint-box" data-role="hint"></div>

          <div class="form-grid">
            <label class="field">
              <span class="field-label">PC Host / IP</span>
              <input
                type="text"
                class="text-input"
                data-role="host"
                placeholder="192.168.1.42"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                inputmode="url"
              />
            </label>
            <label class="field">
              <span class="field-label">Port</span>
              <input
                type="number"
                class="text-input"
                data-role="port"
                min="1"
                max="65535"
                value="${DEFAULT_PORT}"
                inputmode="numeric"
              />
            </label>
          </div>

          <div class="error-banner" data-role="error">
            ${icons.warning(14)}
            <span data-role="error-text"></span>
          </div>

          <div class="saved-section">
            <div class="section-heading">Saved</div>
            <div class="saved-list" data-role="saved-list"></div>
          </div>
        </div>

        <div class="modal-footer modal-footer-split">
          <button type="button" class="btn btn-danger btn-sm" data-action="disconnect">Disconnect</button>
          <div class="footer-btn-group">
            <button type="button" class="btn btn-ghost btn-sm" data-action="close">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" data-action="connect">
              ${icons.check(14)}<span>Connect</span>
            </button>
          </div>
        </div>
      </div>
    `;

    mountEl.appendChild(this.backdrop);
    this.cacheRefs();
    this.bindEvents();
    this.renderModeHint('wifi');
    this.renderSavedList();
  }

  open(state: ConnectionModalState): void {
    this.currentMode = state.mode;
    this.savedHosts = [...state.savedHosts];
    if (state.mode !== 'usb_adb' && state.host) {
      this.lastNonAdbHost = state.host;
    }

    this.hostInput.value =
      state.mode === 'usb_adb' ? USB_ADB_HOST : state.host || this.lastNonAdbHost;
    this.portInput.value = String(state.port || DEFAULT_PORT);

    this.updateModeUI(state.mode);
    this.setStatus(state.status);
    this.setError(state.error);
    this.renderSavedList();

    this.isOpen = true;
    this.backdrop.classList.add('is-open');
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

  setSavedHosts(savedHosts: SavedHost[]): void {
    this.savedHosts = [...savedHosts];
    this.renderSavedList();
  }

  setStatus(status: ConnectionStatus): void {
    const active = status === 'connected' || status === 'connecting';
    this.disconnectBtn.style.visibility = active ? 'visible' : 'hidden';
    this.connectBtn.disabled = false;
  }

  setError(error: string | null): void {
    if (error && error.trim()) {
      this.errorText.textContent = error;
      this.errorBanner.classList.add('is-visible');
    } else {
      this.errorText.textContent = '';
      this.errorBanner.classList.remove('is-visible');
    }
  }

  private cacheRefs(): void {
    this.tabButtons = Array.from(this.backdrop.querySelectorAll<HTMLButtonElement>('.tab-btn'));
    this.hintBox = this.backdrop.querySelector('[data-role="hint"]')!;
    this.hostInput = this.backdrop.querySelector('[data-role="host"]')!;
    this.portInput = this.backdrop.querySelector('[data-role="port"]')!;
    this.errorBanner = this.backdrop.querySelector('[data-role="error"]')!;
    this.errorText = this.backdrop.querySelector('[data-role="error-text"]')!;
    this.savedList = this.backdrop.querySelector('[data-role="saved-list"]')!;
    this.disconnectBtn = this.backdrop.querySelector('[data-action="disconnect"]')!;
    this.connectBtn = this.backdrop.querySelector('[data-action="connect"]')!;
  }

  private bindEvents(): void {
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => this.close());
    });

    this.disconnectBtn.addEventListener('click', () => this.callbacks.onDisconnect());
    this.connectBtn.addEventListener('click', () => this.submit());

    this.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchMode(btn.dataset.mode as ConnectionMode);
      });
    });

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.submit();
      } else if (e.key === 'Escape') {
        this.close();
      }
    };
    this.hostInput.addEventListener('keydown', onKeyDown);
    this.portInput.addEventListener('keydown', onKeyDown);

    this.savedList.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const deleteBtn = target.closest<HTMLButtonElement>('[data-saved-delete]');
      if (deleteBtn?.dataset.savedDelete) {
        this.callbacks.onDeleteSaved(deleteBtn.dataset.savedDelete);
        return;
      }

      const connectBtn = target.closest<HTMLButtonElement>('[data-saved-connect]');
      if (connectBtn?.dataset.savedConnect) {
        const entry = this.savedHosts.find((item) => item.id === connectBtn.dataset.savedConnect);
        if (entry) {
          this.currentMode = entry.mode;
          this.hostInput.value = entry.host;
          this.portInput.value = String(entry.port);
          this.updateModeUI(entry.mode);
          this.setError(null);
          this.callbacks.onConnect(entry.host, entry.port, entry.mode, entry.label);
        }
      }
    });
  }

  private switchMode(mode: ConnectionMode): void {
    if (this.currentMode !== 'usb_adb' && this.hostInput.value.trim()) {
      this.lastNonAdbHost = this.hostInput.value.trim();
    }
    this.currentMode = mode;
    this.setError(null);

    if (mode === 'usb_adb') {
      this.hostInput.value = USB_ADB_HOST;
      this.portInput.value = String(DEFAULT_PORT);
    } else if (this.hostInput.value.trim() === USB_ADB_HOST) {
      this.hostInput.value = this.lastNonAdbHost;
    }

    this.updateModeUI(mode);
  }

  private updateModeUI(mode: ConnectionMode): void {
    this.tabButtons.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    this.hostInput.placeholder =
      mode === 'usb_adb'
        ? USB_ADB_HOST
        : mode === 'usb_tether'
          ? '192.168.42.129'
          : '192.168.1.42';

    this.renderModeHint(mode);
  }

  private renderModeHint(mode: ConnectionMode): void {
    if (mode === 'usb_adb') {
      this.hintBox.className = 'hint-box is-usb';
      this.hintBox.innerHTML =
        'Open <strong>ETS2WheelBridge.exe</strong> on PC, click <strong>Setup USB (ADB)</strong>, then tap Connect (<code>127.0.0.1</code>).';
      return;
    }
    if (mode === 'usb_tether') {
      this.hintBox.className = 'hint-box is-usb';
      this.hintBox.innerHTML =
        'Enable <strong>USB tethering</strong>, open <strong>ETS2WheelBridge.exe</strong> on PC, and copy the tether IP.';
      return;
    }
    this.hintBox.className = 'hint-box';
    this.hintBox.innerHTML = `Open <strong>ETS2WheelBridge.exe</strong> on PC and enter the shown Wi-Fi/LAN IP (port <code>${DEFAULT_PORT}</code>).`;
  }

  private renderSavedList(): void {
    if (this.savedHosts.length === 0) {
      this.savedList.innerHTML = '<div class="saved-empty">No saved hosts yet.</div>';
      return;
    }

    this.savedList.innerHTML = this.savedHosts
      .map((entry) => {
        const badgeLabel = MODE_LABELS[entry.mode];
        const safeId = escapeHtml(entry.id);
        const safeAddr = escapeHtml(`${entry.host}:${entry.port}`);
        return `
          <div class="saved-item">
            <div class="saved-item-info">
              <span class="saved-mode-tag" data-mode="${escapeHtml(entry.mode)}">${badgeLabel}</span>
              <span class="saved-item-addr" title="${safeAddr}">${safeAddr}</span>
            </div>
            <div class="saved-item-actions">
              <button type="button" class="btn btn-primary btn-xs" data-saved-connect="${safeId}">Go</button>
              <button type="button" class="btn btn-danger btn-xs" data-saved-delete="${safeId}" aria-label="Delete ${safeAddr}">
                ${icons.trash(13)}
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private submit(): void {
    const rawHost = this.hostInput.value.trim();
    const rawPort = Number.parseInt(this.portInput.value.trim(), 10);
    const fallbackPort =
      Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : DEFAULT_PORT;

    const parsed = parseHostAndPort(rawHost, fallbackPort);
    const host = this.currentMode === 'usb_adb' && !parsed.host ? USB_ADB_HOST : parsed.host;

    if (!host) {
      this.setError('Enter your PC IP address (or switch to USB ADB).');
      this.hostInput.focus();
      return;
    }

    this.hostInput.value = host;
    this.portInput.value = String(parsed.port);
    this.setError(null);
    this.callbacks.onConnect(
      host,
      parsed.port,
      this.currentMode,
      defaultLabelForMode(host, this.currentMode),
    );
  }
}
