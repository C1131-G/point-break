"""Per-view 2D pose extraction from a multi-camera mosaic video.

Each tile is cropped to the archer ROI (keeps operators/bystanders out) and
fed to its own MediaPipe Pose tracker. Landmarks are stored in tile pixel
coordinates so every view is independent of mosaic resolution.

The video is decoded once: the calling process reads each mosaic frame, cuts
the archer ROI out of every view and hands the crops to tracker processes
through shared memory. Each tracker process owns one or more views and runs
them in frame order, so every tracker sees exactly the frames it would see
reading the file itself.
"""
import os
import queue
import multiprocessing as mp_proc
from multiprocessing import shared_memory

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


SLOTS = 6  # frames in flight per tracker process


def _roi_key(rig):
    return np.array([[*v.origin, *v.roi] for v in rig.views], np.float32)


def _crop_boxes(rig, frame_shape):
    """Per view: ROI box (y0, y1, x0, x1) in the mosaic frame and the ROI origin (x0, y0) in its tile."""
    th, tw = frame_shape[0] // rig.rows, frame_shape[1] // rig.cols
    boxes, origins = [], []
    for v in rig.views:
        r, c = v.origin
        x0, y0, x1, y1 = (int(v.roi[0] * tw), int(v.roi[1] * th), int(v.roi[2] * tw), int(v.roi[3] * th))
        boxes.append((r * th + y0, r * th + y1, c * tw + x0, c * tw + x1))
        origins.append((x0, y0))
    return boxes, origins


def _tracker_process(shm_name, shapes, origins, view_ids, pose_width, n, ready, free, results, counter):
    """Run one MediaPipe Pose tracker per owned view over frames delivered in shared memory."""
    import mediapipe as mp
    shm = shared_memory.SharedMemory(name=shm_name)
    sizes = [int(np.prod(sh)) for sh in shapes]
    slot_bytes = sum(sizes)
    trackers = [mp.solutions.pose.Pose(static_image_mode=False, model_complexity=2, smooth_landmarks=True,
                                       min_detection_confidence=0.5, min_tracking_confidence=0.5)
                for _ in view_ids]
    out = [np.full((n, N_LM, 4), np.nan, np.float32) for _ in view_ids]
    try:
        while (item := ready.get()) is not None:
            i, slot = item
            offset = slot * slot_bytes
            smalls = []
            for shape, size in zip(shapes, sizes):
                crop = np.ndarray(shape, np.uint8, shm.buf, offset)
                s = pose_width / shape[1]
                small = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
                smalls.append(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
                offset += size
            del crop
            free.put(slot)
            for k, (tracker, small, shape, (x0, y0)) in enumerate(zip(trackers, smalls, shapes, origins)):
                res = tracker.process(small)
                if res.pose_landmarks:
                    out[k][i] = [(x0 + p.x * shape[1], y0 + p.y * shape[0], p.z, p.visibility)
                                 for p in res.pose_landmarks.landmark]
                with counter.get_lock():
                    counter.value += 1
        results.put(dict(zip(view_ids, out)))
    finally:
        for tracker in trackers:
            tracker.close()
        shm.close()


def _get(q, procs):
    """Queue get that fails fast if a tracker process died instead of waiting forever."""
    while True:
        try:
            return q.get(timeout=1.0)
        except queue.Empty:
            dead = [p for p in procs if p.exitcode not in (None, 0)]
            if dead:
                raise RuntimeError(f"Pose tracker stopped unexpectedly (exit code {dead[0].exitcode}).")


def extract(path, rig: Rig, cache=None, progress=None, workers=None):
    """Return dict view -> array (frames, 33, 4) of [x_px, y_px, z, visibility] in tile coords.

    workers: number of tracker processes; views are shared out among them.
    progress: optional callable(fraction) updated while frames are processed.
    The cache is reused only if it was computed with the same tile ROIs.
    """
    key = _roi_key(rig)
    if cache and os.path.exists(cache):
        d = np.load(cache)
        if "_rois" in d.files and d["_rois"].shape == key.shape and np.allclose(d["_rois"], key, atol=1e-3):
            return {k: d[k] for k in d.files if not k.startswith("_")}

    n = video_info(path)["n"]
    cap = video_capture(path)
    ok, frame = cap.read()
    if not ok:
        cap.release()
        raise RuntimeError("The video has no readable frames.")
    boxes, origins = _crop_boxes(rig, frame.shape)
    shapes = [(y1 - y0, x1 - x0, 3) for y0, y1, x0, x1 in boxes]
    count = max(1, min(len(rig.views), workers or len(rig.views)))
    groups = [list(range(len(rig.views)))[w::count] for w in range(count)]

    ctx = mp_proc.get_context("spawn")
    counter = ctx.Value("l", 0)
    results = ctx.Queue()
    lanes, procs = [], []
    try:
        for group in groups:
            slot_bytes = sum(int(np.prod(shapes[vi])) for vi in group)
            shm = shared_memory.SharedMemory(create=True, size=slot_bytes * SLOTS)
            ready, free = ctx.Queue(), ctx.Queue()
            for slot in range(SLOTS):
                free.put(slot)
            proc = ctx.Process(target=_tracker_process, daemon=True,
                               args=(shm.name, [shapes[vi] for vi in group], [origins[vi] for vi in group],
                                     [rig.views[vi].name for vi in group],
                                     rig.pose_width, n, ready, free, results, counter))
            proc.start()
            lanes.append((group, shm, ready, free, slot_bytes))
            procs.append(proc)

        total = n * len(rig.views)
        i = 0
        while ok and i < n:
            for group, shm, ready, free, slot_bytes in lanes:
                slot = _get(free, procs)
                offset = slot * slot_bytes
                for vi in group:
                    y0, y1, x0, x1 = boxes[vi]
                    dest = np.ndarray(shapes[vi], np.uint8, shm.buf, offset)
                    dest[...] = frame[y0:y1, x0:x1]
                    offset += dest.nbytes
                del dest
                ready.put((i, slot))
            i += 1
            if progress and i % 25 == 0:
                progress(min(1.0, counter.value / total))
            ok, frame = cap.read()
        for _, _, ready, _, _ in lanes:
            ready.put(None)

        out = {}
        for _ in procs:
            out.update(_get(results, procs))
        for proc in procs:
            proc.join()
    finally:
        cap.release()
        for proc in procs:
            if proc.is_alive():
                proc.terminate()
        for _, shm, _, _, _ in lanes:
            shm.close()
            shm.unlink()

    if cache:
        np.savez_compressed(cache, _rois=key, **out)
    return out
