"""Automatic camera-layout detection for multi-camera mosaic recordings.

RingShot recordings are a 2x2 mosaic, but which camera lands in which tile
(and where the archer stands inside it) changes between sessions. For each
tile this module finds:

  * the archer ROI: people are detected on frames sampled across the clip,
    and the archer is told apart from coaches/operators by the T-form at
    full draw (wrists spread wide at shoulder height), which nobody else
    in the room adopts;
  * the camera role (front / rear / side / overhead) from the archer's
    2-D body geometry in the most T-shaped frames.

Roles only steer which views feed each fused signal (signals.SIGNAL_ROLES);
they can be overridden by the user without re-running pose inference.
"""
import os

import cv2
import numpy as np

from .config import Rig, View
from .fsutil import video_capture

ROLES = ["front", "rear", "side", "overhead"]
T_MIN = 0.8  # T-form score below this in every sampled frame -> no frontal view of the full draw
MODEL = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models", "efficientdet_lite0.tflite")

NOSE, EYE_L, EYE_R = 0, 2, 5
SH_L, SH_R, WR_L, WR_R, HIP_L, HIP_R, AN_L, AN_R = 11, 12, 15, 16, 23, 24, 27, 28


def _model_bytes():
    # Pass bytes, not a path: in the packaged engine MediaPipe prefixes its own
    # resource folder to model_asset_path, which breaks absolute Windows paths.
    with open(MODEL, "rb") as fh:
        return fh.read()


def _detector():
    if not os.path.exists(MODEL):
        return None
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    opts = vision.ObjectDetectorOptions(base_options=mpt.BaseOptions(model_asset_buffer=_model_bytes()),
                                        score_threshold=0.3, category_allowlist=["person"], max_results=6)
    return vision.ObjectDetector.create_from_options(opts)


def _people(det, img):
    """Person boxes (x0, y0, x1, y1) in pixels."""
    import mediapipe as mp
    if det is None:
        h, w = img.shape[:2]
        return [(0, 0, w, h)]
    res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    return [(b.origin_x, b.origin_y, b.origin_x + b.width, b.origin_y + b.height)
            for b in (d.bounding_box for d in res.detections)]


def _expand(box, w, h, m=0.25):
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    return (max(0, int(x0 - m * bw)), max(0, int(y0 - 0.1 * bh)), min(w, int(x1 + m * bw)), min(h, int(y1 + 0.1 * bh)))


