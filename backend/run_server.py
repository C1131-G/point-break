"""Start the unchanged archery analysis API for the desktop application."""

import os
from multiprocessing import freeze_support

import uvicorn


if __name__ == "__main__":
    freeze_support()
    uvicorn.run(
        "server.main:app",
        host="127.0.0.1",
        port=int(os.environ.get("ARCHERY_BACKEND_PORT", "8001")),
        log_level="warning",
    )
