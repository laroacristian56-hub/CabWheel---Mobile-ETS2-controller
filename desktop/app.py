"""CabWheel Controller — Native Windows Desktop App (no terminal required).

Cozy flat-matte dark UI matching the CabWheel mobile app.
"""

from __future__ import annotations

import ctypes
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox
from typing import Callable

from PIL import Image, ImageTk

from .bridge_runner import (
    BridgeRunner,
    find_ets2_install_dir,
    install_telemetry_dll,
    is_telemetry_plugin_installed,
    list_connection_interfaces,
    open_firewall_elevation,
    open_telemetry_download_page,
    run_usb_adb_setup,
)
from .settings_store import DesktopSettings, load_settings, save_settings
from .win_elevation import detect_ets2_requires_admin, is_process_admin, relaunch_as_admin

try:
    import pystray
except Exception:
    pystray = None

# Cozy flat-matte palette matching the mobile app 1:1
BG = "#16181f"
PANEL = "#20242e"
WELL = "#191c25"
KEY = "#2c3240"
KEY_HOVER = "#373f52"
TEXT = "#f8f6f2"
TEXT_DIM = "#9aa5b8"
MINT = "#52e3a8"
MINT_INK = "#102a1f"
CORAL = "#ff758f"
CORAL_INK = "#380e17"
AMBER = "#ffd166"
AMBER_INK = "#332506"
SKY = "#72c9f8"
SKY_INK = "#0d2536"
LAVENDER = "#b8a5f8"
LAVENDER_INK = "#1f163b"
PEACH = "#ffb07c"
PEACH_INK = "#331c0d"

FONT_MAIN = ("Segoe UI", 9)
FONT_BOLD = ("Segoe UI", 9, "bold")
FONT_TITLE = ("Segoe UI", 14, "bold")
FONT_SECTION = ("Segoe UI", 9, "bold")
FONT_MONO = ("Consolas", 9)
FONT_BIG = ("Segoe UI", 18, "bold")


def _resource_path(relative: str) -> Path:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    p = base / relative
    if p.exists():
        return p
    return Path(__file__).resolve().parent / relative


def _enable_dark_titlebar(window: tk.Tk) -> None:
    if sys.platform != "win32":
        return
    try:
        window.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(window.winfo_id())
        val = ctypes.c_int(1)
        # DWMWA_USE_IMMERSIVE_DARK_MODE (20 on Win11 / newer Win10, 19 on older Win10)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 20, ctypes.byref(val), ctypes.sizeof(val))
        # Caption color #16181f (COLORREF is 0x00BBGGRR)
        caption = ctypes.c_int(0x001F1816)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 35, ctypes.byref(caption), ctypes.sizeof(caption))
    except Exception:
        pass


def _rounded_rect(canvas: tk.Canvas, x1: float, y1: float, x2: float, y2: float, r: float, **kw: object) -> int:
    pts = [
        x1 + r, y1,
        x2 - r, y1,
        x2, y1,
        x2, y1 + r,
        x2, y2 - r,
        x2, y2,
        x2 - r, y2,
        x1 + r, y2,
        x1, y2,
        x1, y2 - r,
        x1, y1 + r,
        x1, y1,
    ]
    return canvas.create_polygon(pts, smooth=True, **kw)


class FlatButton(tk.Canvas):
    """Cute flat rounded borderless button rendered cleanly on Canvas."""

    def __init__(
        self,
        parent: tk.Widget,
        text: str,
        command: Callable[[], None],
        bg_color: str = KEY,
        fg_color: str = TEXT,
        hover_color: str | None = None,
        parent_bg: str = PANEL,
        height: int = 34,
        width: int | None = None,
        radius: int = 12,
        font: tuple[str, ...] = FONT_BOLD,
    ) -> None:
        super().__init__(
            parent,
            height=height,
            width=width or 110,
            bg=parent_bg,
            highlightthickness=0,
            bd=0,
            cursor="hand2",
        )
        self._text = text
        self._command = command
        self._bg_color = bg_color
        self._fg_color = fg_color
        self._hover_color = hover_color or bg_color
        self._radius = radius
        self._font = font
        self._hovered = False

        self.bind("<Configure>", lambda _e: self._draw())
        self.bind("<Enter>", self._on_enter)
        self.bind("<Leave>", self._on_leave)
        self.bind("<ButtonRelease-1>", self._on_click)

    def configure_style(self, text: str | None = None, bg_color: str | None = None, fg_color: str | None = None, hover_color: str | None = None) -> None:
        if text is not None:
            self._text = text
        if bg_color is not None:
            self._bg_color = bg_color
        if fg_color is not None:
            self._fg_color = fg_color
        if hover_color is not None:
            self._hover_color = hover_color
        self._draw()

    def _on_enter(self, _e: tk.Event) -> None:
        self._hovered = True
        self._draw()

    def _on_leave(self, _e: tk.Event) -> None:
        self._hovered = False
        self._draw()

    def _on_click(self, e: tk.Event) -> None:
        if 0 <= e.x <= self.winfo_width() and 0 <= e.y <= self.winfo_height():
            self._command()

    def _draw(self) -> None:
        self.delete("all")
        w = max(10, self.winfo_width())
        h = max(10, self.winfo_height())
        fill = self._hover_color if self._hovered else self._bg_color
        _rounded_rect(self, 1, 1, w - 1, h - 1, self._radius, fill=fill, outline="")
        self.create_text(w / 2, h / 2, text=self._text, fill=self._fg_color, font=self._font)