def _pose(pose, img, box):
    """Static pose inside box -> (33, 4) [x, y, z, vis] in tile pixels, or None."""
    x0, y0, x1, y1 = box
    crop = img[y0:y1, x0:x1]
    if crop.size == 0:
        return None
    res = pose.process(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
    if not res.pose_landmarks:
        return None
    return np.array([(x0 + p.x * crop.shape[1], y0 + p.y * crop.shape[0], p.z, p.visibility)
                     for p in res.pose_landmarks.landmark], np.float32)


def t_score(lm):
    """How much the pose looks like an archer at (or near) full draw.

    Wrist span in shoulder widths, gated by both wrists being near shoulder
    height. Seen from the side the shoulders overlap, so the scale falls back
    to trunk length.
    """
    sw = np.linalg.norm(lm[SH_L, :2] - lm[SH_R, :2])
    trunk = np.linalg.norm((lm[SH_L, :2] + lm[SH_R, :2]) / 2 - (lm[HIP_L, :2] + lm[HIP_R, :2]) / 2)
    scale = max(sw, 0.5 * trunk, 1e-6)
    span = np.linalg.norm(lm[WR_L, :2] - lm[WR_R, :2]) / scale
    sh_y = (lm[SH_L, 1] + lm[SH_R, 1]) / 2
    level = max(abs(lm[WR_L, 1] - sh_y), abs(lm[WR_R, 1] - sh_y)) / max(trunk, 1e-6)
    vis = min(lm[WR_L, 3], lm[WR_R, 3], lm[SH_L, 3], lm[SH_R, 3])
    return float(span * np.exp(-2 * level) * (vis > 0.3))


def geometry(lm):
    """Scale-free features of one pose used for role classification."""
    sw = np.linalg.norm(lm[SH_L, :2] - lm[SH_R, :2])
    sh_mid, hip_mid = (lm[SH_L, :2] + lm[SH_R, :2]) / 2, (lm[HIP_L, :2] + lm[HIP_R, :2]) / 2
    an_mid = (lm[AN_L, :2] + lm[AN_R, :2]) / 2
    trunk = np.linalg.norm(sh_mid - hip_mid)
    return dict(
        width_ratio=sw / max(trunk, 1e-6),                                 # small -> profile (side) view
        leg_ratio=np.linalg.norm(hip_mid - an_mid) / max(trunk, 1e-6),     # small -> seen from above
        face_vis=float(np.mean(lm[[NOSE, EYE_L, EYE_R], 3])),              # low -> seen from behind
        # >0: subject's left shoulder on the image right -> chest towards camera
        facing=float(np.sign(lm[SH_L, 0] - lm[SH_R, 0])),
    )


def classify(f, tmax):
    """Role from geometry features (median over the archer's most T-shaped frames).

    Only side and overhead change which signals a view contributes to; front vs rear
    is reported for the user but treated the same (both see the frontal plane).
    """
    if f["leg_ratio"] < 0.8:
        return "overhead"
    if f["width_ratio"] < 0.47 or tmax < T_MIN:
        return "side"
    return "front" if f["face_vis"] > 0.6 and f["facing"] > 0 else "rear"


def detect(path, rows=2, cols=2, n_samples=14, pose_width=720, log=print):
    """Return (Rig, report). report[tile] has roi, role, scores and features."""
    import mediapipe as mp
    cap = video_capture(path)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    # Full draw usually sits in the middle/late part of a clip: sample densely there.
    idx = np.unique(np.linspace(0.08 * n, 0.95 * n, n_samples).astype(int))
    det = _detector()
    pose = mp.solutions.pose.Pose(static_image_mode=True, model_complexity=1, min_detection_confidence=0.4)
    tile_wh = (1, 1)
    cands = {(r, c): [] for r in range(rows) for c in range(cols)}  # tile -> [(score, box, lm)]
    for fi in idx:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(fi))
        ok, frame = cap.read()
        if not ok:
            continue
        H, W = frame.shape[:2]
        th, tw = H // rows, W // cols
        tile_wh = (tw, th)
        for (r, c) in cands:
            tile = frame[r * th:(r + 1) * th, c * tw:(c + 1) * tw]
            s = 960 / tw
            small = cv2.resize(tile, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
            sh, sw_ = small.shape[:2]
            for box in _people(det, small):
                eb = _expand(box, sw_, sh)
                lm = _pose(pose, small, eb)
                if lm is None:
                    continue
                lm[:, :2] /= s
                cands[(r, c)].append((t_score(lm), tuple(int(v / s) for v in eb), lm))
    cap.release()
    pose.close()

    views, report = [], {}
    for (r, c), cs in cands.items():
        name = f"tile_{r}{c}"
        if not cs:
            views.append(View(name, (r, c), (0.0, 0.0, 1.0, 1.0), role="front"))
            report[name] = dict(tile=[r, c], roi=[0, 0, 1, 1], role="front", confidence=0.0, note="no person found")
            continue
        tmax = max(t[0] for t in cs)
        if tmax >= T_MIN:
            best = max(cs, key=lambda t: t[0])
        else:
            # No T-form in this view (seen from the side the arms point along the lens axis):
            # the archer is the tallest *standing* person; seated operators have squat boxes.
            def standing(t):
                b = t[1]
                h, w = b[3] - b[1], b[2] - b[0]
                return h * (h / max(w, 1) > 1.6)
            best = max(cs, key=standing)
        # Archer track = candidates overlapping the best T-form box; ROI = their union (+ margin for the draw).
        bx = best[1]

        def iou(b):
            ix = max(0, min(b[2], bx[2]) - max(b[0], bx[0]))
            iy = max(0, min(b[3], bx[3]) - max(b[1], bx[1]))
            inter = ix * iy
            return inter / ((b[2] - b[0]) * (b[3] - b[1]) + (bx[2] - bx[0]) * (bx[3] - bx[1]) - inter + 1e-6)

        mine = [t for t in cs if iou(t[1]) > 0.3]
        u = np.array([t[1] for t in mine])
        x0, y0, x1, y1 = u[:, 0].min(), u[:, 1].min(), u[:, 2].max(), u[:, 3].max()
        tw, th = tile_wh
        bw = x1 - x0
        roi = tuple(float(v) for v in (max(0.0, (x0 - 0.12 * bw) / tw), max(0.0, (y0 - 0.05 * (y1 - y0)) / th),
               min(1.0, (x1 + 0.12 * bw) / tw), 1.0))
        top = sorted(mine, key=lambda t: -t[0])[:max(3, len(mine) // 3)]
        feats = {k: float(np.median([geometry(t[2])[k] for t in top])) for k in geometry(top[0][2])}
        role = classify(feats, tmax)
        views.append(View(name, (r, c), tuple(round(v, 3) for v in roi), role=role))
        report[name] = dict(tile=[r, c], roi=[round(v, 3) for v in roi], role=role,
                            t_score=round(float(tmax), 2), people_seen=len(cs), archer_frames=len(mine),
                            features={k: round(v, 3) for k, v in feats.items()})
        log(f"  {name}: role={role:8s} roi={report[name]['roi']} T={tmax:.2f} {report[name]['features']}")
    return Rig(rows=rows, cols=cols, views=views, pose_width=pose_width), report
