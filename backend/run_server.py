"""Start the unchanged archery analysis API for the desktop application."""

import os
import sys
from multiprocessing import freeze_support

import uvicorn


def _utf8_streams():
    """Log text (step names, arrows such as "→") must never crash a job.

    Windows gives a frozen console app cp1252 streams; when Electron discards
    output they are still encoded. Force UTF-8 and replace anything unencodable.
    """
    for name in ("stdout", "stderr"):
        stream = getattr(sys, name)
        if stream is None:
            setattr(sys, name, open(os.devnull, "w", encoding="utf-8"))
        elif hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


if __name__ == "__main__":
    freeze_support()
    _utf8_streams()
    uvicorn.run(
        "server.main:app",
        host="127.0.0.1",
        port=int(os.environ.get("ARCHERY_BACKEND_PORT", "8001")),
        log_level="warning",
    )