class StatusPill(tk.Frame):
    def __init__(self, parent: tk.Widget, title: str) -> None:
        super().__init__(parent, bg=WELL, padx=10, pady=6)
        self._dot = tk.Canvas(self, width=8, height=8, bg=WELL, highlightthickness=0, bd=0)
        self._dot.pack(side=tk.LEFT, padx=(0, 6))
        self._oval = self._dot.create_oval(1, 1, 7, 7, fill=TEXT_DIM, outline="")

        col = tk.Frame(self, bg=WELL)
        col.pack(side=tk.LEFT)
        tk.Label(col, text=title, bg=WELL, fg=TEXT_DIM, font=("Segoe UI", 7, "bold")).pack(anchor="w")
        self._val = tk.Label(col, text="-", bg=WELL, fg=TEXT, font=("Segoe UI", 9, "bold"))
        self._val.pack(anchor="w")

    def set(self, text: str, color: str) -> None:
        self._val.configure(text=text, fg=color)
        self._dot.itemconfigure(self._oval, fill=color)


class ETS2DesktopApp:
    def __init__(self, mutex_handle: int = 0) -> None:
        self._mutex_handle = mutex_handle
        self._is_admin = is_process_admin()
        self._ets2_needs_admin = (not self._is_admin) and detect_ets2_requires_admin()
        self._admin_banner_shown = False
        self.settings: DesktopSettings = load_settings()
        self.runner = BridgeRunner()
        self._tray_icon = None
        self._quitting = False
        self._log_visible = False
        self._icon_photo: ImageTk.PhotoImage | None = None
        self._last_log_count = -1
        self._plugin_installed = is_telemetry_plugin_installed()

        self.root = tk.Tk()
        self.root.title("CabWheel Controller")
        self.root.configure(bg=BG)
        self.root.geometry("560x620")
        self.root.minsize(500, 560)
        self.root.resizable(True, True)

        self._apply_icons()
        _enable_dark_titlebar(self.root)

        self._build_ui()
        self._refresh_interfaces()
        self._setup_tray()

        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        if self.settings.auto_start:
            self.root.after(200, self._start_bridge)

        self.root.after(100, self._tick_ui)

    def _apply_icons(self) -> None:
        ico_path = _resource_path("assets/ets2_wheel.ico")
        png_path = _resource_path("assets/icon-512.png")
        try:
            if ico_path.exists():
                self.root.iconbitmap(str(ico_path))
        except Exception:
            pass
        try:
            if png_path.exists():
                img = Image.open(png_path).convert("RGBA").resize((36, 36), Image.Resampling.LANCZOS)
                self._icon_photo = ImageTk.PhotoImage(img)
        except Exception:
            self._icon_photo = None

    def _build_ui(self) -> None:
        outer = tk.Frame(self.root, bg=BG, padx=16, pady=14)
        outer.pack(fill=tk.BOTH, expand=True)

        # ---- Header ----
        header = tk.Frame(outer, bg=BG)
        header.pack(fill=tk.X, pady=(0, 12))

        if self._icon_photo is not None:
            tk.Label(header, image=self._icon_photo, bg=BG, bd=0).pack(side=tk.LEFT, padx=(0, 10))

        title_col = tk.Frame(header, bg=BG)
        title_col.pack(side=tk.LEFT, fill=tk.Y)
        tk.Label(title_col, text="CabWheel Controller", bg=BG, fg=TEXT, font=FONT_TITLE).pack(anchor="w")
        tk.Label(title_col, text="Offline phone controller • Wi-Fi & USB", bg=BG, fg=TEXT_DIM, font=FONT_MAIN).pack(anchor="w")

        self.power_btn = FlatButton(
            header,
            text="Start Bridge",
            command=self._toggle_bridge,
            bg_color=MINT,
            fg_color=MINT_INK,
            hover_color="#70ebb8",
            parent_bg=BG,
            width=124,
            height=38,
            radius=14,
            font=("Segoe UI", 10, "bold"),
        )
        self.power_btn.pack(side=tk.RIGHT)

        # ---- Status Pills Card ----
        pills_row = tk.Frame(outer, bg=BG)
        pills_row.pack(fill=tk.X, pady=(0, 10))
        pills_row.columnconfigure((0, 1, 2, 3), weight=1, uniform="pills")

        self.pill_bridge = StatusPill(pills_row, "BRIDGE")
        self.pill_bridge.grid(row=0, column=0, sticky="ew", padx=(0, 4))
        self.pill_phone = StatusPill(pills_row, "PHONE")
        self.pill_phone.grid(row=0, column=1, sticky="ew", padx=4)
        self.pill_pad = StatusPill(pills_row, "VIRTUAL PAD")
        self.pill_pad.grid(row=0, column=2, sticky="ew", padx=4)
        self.pill_telem = StatusPill(pills_row, "TELEMETRY")
        self.pill_telem.grid(row=0, column=3, sticky="ew", padx=(4, 0))

        # ---- Admin / UIPI Warning Banner (shown only when ETS2 runs as Admin) ----
        self.admin_banner = tk.Frame(outer, bg="#381d26", padx=12, pady=8)
        self.admin_banner_msg = tk.Label(
            self.admin_banner,
            text="ETS2 runs as Administrator — buttons need Admin mode to bypass Windows UIPI.",
            bg="#381d26",
            fg=CORAL,
            font=("Segoe UI", 8, "bold"),
            anchor="w",
        )
        self.admin_banner_msg.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(0, 8))
        FlatButton(
            self.admin_banner,
            text="Restart as Admin",
            command=self._on_restart_as_admin,
            bg_color=CORAL,
            fg_color=CORAL_INK,
            hover_color="#ff92a7",
            parent_bg="#381d26",
            width=120,
            height=28,
            radius=9,
            font=("Segoe UI", 8, "bold"),
        ).pack(side=tk.RIGHT)
        self._admin_banner_anchor = pills_row
        if self._ets2_needs_admin:
            self._show_admin_banner()

        # ---- Connection Addresses Card ----
        conn_card = tk.Frame(outer, bg=PANEL, padx=12, pady=10)
        conn_card.pack(fill=tk.X, pady=(0, 10))

        conn_head = tk.Frame(conn_card, bg=PANEL)
        conn_head.pack(fill=tk.X, pady=(0, 6))
        tk.Label(conn_head, text="Connect From Your Phone", bg=PANEL, fg=TEXT, font=FONT_SECTION).pack(side=tk.LEFT)
        FlatButton(
            conn_head,
            text="Refresh",
            command=self._refresh_interfaces,
            bg_color=KEY,
            fg_color=TEXT_DIM,
            hover_color=KEY_HOVER,
            parent_bg=PANEL,
            width=66,
            height=24,
            radius=8,
            font=("Segoe UI", 8, "bold"),
        ).pack(side=tk.RIGHT)

        self.addr_container = tk.Frame(conn_card, bg=PANEL)
        self.addr_container.pack(fill=tk.X)

        # ---- Quick Setup Actions ----
        actions_row = tk.Frame(outer, bg=BG)
        actions_row.pack(fill=tk.X, pady=(0, 10))
        actions_row.columnconfigure((0, 1, 2), weight=1, uniform="act")

        FlatButton(
            actions_row,
            text="Setup USB (ADB)",
            command=self._on_usb_adb,
            bg_color=SKY,
            fg_color=SKY_INK,
            hover_color="#94d8fb",
            parent_bg=BG,
            height=34,
            radius=12,
        ).grid(row=0, column=0, sticky="ew", padx=(0, 4))

        FlatButton(
            actions_row,
            text="Allow Firewall",
            command=self._on_firewall,
            bg_color=AMBER,
            fg_color=AMBER_INK,
            hover_color="#ffde8a",
            parent_bg=BG,
            height=34,
            radius=12,
        ).grid(row=0, column=1, sticky="ew", padx=4)

        FlatButton(
            actions_row,
            text="Telemetry Plugin",
            command=self._on_telemetry_plugin,
            bg_color=LAVENDER,
            fg_color=LAVENDER_INK,
            hover_color="#cbbdfb",
            parent_bg=BG,
            height=34,
            radius=12,
        ).grid(row=0, column=2, sticky="ew", padx=(4, 0))

        # ---- Live Monitor Card ----
        mon_card = tk.Frame(outer, bg=PANEL, padx=12, pady=10)
        mon_card.pack(fill=tk.X, pady=(0, 10))

        mon_head = tk.Frame(mon_card, bg=PANEL)
        mon_head.pack(fill=tk.X, pady=(0, 6))
        tk.Label(mon_head, text="Live Input Monitor", bg=PANEL, fg=TEXT, font=FONT_SECTION).pack(side=tk.LEFT)
        self.lbl_telem_summary = tk.Label(mon_head, text="Waiting for ETS2…", bg=PANEL, fg=TEXT_DIM, font=FONT_MONO)
        self.lbl_telem_summary.pack(side=tk.RIGHT)

        self.mon_canvas = tk.Canvas(mon_card, height=62, bg=PANEL, highlightthickness=0, bd=0)
        self.mon_canvas.pack(fill=tk.X)

        self.lbl_last_key = tk.Label(
            mon_card,
            text="KEY: —",
            bg=PANEL,
            fg=TEXT_DIM,
            font=FONT_MONO,
            anchor="w",
        )
        self.lbl_last_key.pack(fill=tk.X, pady=(4, 0))

        # ---- Compact Settings Card ----
        cfg_card = tk.Frame(outer, bg=PANEL, padx=12, pady=10)
        cfg_card.pack(fill=tk.X, pady=(0, 10))

        tk.Label(cfg_card, text="Bridge Settings", bg=PANEL, fg=TEXT, font=FONT_SECTION).pack(anchor="w", pady=(0, 6))

        cfg_grid = tk.Frame(cfg_card, bg=PANEL)
        cfg_grid.pack(fill=tk.X)

        tk.Label(cfg_grid, text="Port", bg=PANEL, fg=TEXT_DIM, font=FONT_MAIN).grid(row=0, column=0, sticky="w", padx=(0, 6))
        self.var_port = tk.StringVar(value=str(self.settings.port))
        tk.Entry(cfg_grid, textvariable=self.var_port, width=7, bg=WELL, fg=TEXT, insertbackground=TEXT, relief=tk.FLAT, font=FONT_MONO).grid(row=0, column=1, sticky="w", padx=(0, 14), ipady=3)

        tk.Label(cfg_grid, text="Steer Smooth", bg=PANEL, fg=TEXT_DIM, font=FONT_MAIN).grid(row=0, column=2, sticky="w", padx=(0, 6))
        self.var_smooth = tk.StringVar(value=str(int(self.settings.steer_smoothing_rate)))
        tk.Entry(cfg_grid, textvariable=self.var_smooth, width=5, bg=WELL, fg=TEXT, insertbackground=TEXT, relief=tk.FLAT, font=FONT_MONO).grid(row=0, column=3, sticky="w", padx=(0, 14), ipady=3)

        tk.Label(cfg_grid, text="Watchdog (ms)", bg=PANEL, fg=TEXT_DIM, font=FONT_MAIN).grid(row=0, column=4, sticky="w", padx=(0, 6))
        self.var_watchdog = tk.StringVar(value=str(self.settings.watchdog_ms))
        tk.Entry(cfg_grid, textvariable=self.var_watchdog, width=6, bg=WELL, fg=TEXT, insertbackground=TEXT, relief=tk.FLAT, font=FONT_MONO).grid(row=0, column=5, sticky="w", ipady=3)

        checks = tk.Frame(cfg_card, bg=PANEL)
        checks.pack(fill=tk.X, pady=(8, 0))

        self.var_autostart = tk.BooleanVar(value=self.settings.auto_start)
        self.var_telem = tk.BooleanVar(value=self.settings.enable_telemetry)
        self.var_dryrun = tk.BooleanVar(value=self.settings.dry_run)
        self.var_tray = tk.BooleanVar(value=self.settings.minimize_to_tray)

        cb_kw = dict(bg=PANEL, fg=TEXT_DIM, selectcolor=WELL, activebackground=PANEL, activeforeground=TEXT, highlightthickness=0, bd=0, font=FONT_MAIN)
        tk.Checkbutton(checks, text="Auto-start", variable=self.var_autostart, command=self._save_ui_settings, **cb_kw).pack(side=tk.LEFT, padx=(0, 10))
        tk.Checkbutton(checks, text="ETS2 Telemetry", variable=self.var_telem, command=self._save_ui_settings, **cb_kw).pack(side=tk.LEFT, padx=(0, 10))
        tk.Checkbutton(checks, text="Dry-run", variable=self.var_dryrun, command=self._save_ui_settings, **cb_kw).pack(side=tk.LEFT, padx=(0, 10))
        tk.Checkbutton(checks, text="Close to tray", variable=self.var_tray, command=self._save_ui_settings, **cb_kw).pack(side=tk.LEFT)

        # ---- Feedback / Log Footer ----
        footer = tk.Frame(outer, bg=BG)
        footer.pack(fill=tk.X, pady=(0, 4))

        self.lbl_toast = tk.Label(footer, text="Ready.", bg=BG, fg=TEXT_DIM, font=FONT_MAIN)
        self.lbl_toast.pack(side=tk.LEFT)

        self.btn_log_toggle = FlatButton(
            footer,
            text="Show Log",
            command=self._toggle_log,
            bg_color=KEY,
            fg_color=TEXT_DIM,
            hover_color=KEY_HOVER,
            parent_bg=BG,
            width=80,
            height=24,
            radius=8,
            font=("Segoe UI", 8, "bold"),
        )
        self.btn_log_toggle.pack(side=tk.RIGHT)

        self.log_frame = tk.Frame(outer, bg=WELL, padx=8, pady=6)
        self.log_text = tk.Text(
            self.log_frame,
            height=7,
            bg=WELL,
            fg=TEXT_DIM,
            font=("Consolas", 8),
            relief=tk.FLAT,
            bd=0,
            highlightthickness=0,
            wrap=tk.WORD,
            state=tk.DISABLED,
        )
        self.log_text.pack(fill=tk.BOTH, expand=True)

    def _refresh_interfaces(self) -> None:
        for child in self.addr_container.winfo_children():
            child.destroy()

        port = self._read_port()
        ifaces = list_connection_interfaces()
        rows: list[tuple[str, str, str]] = []

        kind_labels = {
            "wifi": ("WI-FI", MINT),
            "ethernet": ("LAN", SKY),
            "usb_tether": ("USB TETHER", PEACH),
        }
        for info in ifaces:
            if info.kind in kind_labels:
                label, color = kind_labels[info.kind]
                rows.append((label, f"{info.ip}:{port}", color))

        rows.append(("USB ADB", f"127.0.0.1:{port}", LAVENDER))

        for label, addr, color in rows[:4]:
            row = tk.Frame(self.addr_container, bg=WELL, padx=8, pady=5)
            row.pack(fill=tk.X, pady=2)
            tk.Label(row, text=label, bg=WELL, fg=color, font=("Segoe UI", 8, "bold"), width=11, anchor="w").pack(side=tk.LEFT)
            tk.Label(row, text=addr, bg=WELL, fg=TEXT, font=FONT_MONO, anchor="w").pack(side=tk.LEFT, fill=tk.X, expand=True)
            ip_only = addr.split(":")[0]
            FlatButton(
                row,
                text="Copy",
                command=lambda v=ip_only: self._copy_text(v),
                bg_color=KEY,
                fg_color=TEXT,
                hover_color=KEY_HOVER,
                parent_bg=WELL,
                width=52,
                height=22,
                radius=7,
                font=("Segoe UI", 8, "bold"),
            ).pack(side=tk.RIGHT)

    def _copy_text(self, value: str) -> None:
        self.root.clipboard_clear()
        self.root.clipboard_append(value)
        self._set_toast(f"Copied {value} to clipboard", MINT)

    def _set_toast(self, text: str, color: str = TEXT_DIM) -> None:
        self.lbl_toast.configure(text=text, fg=color)

    def _read_port(self) -> int:
        try:
            p = int(self.var_port.get().strip())
            return max(1024, min(65535, p))
        except ValueError:
            return self.settings.port

    def _save_ui_settings(self) -> DesktopSettings:
        port = self._read_port()
        try:
            smooth = max(0.0, min(100.0, float(self.var_smooth.get().strip())))
        except ValueError:
            smooth = self.settings.steer_smoothing_rate
        try:
            wd = max(0, min(10000, int(self.var_watchdog.get().strip())))
        except ValueError:
            wd = self.settings.watchdog_ms

        self.settings = DesktopSettings(
            port=port,
            watchdog_ms=wd,
            steer_smoothing_rate=smooth,
            pedal_smoothing_rate=self.settings.pedal_smoothing_rate,
            dry_run=bool(self.var_dryrun.get()),
            allow_dry_run=True,
            enable_telemetry=bool(self.var_telem.get()),
            enable_discovery=True,
            auto_start=bool(self.var_autostart.get()),
            minimize_to_tray=bool(self.var_tray.get()),
        )
        save_settings(self.settings)
        return self.settings

    def _start_bridge(self) -> None:
        settings = self._save_ui_settings()
        self.runner.start(settings)
        self._set_toast("Starting bridge…", AMBER)

    def _stop_bridge(self) -> None:
        threading.Thread(target=self.runner.stop, daemon=True).start()
        self._set_toast("Stopping bridge…", TEXT_DIM)

    def _toggle_bridge(self) -> None:
        if self.runner.is_running():
            self._stop_bridge()
        else:
            self._start_bridge()

    def _on_usb_adb(self) -> None:
        port = self._read_port()
        self._set_toast("Setting up USB ADB reverse…", SKY)

        def work() -> None:
            results = run_usb_adb_setup(port)
            if not results:
                msg = "No Android device found. Enable USB Debugging & plug in cable."
                color = AMBER
            elif any(r.ok for r in results):
                ok = [r.serial for r in results if r.ok]
                msg = f"USB ADB ready ({', '.join(ok)}) → use 127.0.0.1:{port}"
                color = MINT
            else:
                msg = results[0].message
                color = CORAL
            self.runner.append_log(msg)
            self.root.after(0, lambda: self._set_toast(msg, color))

        threading.Thread(target=work, daemon=True).start()

    def _show_admin_banner(self) -> None:
        if self._admin_banner_shown:
            return
        self._admin_banner_shown = True
        self.admin_banner.pack(fill=tk.X, pady=(0, 10), after=self._admin_banner_anchor)
        self.root.geometry("560x668")

    def _on_restart_as_admin(self) -> None:
        if self._quitting:
            return
        self._quitting = True
        try:
            if self._tray_icon is not None:
                self._tray_icon.stop()
        except Exception:
            pass
        self.runner.stop(timeout=2.5)
        if sys.platform == "win32" and self._mutex_handle:
            try:
                ctypes.windll.kernel32.CloseHandle(self._mutex_handle)
            except Exception:
                pass
            self._mutex_handle = 0
        ok = relaunch_as_admin()
        if not ok:
            self._quitting = False
            self._mutex_handle = _acquire_single_instance() or 0
            self._start_bridge()
            self._set_toast("UAC elevation was cancelled — bridge restarted normally.", AMBER)
            return
        try:
            self.root.destroy()
        except Exception:
            pass

    def _on_firewall(self) -> None:
        port = self._read_port()
        ok, msg = open_firewall_elevation(port)
        self.runner.append_log(msg)
        self._set_toast(msg, MINT if ok else AMBER)

    def _on_telemetry_plugin(self) -> None:
        ets2_dir = find_ets2_install_dir()
        if is_telemetry_plugin_installed(ets2_dir):
            self._set_toast("scs-telemetry.dll is already installed!", MINT)
            messagebox.showinfo(
                "Telemetry Plugin",
                f"scs-telemetry.dll is already installed in:\n{ets2_dir}\\bin\\win_x64\\plugins\\",
                parent=self.root,
            )
            return

        choice = messagebox.askyesnocancel(
            "Install ETS2 Telemetry Plugin",
            "Live speed, fuel, RPM, gear & auto-synced blinkers use the free scs-telemetry.dll plugin.\n\n"
            "• Click YES to browse and install a downloaded scs-telemetry.dll\n"
            "• Click NO to open the official GitHub releases page\n"
            "• Click CANCEL to close",
            parent=self.root,
        )
        if choice is True:
            dll = filedialog.askopenfilename(
                title="Select scs-telemetry.dll",
                filetypes=[("ETS2 Telemetry DLL", "scs-telemetry.dll *.dll")],
                parent=self.root,
            )
            if dll:
                ok, msg = install_telemetry_dll(dll, ets2_dir)
                if ok:
                    self._plugin_installed = True
                self.runner.append_log(msg)
                self._set_toast(msg, MINT if ok else CORAL)
        elif choice is False:
            open_telemetry_download_page()

    def _toggle_log(self) -> None:
        self._log_visible = not self._log_visible
        if self._log_visible:
            self.log_frame.pack(fill=tk.BOTH, expand=True)
            self.btn_log_toggle.configure_style(text="Hide Log")
            self.root.geometry("560x730")
        else:
            self.log_frame.pack_forget()
            self.btn_log_toggle.configure_style(text="Show Log")
            self.root.geometry("560x620")

    def _draw_monitor(self, steer: float, gas: float, brake: float, clutch: float) -> None:
        c = self.mon_canvas
        c.delete("all")
        w = max(200, c.winfo_width())

        # Row 1: Steering centered bar
        bar_x1, bar_x2 = 64, w - 48
        mid = (bar_x1 + bar_x2) / 2
        half = (bar_x2 - bar_x1) / 2
        c.create_text(0, 10, text="STEER", fill=TEXT_DIM, font=("Segoe UI", 8, "bold"), anchor="w")
        _rounded_rect(c, bar_x1, 4, bar_x2, 16, 6, fill=WELL, outline="")
        if steer < -0.005:
            _rounded_rect(c, mid + steer * half, 4, mid, 16, 5, fill=SKY, outline="")
        elif steer > 0.005:
            _rounded_rect(c, mid, 4, mid + steer * half, 16, 5, fill=SKY, outline="")
        c.create_rectangle(mid - 1, 2, mid + 1, 18, fill=TEXT, outline="")
        c.create_text(w, 10, text=f"{int(round(steer * 100)):+d}%", fill=TEXT, font=FONT_MONO, anchor="e")

        # Row 2: Pedals (Brake / Gas / Clutch)
        pedals = [("BRK", brake, CORAL), ("GAS", gas, MINT), ("CLT", clutch, AMBER)]
        seg_w = (w - 16) / 3
        y1, y2 = 34, 48
        for i, (lbl, val, color) in enumerate(pedals):
            x1 = i * (seg_w + 8)
            x2 = x1 + seg_w
            c.create_text(x1, 26, text=lbl, fill=TEXT_DIM, font=("Segoe UI", 7, "bold"), anchor="w")
            c.create_text(x2, 26, text=f"{int(round(val * 100))}%", fill=color, font=("Consolas", 8), anchor="e")
            _rounded_rect(c, x1, y1, x2, y2, 6, fill=WELL, outline="")
            if val > 0.01:
                fill_x2 = x1 + max(10, (x2 - x1) * min(1.0, val))
                _rounded_rect(c, x1, y1, fill_x2, y2, 6, fill=color, outline="")

    def _tick_ui(self) -> None:
        if self._quitting:
            return

        snap = self.runner.get_snapshot(self.settings.port)

        if snap.running:
            self.power_btn.configure_style(text="Stop Bridge", bg_color=CORAL, fg_color=CORAL_INK, hover_color="#ff92a7")
            self.pill_bridge.set(f":{snap.port}", MINT)
        elif snap.starting:
            self.power_btn.configure_style(text="Starting…", bg_color=AMBER, fg_color=AMBER_INK, hover_color="#ffde8a")
            self.pill_bridge.set("STARTING", AMBER)
        else:
            self.power_btn.configure_style(text="Start Bridge", bg_color=MINT, fg_color=MINT_INK, hover_color="#70ebb8")
            self.pill_bridge.set("STOPPED", CORAL)

        if snap.phone_connected:
            self.pill_phone.set("CONNECTED", MINT)
        elif snap.running:
            self.pill_phone.set("WAITING", AMBER)
        else:
            self.pill_phone.set("OFFLINE", TEXT_DIM)

        if not snap.running:
            self.pill_pad.set("IDLE", TEXT_DIM)
        elif snap.dry_run or not snap.gamepad_ready:
            self.pill_pad.set("DRY-RUN", AMBER)
        else:
            self.pill_pad.set("ViGEmBus OK", MINT)

        if snap.telemetry_active:
            self.pill_telem.set("LIVE", MINT)
            self.lbl_telem_summary.configure(
                text=f"{int(round(snap.speed_kmh))} km/h  •  G:{snap.gear_label}  •  Fuel {int(round(snap.fuel_pct))}%",
                fg=MINT,
            )
        elif not self.settings.enable_telemetry:
            self.pill_telem.set("DISABLED", TEXT_DIM)
            self.lbl_telem_summary.configure(text="Telemetry disabled", fg=TEXT_DIM)
        elif self._plugin_installed:
            self.pill_telem.set("READY", SKY)
            self.lbl_telem_summary.configure(text="Launch ETS2 for live gauges", fg=TEXT_DIM)
        else:
            self.pill_telem.set("NO DLL", PEACH)
            self.lbl_telem_summary.configure(text="Plugin not installed", fg=TEXT_DIM)

        self._draw_monitor(snap.steer, snap.gas, snap.brake, snap.clutch)

        if snap.keyboard_blocked and not self._is_admin:
            self._show_admin_banner()
            self.lbl_last_key.configure(
                text=f"KEY BLOCKED (UIPI): {snap.last_button_label or '—'} — Restart as Admin",
                fg=CORAL,
            )
        elif snap.last_button_label:
            self.lbl_last_key.configure(
                text=f"KEY ({snap.keyboard_backend}): {snap.last_button_label}",
                fg=SKY,
            )
        elif self._is_admin:
            self.lbl_last_key.configure(
                text=f"KEY ({snap.keyboard_backend}): ready (Admin OK)",
                fg=MINT,
            )
        else:
            self.lbl_last_key.configure(
                text=f"KEY ({snap.keyboard_backend}): waiting for button press",
                fg=TEXT_DIM,
            )

        if snap.last_error and not snap.running and not snap.starting:
            self._set_toast(snap.last_error, CORAL)

        if self._log_visible:
            logs = self.runner.get_logs()
            if len(logs) != self._last_log_count:
                self._last_log_count = len(logs)
                self.log_text.configure(state=tk.NORMAL)
                self.log_text.delete("1.0", tk.END)
                self.log_text.insert(tk.END, "\n".join(logs[-120:]))
                self.log_text.see(tk.END)
                self.log_text.configure(state=tk.DISABLED)

        self.root.after(80, self._tick_ui)

    def _setup_tray(self) -> None:
        if pystray is None:
            return
        png_path = _resource_path("assets/icon-512.png")
        if not png_path.exists():
            return
        try:
            tray_img = Image.open(png_path).convert("RGBA").resize((64, 64), Image.Resampling.LANCZOS)
            menu = pystray.Menu(
                pystray.MenuItem("Open CabWheel Controller", lambda: self.root.after(0, self._restore_window), default=True),
                pystray.MenuItem("Start / Stop Bridge", lambda: self.root.after(0, self._toggle_bridge)),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Quit", lambda: self.root.after(0, self._quit_app)),
            )
            self._tray_icon = pystray.Icon("ETS2WheelBridge", tray_img, "CabWheel Controller", menu)
            threading.Thread(target=self._tray_icon.run, daemon=True).start()
        except Exception:
            self._tray_icon = None

    def _restore_window(self) -> None:
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

    def _on_close(self) -> None:
        if self.settings.minimize_to_tray and self._tray_icon is not None and not self._quitting:
            self.root.withdraw()
            return
        self._quit_app()

    def _quit_app(self) -> None:
        if self._quitting:
            return
        self._quitting = True
        try:
            if self._tray_icon is not None:
                self._tray_icon.stop()
        except Exception:
            pass
        self.runner.stop(timeout=2.5)
        try:
            self.root.destroy()
        except Exception:
            pass

    def run(self) -> None:
        self.root.mainloop()


