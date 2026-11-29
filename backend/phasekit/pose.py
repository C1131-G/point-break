"""Per-view 2D pose extraction from a multi-camera mosaic video.

Each tile is cropped to the archer ROI (keeps operators/bystanders out) and
fed to its own MediaPipe Pose tracker. Landmarks are stored in tile pixel
coordinates so every view is independent of mosaic resolution.

Views are processed in parallel worker processes (one tracker per view);
pose inference, not decoding, is the bottleneck on CPU.
"""
import os
import multiprocessing as mp_proc

import cv2
import numpy as np

from .config import Rig
from .fsutil import video_capture

N_LM = 33


def video_info(path):
    cap = video_capture(path)
    info = dict(fps=cap.get(cv2.CAP_PROP_FPS), n=int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
                w=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), h=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))
    cap.release()
    return info


def tiles(frame, rig: Rig):
    """Yield (view, tile_image) for each view of the mosaic."""
    h, w = frame.shape[:2]
    th, tw = h // rig.rows, w // rig.cols
    for v in rig.views:
        r, c = v.origin
        yield v, frame[r * th:(r + 1) * th, c * tw:(c + 1) * tw]


def _roi_key(rig):
    return np.array([[*v.origin, *v.roi] for v in rig.views], np.float32)


def _track_view(args):
    """Worker: run one MediaPipe Pose tracker over one view of the whole video."""
    path, rig, vi, n, counter = args
    import mediapipe as mp
    v = rig.views[vi]
    tracker = mp.solutions.pose.Pose(static_image_mode=False, model_complexity=2, smooth_landmarks=True,
                                     min_detection_confidence=0.5, min_tracking_confidence=0.5)
    out = np.full((n, N_LM, 4), np.nan, np.float32)
    cap = video_capture(path)
    th = tw = None
    for i in range(n):
        ok, frame = cap.read()
        if not ok:
            break
        if th is None:
            th, tw = frame.shape[0] // rig.rows, frame.shape[1] // rig.cols
            x0, y0, x1, y1 = (int(v.roi[0] * tw), int(v.roi[1] * th), int(v.roi[2] * tw), int(v.roi[3] * th))
            s = rig.pose_width / (x1 - x0)
        r, c = v.origin
        crop = frame[r * th + y0:r * th + y1, c * tw + x0:c * tw + x1]
        small = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        res = tracker.process(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
        if res.pose_landmarks:
            out[i] = [(x0 + p.x * crop.shape[1], y0 + p.y * crop.shape[0], p.z, p.visibility)
                      for p in res.pose_landmarks.landmark]
        if counter is not None:
            with counter.get_lock():
                counter.value += 1
    cap.release()
    tracker.close()
    return v.name, out


def extract(path, rig: Rig, cache=None, progress=None, workers=None):
    """Return dict view -> array (frames, 33, 4) of [x_px, y_px, z, visibility] in tile coords.

    progress: optional callable(fraction) polled while workers run.
    The cache is reused only if it was computed with the same tile ROIs.
    """
    key = _roi_key(rig)
    if cache and os.path.exists(cache):
        d = np.load(cache)
        if "_rois" in d.files and d["_rois"].shape == key.shape and np.allclose(d["_rois"], key, atol=1e-3):
            return {k: d[k] for k in d.files if not k.startswith("_")}

    n = video_info(path)["n"]
    ctx = mp_proc.get_context("spawn")
    counter = ctx.Value("l", 0)
    jobs = [(path, rig, vi, n, None) for vi in range(len(rig.views))]
    total = n * len(jobs)
    with ctx.Pool(workers or len(jobs), initializer=_init_counter, initargs=(counter,)) as pool:
        res = pool.map_async(_track_view_shared, jobs)
        while not res.ready():
            res.wait(2.0)
            if progress:
                progress(min(1.0, counter.value / total))
        out = dict(res.get())
    if cache:
        np.savez_compressed(cache, _rois=key, **out)
    return out


_COUNTER = None


def _init_counter(c):
    global _COUNTER
    _COUNTER = c


def _track_view_shared(args):
    return _track_view((*args[:4], _COUNTER))
