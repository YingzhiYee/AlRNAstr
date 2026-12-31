"""Select a server explicitly. A missing frozen package must fail startup."""

import os

if os.getenv("RNA_FROZEN_URL") or os.getenv("RNA_FROZEN_DIR"):
    from .frozen import app
else:
    from .main import app

__all__ = ["app"]
