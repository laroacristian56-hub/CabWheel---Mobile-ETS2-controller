"""Minimal entry point used by PyInstaller (no terminal window)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parent
SERVER_DIR = REPO_ROOT / "server"
for path in (REPO_ROOT, SERVER_DIR):
    if path.is_dir() and str(path) not in sys.path:
        sys.path.insert(0, str(path))

from desktop.app import main

if __name__ == "__main__":
    main()
