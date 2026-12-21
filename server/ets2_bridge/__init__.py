"""ETS2 Phone Controller Windows PC bridge package."""

from .config import BridgeConfig
from .server import ETS2BridgeServer

__version__ = "1.0.0"
__all__ = ["BridgeConfig", "ETS2BridgeServer", "__version__"]
