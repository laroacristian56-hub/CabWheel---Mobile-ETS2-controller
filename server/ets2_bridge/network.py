"""Offline-first local networking, ADB reverse setup, and LAN discovery."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import sys
from dataclasses import dataclass
from typing import Literal

logger = logging.getLogger(__name__)

InterfaceKind = Literal["wifi", "usb_tether", "ethernet", "virtual", "loopback"]

DISCOVER_TOKEN = b"ETS2_WHEEL_DISCOVER"
SERVICE_NAME = "ets2-wheel"
SERVICE_VERSION = "1.0.0"

_IPV4_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")
_KIND_ORDER: dict[InterfaceKind, int] = {
    "wifi": 0,
    "usb_tether": 1,
    "ethernet": 2,
    "virtual": 3,
    "loopback": 4,
}


@dataclass(frozen=True, slots=True)
class InterfaceInfo:
    """Discovered local IPv4 network interface."""

    name: str
    ip: str
    kind: InterfaceKind


@dataclass(frozen=True, slots=True)
class AdbResult:
    """Result of attempting ``adb reverse`` for a device or ADB check."""

    serial: str | None
    ok: bool
    message: str


def _is_valid_ipv4(ip: str) -> bool:
    try:
        socket.inet_pton(socket.AF_INET, ip)
        return True
    except OSError:
        return False


def classify_interface(name: str, ip: str) -> InterfaceKind:
    """Classify an IPv4 interface by adapter name and address."""
    lower = name.lower()

    if ip.startswith("127.") or "loopback" in lower:
        return "loopback"

    # Common virtual/tunnel adapters take precedence over "ethernet" / "wi-fi"
    # so Hyper-V/WSL/Docker/VPN bridges don't masquerade as physical LAN links.
    virtual_markers = (
        "vethernet",
        "hyper-v",
        "wsl",
        "vmware",
        "virtualbox",
        "vbox",
        "docker",
        "tailscale",
        "zerotier",
        "wireguard",
        "npcap",
        "tap-",
        "tun",
        "bluetooth",
        "teredo",
        "isatap",
    )
    if any(marker in lower for marker in virtual_markers):
        return "virtual"

    usb_markers = (
        "rndis",
        "usb",
        "tether",
        "remote ndis",
        "android",
        "iphone",
        "apple mobile device",
        "mobile hotspot",
        "usbmux",
    )
    if (
        any(marker in lower for marker in usb_markers)
        or ip.startswith("192.168.42.")
        or ip.startswith("192.168.43.")
        or ip.startswith("172.20.10.")
    ):
        return "usb_tether"

    wifi_markers = ("wi-fi", "wifi", "wlan", "wireless", "802.11")
    if any(marker in lower for marker in wifi_markers):
        return "wifi"

    return "ethernet"


def parse_windows_ipconfig(output: str) -> list[InterfaceInfo]:
    """Parse IPv4 interfaces from Windows ``ipconfig`` output."""
    interfaces: list[InterfaceInfo] = []
    seen_ips: set[str] = set()
    current_name: str | None = None

    for raw_line in output.splitlines():
        if not raw_line.strip():
            continue

        # Adapter headers start at column 0 and end with ':'.
        if not raw_line[0].isspace() and raw_line.rstrip().endswith(":"):
            header = raw_line.rstrip().rstrip(":").strip()
            # Drop the generic "Ethernet adapter " / "Wireless LAN adapter " prefix
            # while keeping the meaningful adapter name.
            if header.lower().startswith("wireless lan adapter "):
                current_name = header[len("Wireless LAN adapter ") :].strip()
            elif header.lower().startswith("ethernet adapter "):
                current_name = header[len("Ethernet adapter ") :].strip()
            elif header.lower().startswith("unknown adapter "):
                current_name = header[len("Unknown adapter ") :].strip()
            else:
                current_name = header
            continue

        if current_name is None:
            continue

        line_lower = raw_line.lower()
        if "ipv4 address" not in line_lower and "ip address" not in line_lower:
            continue

        # Split on ':' to grab the value portion even with "(Preferred)".
        if ":" not in raw_line:
            continue
        value = raw_line.split(":", 1)[1]
        match = _IPV4_RE.search(value)
        if not match:
            continue

        ip = match.group(1)
        if not _is_valid_ipv4(ip):
            continue
        # Skip APIPA link-local addresses (unroutable offline stubs).
        if ip.startswith("169.254."):
            continue
        if ip in seen_ips:
            continue

        seen_ips.add(ip)
        interfaces.append(
            InterfaceInfo(
                name=current_name,
                ip=ip,
                kind=classify_interface(current_name, ip),
            )
        )

    return interfaces


def _socket_fallback_interfaces() -> list[InterfaceInfo]:
    """Enumerate local IPv4 addresses via hostname resolution (100% offline)."""
    interfaces: list[InterfaceInfo] = []
    seen_ips: set[str] = set()
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        return interfaces

    for info in infos:
        ip = info[4][0]
        if not isinstance(ip, str) or not _is_valid_ipv4(ip):
            continue
        if ip.startswith("169.254.") or ip in seen_ips:
            continue
        seen_ips.add(ip)
        kind = classify_interface("local", ip)
        interfaces.append(InterfaceInfo(name="Local Interface", ip=ip, kind=kind))

    return interfaces


def get_local_interfaces() -> list[InterfaceInfo]:
    """Return local IPv4 interfaces sorted for phone connectivity.

    Works 100% offline without attempting any outbound network traffic.
    """
    interfaces: list[InterfaceInfo] = []

    if sys.platform == "win32":
        try:
            proc = subprocess.run(
                ["ipconfig"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=5,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout:
                interfaces = parse_windows_ipconfig(proc.stdout)
        except (OSError, subprocess.SubprocessError) as exc:
            logger.debug("ipconfig enumeration failed: %s", exc)

    if not interfaces:
        interfaces = _socket_fallback_interfaces()
    else:
        seen = {iface.ip for iface in interfaces}
        for fallback in _socket_fallback_interfaces():
            if fallback.ip not in seen:
                interfaces.append(fallback)
                seen.add(fallback.ip)

    interfaces.sort(key=lambda info: (_KIND_ORDER.get(info.kind, 99), info.name.lower(), info.ip))
    return interfaces


def find_adb_executable() -> str | None:
    """Locate ``adb`` on PATH or in standard Windows install locations."""
    found = shutil.which("adb")
    if found:
        return found

    candidates = [
        r"C:\Android\platform-tools\adb.exe",
    ]
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        candidates.append(
            os.path.join(local_app_data, "Android", "Sdk", "platform-tools", "adb.exe")
        )

    for candidate in candidates:
        if os.path.isfile(candidate):
            return candidate
    return None


def parse_adb_devices(output: str) -> list[tuple[str, str]]:
    """Parse ``adb devices`` output into ``(serial, state)`` tuples."""
    devices: list[tuple[str, str]] = []
    for raw_line in output.splitlines():
        line = raw_line.strip()
        if not line or line.lower().startswith("list of devices"):
            continue
        if line.startswith("*"):
            continue
        parts = line.split()
        if len(parts) >= 2:
            devices.append((parts[0], parts[1]))
    return devices


def setup_adb_reverse(port: int) -> list[AdbResult]:
    """Configure ``adb reverse tcp:<port> tcp:<port>`` for connected Android devices.

    Never raises if ``adb`` is absent, times out, or no devices are attached.
    """
    adb = find_adb_executable()
    if adb is None:
        return [
            AdbResult(
                serial=None,
                ok=False,
                message=(
                    "adb not found on PATH or C:\\Android\\platform-tools\\adb.exe. "
                    "Install Android Platform Tools to use USB cable mode."
                ),
            )
        ]

    try:
        proc = subprocess.run(
            [adb, "devices"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return [AdbResult(serial=None, ok=False, message=f"Failed to run adb devices: {exc}")]

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip() or f"exit code {proc.returncode}"
        return [AdbResult(serial=None, ok=False, message=f"adb devices failed: {detail}")]

    devices = parse_adb_devices(proc.stdout)
    if not devices:
        return [
            AdbResult(
                serial=None,
                ok=False,
                message="No Android devices detected via ADB. Connect USB with USB debugging enabled.",
            )
        ]

    results: list[AdbResult] = []
    for serial, state in devices:
        if state != "device":
            results.append(
                AdbResult(
                    serial=serial,
                    ok=False,
                    message=f"Device {serial} is '{state}' (authorize USB debugging on phone).",
                )
            )
            continue

        try:
            rev = subprocess.run(
                [adb, "-s", serial, "reverse", f"tcp:{port}", f"tcp:{port}"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
                check=False,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            results.append(
                AdbResult(
                    serial=serial,
                    ok=False,
                    message=f"Failed to run adb reverse for {serial}: {exc}",
                )
            )
            continue

        if rev.returncode == 0:
            results.append(
                AdbResult(
                    serial=serial,
                    ok=True,
                    message=f"adb reverse tcp:{port} -> tcp:{port} active on {serial}",
                )
            )
        else:
            detail = (rev.stderr or rev.stdout).strip() or f"exit code {rev.returncode}"
            results.append(
                AdbResult(
                    serial=serial,
                    ok=False,
                    message=f"adb reverse failed for {serial}: {detail}",
                )
            )

    return results


class _DiscoveryProtocol(asyncio.DatagramProtocol):
    def __init__(self, ws_port: int, version: str = SERVICE_VERSION) -> None:
        self._payload = json.dumps(
            {
                "service": SERVICE_NAME,
                "port": ws_port,
                "version": version,
            }
        ).encode("utf-8")
        self._transport: asyncio.DatagramTransport | None = None

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self._transport = transport  # type: ignore[assignment]

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        if data.strip() == DISCOVER_TOKEN and self._transport is not None:
            logger.debug("Discovery probe from %s:%d", addr[0], addr[1])
            self._transport.sendto(self._payload, addr)


class DiscoveryResponder:
    """Lightweight offline UDP discovery responder for ETS2 Wheel clients."""

    def __init__(
        self,
        *,
        ws_port: int,
        discovery_port: int = 8766,
        host: str = "0.0.0.0",
        version: str = SERVICE_VERSION,
    ) -> None:
        self._ws_port = ws_port
        self._discovery_port = discovery_port
        self._host = host
        self._version = version
        self._transport: asyncio.DatagramTransport | None = None

    @property
    def running(self) -> bool:
        return self._transport is not None

    @property
    def port(self) -> int:
        if self._transport is not None:
            sockname = self._transport.get_extra_info("sockname")
            if sockname:
                return int(sockname[1])
        return self._discovery_port

    async def start(self) -> bool:
        """Start listening for UDP discovery probes.

        Returns ``True`` if bound successfully, ``False`` if unavailable.
        """
        if self._transport is not None:
            return True

        loop = asyncio.get_running_loop()
        try:
            transport, _ = await loop.create_datagram_endpoint(
                lambda: _DiscoveryProtocol(ws_port=self._ws_port, version=self._version),
                local_addr=(self._host, self._discovery_port),
                allow_broadcast=True,
                reuse_port=False,
            )
        except OSError as exc:
            logger.warning(
                "UDP discovery disabled: could not bind %s:%d (%s)",
                self._host,
                self._discovery_port,
                exc,
            )
            return False

        self._transport = transport
        logger.debug("UDP discovery responder listening on %s:%d", self._host, self.port)
        return True

    def stop(self) -> None:
        """Close the UDP discovery socket cleanly."""
        if self._transport is not None:
            self._transport.close()
            self._transport = None
