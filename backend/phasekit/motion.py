"""Pixel-level motion energy around the hands (no learning, one video pass).

The string leaves the fingers in < 20 ms, so release shows up as a one-frame
burst of pixel change around the draw hand (hand recoil + string/arrow
motion), sharper than any pose-landmark velocity. The same channel around
both hands captures fine manipulation during nocking and hooking that pose
landmarks smooth away.
"""
import cv2
import numpy as np

from .fsutil import video_capture
from .pose import tiles


def hand_motion_energy(path, rig, poses, draw="R", patch=0.09, views=None, progress=None):
    """Return dict view -> (T, 3) mean |frame diff| in patches around [draw wrist, bow wrist] and over
    the whole tile. The whole-tile term captures camera-wide changes (codec keyframes, lighting
    flicker) that fuse_energy subtracts from the hand patches.

    patch: half-size of the square patch as a fraction of tile width.
    """
    dw, bw = (16, 15) if draw == "R" else (15, 16)
    views = views or [v.name for v in rig.views]
    n = min(len(a) for a in poses.values())
    out = {v: np.full((n, 3), np.nan, np.float32) for v in views}
    prev = {}
    cap = video_capture(path)
    i = 0
    while i < n:
        ok, frame = cap.read()
        if not ok:
            break
        for v, tile in tiles(frame, rig):
            if v.name not in views:
                continue
            g = cv2.cvtColor(cv2.resize(tile, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            g = cv2.GaussianBlur(g, (5, 5), 0).astype(np.float32)
            g *= 128.0 / max(float(g.mean()), 1.0)  # gain-normalise: mains flicker changes brightness, not position
            if v.name in prev:
                diff = np.abs(g - prev[v.name])
                h, w = g.shape
                out[v.name][i, 2] = diff.mean()
                r = int(patch * w)
                for k, j in enumerate((dw, bw)):
                    x, y = poses[v.name][i, j, :2] * 0.5
                    if np.isfinite(x):
                        x, y = int(np.clip(x, r, w - r)), int(np.clip(y, r, h - r))
                        out[v.name][i, k] = diff[y - r:y + r, x - r:x + r].mean()
            prev[v.name] = g
        i += 1
        if progress and i % 50 == 0:
            progress(i / n)
    cap.release()
    return out


def fuse_energy(E, views=None):
    """Median across views of each view's energy scaled by its own robust baseline."""
    Z = []
    for k, a in E.items():
        if views and k not in views:
            continue
        if a.shape[1] > 2:  # remove camera-wide change (codec keyframes, flicker)
            a = a[:, :2] - a[:, 2:3]
        med = np.nanmedian(a, 0)
        mad = np.nanmedian(np.abs(a - med), 0) * 1.4826 + 1e-6
        Z.append((a - med) / mad)
    Z = np.stack(Z)
    with np.errstate(all="ignore"):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            Z = np.nanmedian(Z, 0)
    return Z[:, 0], Z[:, 1]  # draw-hand, bow-hand energy (robust z)
