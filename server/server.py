#!/usr/bin/env python3
"""CLI entrypoint for the ETS2 Phone Controller Windows PC bridge."""

from __future__ import annotations

import sys
from pathlib import Path

# Ensure sibling package `ets2_bridge` is importable regardless of cwd.
_SERVER_DIR = Path(__file__).resolve().parent
if str(_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(_SERVER_DIR))

from ets2_bridge.server import cli_main  # noqa: E402


if __name__ == "__main__":
    raise SystemExit(cli_main())
