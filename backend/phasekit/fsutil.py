"""Windows-safe file helpers.

OpenCV's file APIs take narrow (ANSI) paths on Windows, so a path with
characters outside the system code page (for example a non-ASCII Windows
user name inside AppData) fails silently or raises. These helpers keep every
OpenCV path ASCII-safe and every text file UTF-8.
"""

import json
import os
import sys

import cv2
import numpy as np


def _short_path(path):
    """8.3 short form of an existing path on Windows, or the path unchanged."""
    if sys.platform != "win32":
        return path
    import ctypes
    from ctypes import wintypes

    get_short = ctypes.windll.kernel32.GetShortPathNameW
    get_short.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD]
    get_short.restype = wintypes.DWORD
    size = get_short(path, None, 0)
    if not size:
        return path
    buffer = ctypes.create_unicode_buffer(size)
    return buffer.value if get_short(path, buffer, size) else path


def cv_path(path):
    """A path OpenCV can open: unchanged when ASCII, else its short form.

    For a file that does not exist yet (a video being written), the folder is
    shortened and the file name is kept.
    """
    path = os.fspath(path)
    if path.isascii():
        return path
    path = os.path.abspath(path)
    if os.path.exists(path):
        return _short_path(path)
    folder, name = os.path.split(path)
    return os.path.join(_short_path(folder), name)


def video_capture(path):
    return cv2.VideoCapture(cv_path(path))


def imwrite(path, image, params=None):
    """cv2.imwrite that works for any Unicode path."""
    ok, data = cv2.imencode(os.path.splitext(path)[1] or ".png", image, params or [])
    if not ok:
        raise RuntimeError(f"Could not encode image for {os.path.basename(path)}")
    data.tofile(path)


def imread(path, flags=cv2.IMREAD_UNCHANGED):
    """cv2.imread that works for any Unicode path."""
    return cv2.imdecode(np.fromfile(path, dtype=np.uint8), flags)


def read_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