_SINGLE_INSTANCE_MUTEX = "Local\\ETS2WheelBridge_SingleInstance"
_ERROR_ALREADY_EXISTS = 183


def _acquire_single_instance() -> int | None:
    """Acquire a Windows named mutex so duplicate bridge processes never stack up.

    Returns the mutex handle when this is the sole instance, or ``None`` if
    another instance is already running (after attempting to focus it).
    """
    if sys.platform != "win32":
        return 0
    kernel32 = ctypes.windll.kernel32
    user32 = ctypes.windll.user32
    handle = kernel32.CreateMutexW(None, False, _SINGLE_INSTANCE_MUTEX)
    if not handle:
        return 0
    if kernel32.GetLastError() == _ERROR_ALREADY_EXISTS:
        try:
            kernel32.CloseHandle(handle)
        except Exception:
            pass
        try:
            hwnd = user32.FindWindowW(None, "CabWheel Controller")
            if hwnd:
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                user32.ShowWindow(hwnd, 5)  # SW_SHOW
                user32.SetForegroundWindow(hwnd)
        except Exception:
            pass
        return None
    return int(handle)


def main() -> None:
    mutex_handle = _acquire_single_instance()
    if mutex_handle is None:
        return
    app: ETS2DesktopApp | None = None
    try:
        app = ETS2DesktopApp(mutex_handle=mutex_handle)
        app.run()
    finally:
        handle = app._mutex_handle if app is not None else mutex_handle
        if sys.platform == "win32" and handle:
            try:
                ctypes.windll.kernel32.CloseHandle(handle)
            except Exception:
                pass


if __name__ == "__main__":
    main()
