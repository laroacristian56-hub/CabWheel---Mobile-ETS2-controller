"""Unit tests for offline networking helpers, ADB parsing, and UDP discovery."""

from __future__ import annotations

import asyncio
import json
import socket

from ets2_bridge.network import (
    DISCOVER_TOKEN,
    DiscoveryResponder,
    InterfaceInfo,
    classify_interface,
    parse_adb_devices,
    parse_windows_ipconfig,
)

SAMPLE_IPCONFIG = """
Windows IP Configuration


Ethernet adapter Ethernet 2:

   Media State . . . . . . . . . . . : Media disconnected
   Connection-specific DNS Suffix  . :

Ethernet adapter Remote NDIS Compatible Device:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address . . . . . : fe80::1234:5678%9
   IPv4 Address. . . . . . . . . . . : 192.168.42.15(Preferred)
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 192.168.42.129

Wireless LAN adapter Wi-Fi:

   Connection-specific DNS Suffix  . : home.local
   IPv4 Address. . . . . . . . . . . : 192.168.1.50(Preferred)
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 192.168.1.1

Ethernet adapter vEthernet (WSL (Hyper-V firewall)):

   IPv4 Address. . . . . . . . . . . : 172.24.16.1(Preferred)

Ethernet adapter Bluetooth Network Connection:

   IPv4 Address. . . . . . . . . . . : 169.254.10.20(Preferred)
"""


def test_parse_windows_ipconfig() -> None:
    ifaces = parse_windows_ipconfig(SAMPLE_IPCONFIG)
    assert InterfaceInfo(
        name="Remote NDIS Compatible Device", ip="192.168.42.15", kind="usb_tether"
    ) in ifaces
    assert InterfaceInfo(name="Wi-Fi", ip="192.168.1.50", kind="wifi") in ifaces
    assert InterfaceInfo(
        name="vEthernet (WSL (Hyper-V firewall))", ip="172.24.16.1", kind="virtual"
    ) in ifaces
    # Link-local APIPA address should be excluded.
    assert all(not i.ip.startswith("169.254.") for i in ifaces)


def test_classify_interface_variants() -> None:
    assert classify_interface("Wi-Fi", "192.168.1.10") == "wifi"
    assert classify_interface("USB Ethernet", "192.168.10.2") == "usb_tether"
    assert classify_interface("Local Area Connection", "192.168.42.8") == "usb_tether"
    assert classify_interface("Ethernet", "10.0.0.5") == "ethernet"
    assert classify_interface("vEthernet (Default Switch)", "172.20.0.1") == "virtual"
    assert classify_interface("Loopback Pseudo-Interface 1", "127.0.0.1") == "loopback"


def test_parse_adb_devices() -> None:
    output = """* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
emulator-5554\tdevice
ABC123456\tunauthorized
XYZ789\toffline
"""
    assert parse_adb_devices(output) == [
        ("emulator-5554", "device"),
        ("ABC123456", "unauthorized"),
        ("XYZ789", "offline"),
    ]


def test_udp_discovery_responder() -> None:
    async def run() -> None:
        responder = DiscoveryResponder(ws_port=8765, discovery_port=0, host="127.0.0.1")
        started = await responder.start()
        assert started is True
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.settimeout(2.0)
            try:
                sock.sendto(DISCOVER_TOKEN, ("127.0.0.1", responder.port))
                data, _ = await asyncio.to_thread(sock.recvfrom, 1024)
            finally:
                sock.close()

            payload = json.loads(data.decode("utf-8"))
            assert payload == {
                "service": "ets2-wheel",
                "port": 8765,
                "version": "1.0.0",
            }
        finally:
            responder.stop()

    asyncio.run(run())
