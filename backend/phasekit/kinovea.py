"""Kinovea-style clock-view annotations (SSAIT Kinovea Shot-Cycle Parameter Guide v1.0).

Each RingShot tile is labelled with its clock position around the archer (target at 12 o'clock in the
guide, but the guide's overhead parameters are mapped to our high/overhead camera, so here):

    3 o'clock  = chest / front view       A3, C3, D2, D5, D6
    6 o'clock  = behind, on the shooting line ('side' role)   A4, A5, E1, E5, E6
    9 o'clock  = the archer's back ('rear' role)              A6
    12 o'clock = high / overhead camera                       C2, D7, E6

For every parameter one still is rendered (the guide's rule: last frame before release, unless the
parameter is dynamic), with the guide's reference lines, points and arcs drawn from the pose
landmarks. Only geometry is drawn, never measured values. Each still is saved as lossless PNG and
LZW-compressed TIFF (300 dpi), plus a small JPEG preview for the web viewer:

    <out>/clock_views/<NN>_oclock/{png,tif,preview}/<ID>[_s<shot>].<ext>
    <out>/clock_views/manifest.json

Landmarks come from MediaPipe Pose (no skin markers in these recordings), refined with MediaPipe Hands
for the release-hand knuckles. Anatomical points the pose model doesn't provide are estimated and
labelled "est." in the legend: C7/sacrum = shoulder/hip midpoints, pivot = palm centre of the bow hand,
release point = draw-hand index landmark.
"""
import json
import warnings
import os
import threading

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.signal import savgol_filter

from . import signals as sigmod
from .fsutil import imread, imwrite, read_json, video_capture, write_json

# ---- guide content ---------------------------------------------------------------------------
CLOCKS = {
    3: dict(role="front", view="Chest / front view", params=["A3", "C3", "D2", "D5", "D6"]),
    6: dict(role="side", view="Behind, on the shooting line", params=["A4", "A5", "E1", "E5", "E6"]),
    9: dict(role="rear", view="Archer's back", params=["A6"]),
    12: dict(role="overhead", view="High / overhead camera", params=["C2", "D7", "E6"]),
}
ROLE_CLOCK = {c["role"]: k for k, c in CLOCKS.items()}

PARAMS = {
    "A3": ("Static frame at full draw — shoulders and legs", "Full draw",
           "Body inside a vertical box drawn up from the outside of the feet; shoulder and hip lines vs horizontal."),
    "A4": ("Head position and trunk lean (behind view)", "Full draw",
           "Trunk (hip → shoulder) and ear against a vertical line from the ankle."),
    "A5": ("Draw elbow vs body centre and spinal arch", "Full draw",
           "Shoulder → elbow line against the vertical body line; back contour vs its chord shows lumbar arching."),
    "A6": ("Upper-body lean and back posture", "Full draw",
           "Spine (C7 → sacrum) against vertical; shoulder line vs pelvis line."),
    "C2": ("Dynamic set-up to full draw (4 phases)", "Set → set-up → draw → full draw",
           "Joint lines at set, set-up, draw and full draw: shoulder line, bow arm, draw arm, line of force."),
    "C3": ("Drawing level", "Draw",
           "Release-hand path through the draw against horizontal lines at anchor height."),
    "D2": ("Knuckle angle at anchor (release hand)", "Anchor",
           "Line across the 2nd and 5th knuckles of the release hand against vertical."),
    "D5": ("Draw-force line, elbow height and bow-arm line", "Full draw",
           "DFL from pivot through the release point, extended back; forearm line release point → elbow."),
    "D6": ("Draw elbow angle (side view)", "Full draw",
           "Arrow line extended back against the forearm line from the release point to the elbow."),
    "D7": ("Overhead alignment — line of force ('barrel of the gun')", "Full draw",
           "Lines A–E: bow arm, shoulder line, line of force (pivot → release hand), upper arm, forearm."),
    "E1": ("Dynamic release — elbow movement", "Release",
           "Draw-elbow path and upper-arm position at full draw vs end of follow-through."),
    "E5": ("Body sway across shot phases", "Set-up → release",
           "Body line ankle → ear at each phase against the ground line; head path."),
    "E6": ("Follow-through position", "Follow-through",
           "Draw upper arm at full draw vs final position; bow-hand drop."),
}

# ---- drawing style ---------------------------------------------------------------------------
WHITE, YELLOW, GREEN, CYAN = (255, 255, 255), (0, 235, 255), (20, 255, 57), (255, 229, 0)  # BGR
HALO = (0, 0, 0)
OUT_W, OUT_H = 2880, 2160          # annotated image area (2x the native 1440x1080 tile)
BANNER_H, LEGEND_H = 230, 250
NAVY, NAVY_2, AMBER = (30, 58, 138), (30, 64, 175), (251, 191, 36)  # RGB, sanjeevasingharchery.com palette
LW = 7                              # line width at output scale
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = os.path.join(ROOT, "ssait-logo.png")

# MediaPipe Pose indices (L, R)
PAIRS = dict(sh=(11, 12), el=(13, 14), wr=(15, 16), pk=(17, 18), ix=(19, 20), th=(21, 22), hip=(23, 24),
             kn=(25, 26), an=(27, 28), he=(29, 30), ft=(31, 32), ear=(7, 8), eye=(2, 5))
NOSE = 0


def _font(size, bold=False):
    for path, idx in (("/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else
                       "/System/Library/Fonts/Supplemental/Arial.ttf", 0),  # has the arrow glyphs
                      ("/System/Library/Fonts/HelveticaNeue.ttc", 1 if bold else 0),
                      ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf", 0)):
        try:
            return ImageFont.truetype(path, size, index=idx)
        except OSError:
            continue
    return ImageFont.load_default(size)


# ---- landmarks -------------------------------------------------------------------------------
class Body:
    """Smoothed landmarks of one view, addressed by archer side ('d'raw / 'b'ow) instead of L/R."""

    def __init__(self, a, draw, fps, f_ref):
        a = sigmod.drop_glitches(a)[0].astype(float)
        a[a[..., 3] < 0.4, :2] = np.nan
        w = max(5, int(round(0.15 * fps)) | 1)
        self.xy = np.empty_like(a[..., :2])
        for j in range(a.shape[1]):
            for c in range(2):
                x = sigmod._interp(a[:, j, c])
                self.xy[:, j, c] = savgol_filter(x, w, 2) if np.isfinite(x).all() and len(x) > w else x
        self.n = len(a)
        d = 1 if draw == "R" else 0
        self.side = {"d": d, "b": 1 - d}
        # MediaPipe can mirror L/R in back views: the draw wrist is the one next to the head at full draw.
        head = self.p("nose", f_ref)
        dd, db = self._dist("wr", "d", head, f_ref), self._dist("wr", "b", head, f_ref)
        if np.isfinite(dd) and np.isfinite(db) and dd > db:
            self.side = {"d": 1 - d, "b": d}

    def _dist(self, part, s, q, f):
        return float(np.linalg.norm(self.p(s + part, f) - q))

    def idx(self, name):
        if name == "nose":
            return NOSE
        return PAIRS[name[1:]][self.side[name[0]]]

    def p(self, name, f, win=2):
        """Point at frame f (median over +-win frames). name: 'nose', 'dwr', 'bsh', 'mid_hip', ..."""
        f = int(np.clip(f, 0, self.n - 1))
        sl = slice(max(0, f - win), min(self.n, f + win + 1))
        if name.startswith("mid_"):
            part = name[4:]
            return np.nanmean([np.nanmedian(self.xy[sl, j], axis=0) for j in PAIRS[part]], axis=0)
        if name == "dhand" or name == "bhand":  # palm centre
            s = name[0]
            return np.nanmean([self.p(s + k, f, win) for k in ("wr", "ix", "pk")], axis=0)
        return np.nanmedian(self.xy[sl, self.idx(name)], axis=0)

    def path(self, name, a, b):
        return np.array([self.p(name, f, 0) for f in range(int(a), int(b) + 1)])

    def bbox(self, frames):
        pts = np.concatenate([self.xy[int(np.clip(f, 0, self.n - 1))] for f in frames])
        pts = pts[np.isfinite(pts).all(1)]
        return pts.min(0), pts.max(0)


def assign_clocks(rig, bodies, draw, f_ref, trust_roles=False):
    """{clock: view name}. front/rear come from the bow-hand side at full draw unless roles were set by hand."""
    out, notes = {}, {}
    cand = {}
    for v in rig.views:
        role = v.role
        if role in ("front", "rear") and not trust_roles and v.name in bodies:
            b = bodies[v.name]
            bx, hx = b.p("bwr", f_ref)[0], b.p("nose", f_ref)[0]
            if np.isfinite(bx) and np.isfinite(hx):
                is_front = (bx > hx) == (draw == "R")
                new = "front" if is_front else "rear"
                if new != role:
                    notes[v.name] = f"camera role corrected {role} → {new} (bow hand on the image " \
                                    f"{'right' if bx > hx else 'left'} at full draw)"
                role = new
        clock = ROLE_CLOCK.get(role)
        if clock:
            size = 0.0
            if v.name in bodies:
                lo, hi = bodies[v.name].bbox([f_ref])
                size = float(hi[1] - lo[1])
            cand.setdefault(clock, []).append((size, v.name))
    for clock, lst in cand.items():
        out[clock] = max(lst)[1]  # several tiles with one role -> the view with the largest archer
    return out, notes


# ---- frame access ----------------------------------------------------------------------------
class Frames:
    def __init__(self, path, rig):
        self.cap = video_capture(path)
        self.rig = rig
        self.cache = {}

    def tile(self, view, f):
        if f not in self.cache:
            if len(self.cache) > 12:
                self.cache.pop(next(iter(self.cache)))
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, int(f))
            ok, fr = self.cap.read()
            if not ok:
                raise RuntimeError(f"cannot read frame {f}")
            self.cache[f] = fr
        fr = self.cache[f]
        th, tw = fr.shape[0] // self.rig.rows, fr.shape[1] // self.rig.cols
        r, c = view.origin
        return fr[r * th:(r + 1) * th, c * tw:(c + 1) * tw].copy()

    def close(self):
        self.cap.release()


# ---- canvas with drawing helpers -------------------------------------------------------------
class Canvas:
    """Crop of a tile scaled to OUT_W x OUT_H; all drawing takes tile-pixel coordinates."""

    def __init__(self, tile, box, size=(OUT_W, OUT_H)):
        x0, y0, x1, y1 = box
        self.o = np.array([x0, y0], float)
        self.s = size[0] / (x1 - x0)
        crop = tile[int(y0):int(y1), int(x0):int(x1)]
        interp = cv2.INTER_LANCZOS4 if self.s > 1 else cv2.INTER_AREA
        self.img = cv2.resize(crop, size, interpolation=interp)
        self.labels = []  # (xy_out, text, bgr) drawn with PIL afterwards
        self.k = size[0] / OUT_W  # stroke scale (C2 panels are half size)

    def T(self, p):
        return (np.asarray(p, float) - self.o) * self.s

    def _ok(self, *ps):
        return all(p is not None and np.isfinite(p).all() for p in ps)

    def line(self, p, q, col, dashed=False, w=None, ext=(0.0, 0.0)):
        """Segment p->q in tile coords; ext extends it backwards/forwards by fractions of its length."""
        if not self._ok(p, q):
            return
        p, q = self.T(p), self.T(q)
        d = q - p
        p, q = p - d * ext[0], q + d * ext[1]
        w = int(round((w or LW) * self.k))
        segs = [(p, q)]
        if dashed:
            L = np.linalg.norm(q - p)
            u = (q - p) / max(L, 1e-6)
            step, on = 46 * self.k, 28 * self.k
            segs = [(p + u * t, p + u * min(t + on, L)) for t in np.arange(0, L, step)]
        for a, b in segs:
            cv2.line(self.img, tuple(np.int32(a)), tuple(np.int32(b)), HALO, w + int(6 * self.k), cv2.LINE_AA)
        for a, b in segs:
            cv2.line(self.img, tuple(np.int32(a)), tuple(np.int32(b)), col, w, cv2.LINE_AA)

    def infinite(self, p, q, col, dashed=False, w=None):
        """Line through p and q across the whole image."""
        if not self._ok(p, q) or np.allclose(p, q):
            return
        L = np.linalg.norm(np.subtract(q, p))
        big = 4 * OUT_W / self.s / max(L, 1e-6)
        self.line(p, q, col, dashed, w, ext=(big, big))

    def vertical(self, p, col, dashed=False, up=None, down=None):
        if not self._ok(p):
            return
        top = p[1] - (up if up is not None else 1e4)
        bot = p[1] + (down if down is not None else 1e4)
        self.line((p[0], top), (p[0], bot), col, dashed)

    def horizontal(self, p, col, dashed=False, left=None, right=None):
        if not self._ok(p):
            return
        self.line((p[0] - (left if left is not None else 1e4), p[1]), (p[0] + (right if right is not None else 1e4), p[1]),
                  col, dashed)

    def point(self, p, col=WHITE, r=13):
        if not self._ok(p):
            return
        c = tuple(np.int32(self.T(p)))
        r = int(r * self.k)
        cv2.circle(self.img, c, r + int(5 * self.k), HALO, -1, cv2.LINE_AA)
        cv2.circle(self.img, c, r, col, -1, cv2.LINE_AA)

    def arc(self, v, p, q, col=WHITE, r=150):
        """Arc at vertex v between directions v->p and v->q (the smaller angle)."""
        if not self._ok(v, p, q):
            return
        c = self.T(v)
        a1 = np.degrees(np.arctan2(*(self.T(p) - c)[::-1]))
        a2 = np.degrees(np.arctan2(*(self.T(q) - c)[::-1]))
        d = (a2 - a1 + 540) % 360 - 180
        r = int(r * self.k)
        for col_, w in ((HALO, int(11 * self.k)), (col, int(5 * self.k))):
            cv2.ellipse(self.img, tuple(np.int32(c)), (r, r), 0, a1, a1 + d, col_, w, cv2.LINE_AA)

    def polyline(self, pts, col, dots=True):
        pts = np.array([self.T(p) for p in pts if self._ok(p)])
        if len(pts) < 2:
            return
        P = np.int32(pts).reshape(-1, 1, 2)
        cv2.polylines(self.img, [P], False, HALO, int((LW + 6) * self.k), cv2.LINE_AA)
        cv2.polylines(self.img, [P], False, col, int(LW * self.k), cv2.LINE_AA)
        if dots:
            for p in pts[:: max(1, len(pts) // 18)]:
                cv2.circle(self.img, tuple(np.int32(p)), int(9 * self.k), HALO, -1, cv2.LINE_AA)
                cv2.circle(self.img, tuple(np.int32(p)), int(6 * self.k), col, -1, cv2.LINE_AA)

    def arrow(self, p, q, col):
        if not self._ok(p, q):
            return
        a, b = tuple(np.int32(self.T(p))), tuple(np.int32(self.T(q)))
        cv2.arrowedLine(self.img, a, b, HALO, int((LW + 6) * self.k), cv2.LINE_AA, tipLength=0.25)
        cv2.arrowedLine(self.img, a, b, col, int(LW * self.k), cv2.LINE_AA, tipLength=0.25)

    def label(self, p, text, col=WHITE, dx=24, dy=-24):
        if self._ok(p):
            self.labels.append((self.T(p) + np.array([dx, dy]) * self.k, text, col))

    def finish(self):
        """Draw queued text labels (PIL, anti-aliased) and return the BGR image."""
        if not self.labels:
            return self.img
        im = Image.fromarray(cv2.cvtColor(self.img, cv2.COLOR_BGR2RGB))
        dr = ImageDraw.Draw(im)
        font = _font(int(46 * self.k), bold=True)
        for (x, y), text, col in self.labels:
            x0, y0, x1, y1 = dr.textbbox((x, y), text, font=font)
            x = min(max(x, 8), im.width - (x1 - x0) - 24)
            y = min(max(y, 8), im.height - (y1 - y0) - 24)
            x0, y0, x1, y1 = dr.textbbox((x, y), text, font=font)
            pad = int(12 * self.k)
            dr.rounded_rectangle((x0 - pad, y0 - pad, x1 + pad, y1 + pad), radius=int(10 * self.k), fill=(0, 0, 0))
            dr.text((x, y), text, font=font, fill=tuple(int(c) for c in col[::-1]))
        return cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)


def crop_box(body, frames, tw, th, pad=(0.35, 0.28, 0.35, 0.10), min_h=0.55, extra=()):
    """4:3 box around the archer over the given frames (tile pixels), at least min_h of the tile height."""
    lo, hi = body.bbox(frames)
    for p in extra:
        if np.isfinite(p).all():
            lo, hi = np.minimum(lo, p), np.maximum(hi, p)
    w, h = hi - lo
    x0, y0 = lo[0] - pad[0] * w, lo[1] - pad[1] * h
    x1, y1 = hi[0] + pad[2] * w, hi[1] + pad[3] * h
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    H = max(y1 - y0, (x1 - x0) * 3 / 4, min_h * th)
    H = min(H, th, tw * 3 / 4)
    W = H * 4 / 3
    x0 = float(np.clip(cx - W / 2, 0, tw - W))
    y0 = float(np.clip(cy - H / 2, 0, th - H))
    return x0, y0, x0 + W, y0 + H


# ---- events ----------------------------------------------------------------------------------
def shot_frames(shot, fps, n, draw_speed=None):
    """Key frames for a shot: full draw (last frame before release), follow-through end, phases."""
    ev = shot["events"]
    a = shot["start_frame"]
    rel = ev["release"]
    F = max(a, rel - 1)
    # End of follow-through: draw-hand speed settles after the release recoil (held finish), <= 1.5 s.
    end = min(n - 1, shot["end_frame"], rel + int(1.5 * fps))
    if draw_speed is not None:
        v = np.nan_to_num(np.asarray(draw_speed[rel:end + 1], float))
        if len(v) > 5:
            pk = int(np.argmax(v[: int(0.5 * fps) + 1]))
            quiet = v < 0.15 * max(v[pk], 1e-6)
            run = int(0.25 * fps)
            for i in range(pk, len(v) - run):
                if quiet[i:i + run].all():
                    end = rel + i
                    break
    end = max(end, min(n - 1, rel + int(0.4 * fps)))

    def obs(k):  # events at the clip start are truncated (clip began later), not observed
        f = ev.get(k)
        return f if f is not None and f > a else None

    return dict(F=F, release=rel, anchor=ev["anchor"], ft_end=end, set=obs("hook_onset"),
                setup=obs("raise_onset"), draw=obs("draw_onset"))


# ---- release-hand knuckles (MediaPipe Hands) ---------------------------------------------------
def hand_knuckles(tile, near, scale_px):
    """2nd/5th MCP joints of the hand nearest `near` (tile px), or None."""
    import mediapipe as mp
    r = int(max(60, 1.1 * scale_px))
    x0, y0 = int(max(0, near[0] - r)), int(max(0, near[1] - r))
    x1, y1 = int(min(tile.shape[1], near[0] + r)), int(min(tile.shape[0], near[1] + r))
    crop = tile[y0:y1, x0:x1]
    if crop.size == 0:
        return None
    k = 480 / max(crop.shape[:2])
    crop = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
    with mp.solutions.hands.Hands(static_image_mode=True, max_num_hands=2, model_complexity=1,
                                  min_detection_confidence=0.3) as h:
        res = h.process(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
    if not res.multi_hand_landmarks:
        return None
    best = None
    for hl in res.multi_hand_landmarks:
        pts = np.array([[l.x * crop.shape[1] / k + x0, l.y * crop.shape[0] / k + y0] for l in hl.landmark])
        d = np.linalg.norm(pts[9] - near)
        if best is None or d < best[0]:
            best = (d, pts)
    if best[0] > 1.2 * scale_px:
        return None
    return best[1][5], best[1][17]


def detect_arrow(tile, rp, pivot):
    """Arrow shaft near the release point -> pivot corridor: thin dark ridge + Hough. (p, q) or None."""
    L = float(np.linalg.norm(pivot - rp))
    if not np.isfinite(L) or L < 40:
        return None
    gray = cv2.cvtColor(tile, cv2.COLOR_BGR2GRAY)
    ridge = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9)))
    _, bw = cv2.threshold(ridge, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    u = (pivot - rp) / L
    nrm = np.array([-u[1], u[0]])
    half = 0.10 * L
    poly = np.int32([rp - nrm * half - u * 0.1 * L, pivot - nrm * half + u * 0.25 * L,
                     pivot + nrm * half + u * 0.25 * L, rp + nrm * half - u * 0.1 * L])
    mask = np.zeros_like(bw)
    cv2.fillPoly(mask, [poly], 255)
    bw &= mask
    lines = cv2.HoughLinesP(bw, 1, np.pi / 720, threshold=int(0.15 * L), minLineLength=int(0.30 * L),
                            maxLineGap=int(0.06 * L))
    if lines is None:
        return None
    best = None
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        p, q = np.array([x1, y1], float), np.array([x2, y2], float)
        d = q - p
        ln = np.linalg.norm(d)
        cosang = abs(float(np.dot(d / ln, u)))
        if cosang < np.cos(np.radians(8)):
            continue
        off = abs(float(np.dot(rp - p, np.array([-d[1], d[0]]) / ln)))  # release point to the line
        if off > 0.06 * L:
            continue
        score = ln - 4 * off
        if best is None or score > best[0]:
            best = (score, p, q)
    if best is None:
        return None
    p, q = best[1], best[2]
    if np.dot(q - p, u) < 0:
        p, q = q, p
    return p, q


def back_contour(tile, body, f, chest_right):
    """Back silhouette (person segmentation) between shoulder and hip height, tile px; or None."""
    import mediapipe as mp
    sh, hp = body.p("mid_sh", f), body.p("mid_hip", f)
    if not (np.isfinite(sh).all() and np.isfinite(hp).all()):
        return None
    lo, hi = body.bbox([f])
    pad = 0.3 * float((hi - lo).max())  # side views: landmarks overlap, so pad by body height
    x0, y0 = (np.maximum(lo - pad, 0)).astype(int)
    x1, y1 = np.minimum(hi + pad, [tile.shape[1], tile.shape[0]]).astype(int)
    crop = tile[y0:y1, x0:x1]
    with mp.solutions.pose.Pose(static_image_mode=True, model_complexity=2, enable_segmentation=True) as pose:
        res = pose.process(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
    if res.segmentation_mask is None:
        return None
    m = (res.segmentation_mask > 0.5).astype(np.uint8)
    _, lab = cv2.connectedComponents(m)
    hx, hy = int(hp[0] - x0), int(hp[1] - y0)
    if not (0 <= hy < m.shape[0] and 0 <= hx < m.shape[1]) or lab[hy, hx] == 0:
        return None
    m = lab == lab[hy, hx]
    ya, yb = sh[1] + 0.15 * (hp[1] - sh[1]), hp[1]
    pts = []
    for y in np.linspace(ya, yb, 40):
        row = np.where(m[int(y - y0)])[0] if 0 <= int(y - y0) < m.shape[0] else []
        if len(row):
            pts.append([(row.min() if chest_right else row.max()) + x0, y])
    if len(pts) < 10:
        return None
    pts = np.array(pts, float)
    pts[:, 0] = savgol_filter(pts[:, 0], 9, 2)
    return pts


# ---- parameter renderers -----------------------------------------------------------------------
# Each takes a context and returns (image, legend, frame, notes); legend = [(bgr, dashed, text)].

def _ctx_canvas(ctx, f, frames=None, **kw):
    b, th, tw = ctx["body"], ctx["th"], ctx["tw"]
    box = crop_box(b, frames or [f], tw, th, **kw)
    return Canvas(ctx["frames"].tile(ctx["view"], f), box)


def r_A3(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    cv = _ctx_canvas(ctx, f, pad=(0.30, 0.22, 0.30, 0.06))
    feet = [b.p(s + part, f) for s in "db" for part in ("an", "he", "ft")]
    feet = np.array([p for p in feet if np.isfinite(p).all()])
    head_y = min(b.p("nose", f)[1], b.p("dwr", f)[1]) - 0.25 * ctx["sw"]
    notes = []
    if len(feet) and feet[:, 1].max() > ctx["th"] * 0.98:
        feet = feet[:0]
    if not len(feet):
        notes.append("feet outside the camera frame: base box not drawn")
    if len(feet):
        xl, xr, yb = feet[:, 0].min(), feet[:, 0].max(), feet[:, 1].max()
        cv.line((xl, yb), (xl, head_y), YELLOW)
        cv.line((xr, yb), (xr, head_y), YELLOW)
        cv.line((xl, head_y), (xr, head_y), YELLOW, dashed=True)
        cv.line((xl, yb), (xr, yb), YELLOW)
    ls, rs, lh, rh = b.p("bsh", f), b.p("dsh", f), b.p("bhip", f), b.p("dhip", f)
    ext = (0.35, 0.35)
    cv.line(ls, rs, GREEN, ext=ext)
    cv.line(lh, rh, GREEN, ext=ext)
    ms, mh = (ls + rs) / 2, (lh + rh) / 2
    half = 0.9 * np.linalg.norm(rs - ls)
    cv.horizontal(ms, WHITE, dashed=True, left=half, right=half)
    cv.horizontal(mh, WHITE, dashed=True, left=half, right=half)
    cv.line(mh, ms, CYAN, ext=(0, 0.25))
    cv.vertical(mh, WHITE, dashed=True, up=1.3 * np.linalg.norm(ms - mh), down=0)
    for p in (ls, rs, lh, rh, b.p("bkn", f), b.p("dkn", f), b.p("ban", f), b.p("dan", f)):
        cv.point(p)
    cv.label(ms, "Shoulder line", GREEN, dx=40, dy=-90)
    cv.label(mh, "Hip line", GREEN, dx=40, dy=-90)
    legend = [(YELLOW, False, "Base box: verticals from the outside of each foot"),
              (GREEN, False, "Shoulder line (acromions) and hip line"),
              (WHITE, True, "Horizontal references for shoulder / hip tilt"),
              (CYAN, False, "Trunk line (mid-hip → mid-shoulder) vs vertical: lateral lean")]
    if notes:
        legend = legend[1:]
    return cv.finish(), legend, f, notes


def r_C3(ctx):
    b, k = ctx["body"], ctx["k"]
    f, a = k["F"], (k["draw"] if k["draw"] is not None else k["anchor"] - int(2 * ctx["fps"]))
    a = max(a - int(0.2 * ctx["fps"]), 0)
    path = b.path("dhand", a, k["anchor"])
    path = path[np.isfinite(path).all(1)]
    cv = _ctx_canvas(ctx, f, [f, a, (a + k["anchor"]) // 2])
    notes = [] if k["draw"] is not None else ["draw onset not observed: path starts 2 s before anchor"]
    anc = b.p("dhand", k["anchor"])
    if len(path) > 2 and np.isfinite(anc).all():
        span = np.ptp(path[:, 0]) + 0.6 * ctx["sw"]
        xm = (path[:, 0].min() + path[:, 0].max()) / 2
        cv.line((xm - span / 2, anc[1]), (xm + span / 2, anc[1]), YELLOW)
        i_hi, i_lo = int(np.argmin(path[:, 1])), int(np.argmax(path[:, 1]))
        for i in (i_hi, i_lo):
            if abs(path[i, 1] - anc[1]) > 0.02 * ctx["sw"]:
                cv.line((xm - span / 2, path[i, 1]), (xm + span / 2, path[i, 1]), WHITE, dashed=True)
        i = i_lo if abs(path[i_lo, 1] - anc[1]) >= abs(path[i_hi, 1] - anc[1]) else i_hi
        if abs(path[i, 1] - anc[1]) > 0.04 * ctx["sw"]:
            cv.arrow((path[i, 0], anc[1]), path[i], WHITE)
        cv.polyline(path, GREEN)
        cv.point(path[0], GREEN)
        cv.point(anc, YELLOW, r=16)
        cv.label(anc, "Anchor height", YELLOW, dx=40, dy=-100)
        cv.label(path[0], "Draw start", GREEN, dx=-60, dy=50)
    legend = [(GREEN, False, "Release-hand path through the draw (draw onset → anchor)"),
              (YELLOW, False, "Horizontal line at anchor height"),
              (WHITE, True, "Highest / lowest level of the draw path (vertical deviation)")]
    return cv.finish(), legend, f, notes


def r_D2(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    tile = ctx["frames"].tile(ctx["view"], f)
    hand = b.p("dhand", f)
    kn = None
    for df in (0, 3, 6, 10, 15):  # the hand is static at anchor: try a few frames before release
        for sc in (0.45, 0.7, 1.0):
            t = ctx["frames"].tile(ctx["view"], f - df) if df else tile
            kn = hand_knuckles(t, b.p("dhand", f - df), sc * ctx["sw"])
            if kn is not None:
                break
        if kn is not None:
            break
    notes, est = [], ""
    if kn is None:
        kn = (b.p("dix", f), b.p("dpk", f))
        notes.append("hand model found no hand: knuckles approximated by the pose index/pinky landmarks")
        est = " (est.)"
    k2, k5 = kn
    r = max(1.1 * ctx["sw"], 0.2 * ctx["th"])  # close-up around the release hand and jaw
    c = (hand + b.p("nose", f)) / 2
    box = np.array([c[0] - r * 4 / 3, c[1] - r, c[0] + r * 4 / 3, c[1] + r])
    box[[0, 2]] -= min(0, box[0]) + max(0, box[2] - ctx["tw"])
    box[[1, 3]] -= min(0, box[1]) + max(0, box[3] - ctx["th"])
    cv = Canvas(tile, box)
    mid = (k2 + k5) / 2
    L = np.linalg.norm(k5 - k2)
    cv.line(k2, k5, YELLOW, ext=(1.6, 1.6))
    cv.vertical(mid, WHITE, dashed=True, up=2.2 * L, down=2.2 * L)
    up = k2 if k2[1] < k5[1] else k5
    cv.arc(mid, up, mid - [0, 1], GREEN, r=int(0.9 * L * cv.s))
    cv.point(k2, YELLOW)
    cv.point(k5, YELLOW)
    cv.label(k2, "2nd knuckle", YELLOW, dx=30, dy=-80)
    cv.label(k5, "5th knuckle", YELLOW, dx=30, dy=20)
    legend = [(YELLOW, False, f"Knuckle line, 2nd → 5th MCP of the release hand{est}"),
              (WHITE, True, "Vertical reference (grid)"),
              (GREEN, False, "Knuckle angle vs vertical")]
    return cv.finish(), legend, f, notes


def _rp_pivot(b, f):
    return b.p("dix", f), b.p("bhand", f)


def r_D5(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    rp, pv = _rp_pivot(b, f)
    el, bsh = b.p("del", f), b.p("bsh", f)
    cv = _ctx_canvas(ctx, f, pad=(0.15, 0.20, 0.15, 0.05))
    cv.line(pv, rp, YELLOW, ext=(0, 0.45))
    cv.line(rp, el, GREEN, ext=(0, 0.15))
    cv.line(bsh, pv, WHITE, dashed=True)
    cv.arc(rp, rp + (rp - pv), el, CYAN, r=170)
    for p, col in ((pv, YELLOW), (rp, YELLOW), (el, GREEN), (bsh, WHITE)):
        cv.point(p, col)
    cv.label(pv, "Pivot", YELLOW, dx=-40, dy=50)
    cv.label(rp, "Release point", YELLOW, dx=-120, dy=-110)
    cv.label(el, "Elbow (olecranon)", GREEN, dx=-80, dy=50)
    legend = [(YELLOW, False, "Draw-force line: pivot → release point, extended back (est. points)"),
              (GREEN, False, "Forearm line: release point → draw elbow"),
              (CYAN, False, "Angle between DFL and forearm (elbow height)"),
              (WHITE, True, "Bow-arm line: bow shoulder → pivot")]
    return cv.finish(), legend, f, []


def r_D6(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    rp, pv = _rp_pivot(b, f)
    el = b.p("del", f)
    tile = ctx["frames"].tile(ctx["view"], f)
    arr = detect_arrow(tile, rp, pv)
    notes = []
    if arr is None:
        notes.append("arrow shaft not found in the image: arrow line drawn release point → pivot")
        a_p, a_q, tag = rp, pv, " (est.)"
    else:
        a_p, a_q = arr
        # anchor the arrow line at the release point's projection onto it
        u = (a_q - a_p) / np.linalg.norm(a_q - a_p)
        a_p = a_p + u * np.dot(rp - a_p, u)
        tag = " (detected shaft)"
    cv = _ctx_canvas(ctx, f, pad=(0.15, 0.20, 0.15, 0.05))
    back = a_p - (a_q - a_p) * 0.45
    cv.line(back, a_q, YELLOW)
    cv.line(a_p, el, GREEN, ext=(0, 0.15))
    cv.arc(a_p, back, el, CYAN, r=170)
    cv.line(b.p("dsh", f), el, WHITE, dashed=True)
    cv.point(a_p, YELLOW)
    cv.point(el, GREEN)
    cv.label(a_q, "Arrow line", YELLOW, dx=-200, dy=-90)
    cv.label(el, "Elbow (olecranon)", GREEN, dx=-80, dy=50)
    legend = [(YELLOW, False, f"Arrow line extended back{tag}"),
              (GREEN, False, "Forearm line: release point → draw elbow"),
              (CYAN, False, "Draw-elbow angle vs arrow line"),
              (WHITE, True, "Upper arm (shoulder → elbow): elbow joint angle")]
    return cv.finish(), legend, f, notes


def r_A4(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    cv = _ctx_canvas(ctx, f)
    an, ear, sh, hp = b.p("mid_an", f), b.p("mid_ear", f), b.p("mid_sh", f), b.p("mid_hip", f)
    cv.vertical(an, WHITE, dashed=False, up=1.25 * abs(an[1] - ear[1]), down=0)
    cv.line(hp, sh, GREEN, ext=(0.15, 0.35))
    cv.vertical(hp, WHITE, dashed=True, up=1.1 * abs(hp[1] - sh[1]), down=0)
    cv.arc(hp, sh, hp - [0, 1], CYAN, r=200)
    cv.line(ear, (an[0], ear[1]), YELLOW)
    for p, name, col in ((ear, "Ear", YELLOW), (sh, "Acromion", GREEN), (hp, "Gr. trochanter", GREEN),
                         (an, "Ankle", WHITE)):
        cv.point(p, col)
        cv.label(p, name, col, dx=40, dy=-30)
    legend = [(WHITE, False, "Vertical line from the ankle (lateral malleolus)"),
              (GREEN, False, "Trunk line: greater trochanter → acromion"),
              (CYAN, False, "Trunk angle to vertical"),
              (YELLOW, False, "Horizontal offset of the ear from the ankle vertical")]
    return cv.finish(), legend, f, []


def r_A5(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    tile = ctx["frames"].tile(ctx["view"], f)
    cv = _ctx_canvas(ctx, f)
    sh, hp, an = b.p("mid_sh", f), b.p("mid_hip", f), b.p("mid_an", f)
    dsh, el = b.p("dsh", f), b.p("del", f)
    base = an if np.isfinite(an).all() else hp
    cv.line((base[0], base[1]), (base[0], sh[1] - 0.8 * ctx["sw"]), WHITE)
    cv.line(dsh, el, YELLOW, ext=(0, 0.3))
    cv.arc(dsh, el, dsh - [0, 1], CYAN, r=150)
    chest_right = ctx["draw"] == "R"  # 6 o'clock: a right-handed archer's chest faces image right (3 o'clock)
    cont = back_contour(tile, b, f, chest_right)
    notes = []
    if cont is not None:
        cv.polyline(cont, GREEN, dots=False)
        cv.line(cont[0], cont[-1], WHITE, dashed=True)
        cv.point(cont[0], GREEN)
        cv.point(cont[-1], GREEN)
        cv.label(cont[len(cont) // 2], "Back contour", GREEN, dx=(-330 if chest_right else 40), dy=0)
    else:
        notes.append("person segmentation failed: back contour not drawn")
    cv.point(dsh, YELLOW)
    cv.point(el, YELLOW)
    cv.label(el, "Draw elbow", YELLOW, dx=40, dy=-40)
    cv.label((base[0], sh[1] - 0.8 * ctx["sw"]), "Body centre line", WHITE, dx=20, dy=0)
    legend = [(WHITE, False, "Vertical body centre line"),
              (YELLOW, False, "Draw shoulder → elbow"),
              (CYAN, False, "Elbow vs body centre angle"),
              (GREEN, False, "Back contour, upper back → pelvis (segmentation)"),
              (WHITE, True, "Chord of the back contour: depth of the lumbar arch")]
    return cv.finish(), legend, f, notes


def r_E1(ctx):
    b, k = ctx["body"], ctx["k"]
    f0, f1 = k["F"], k["ft_end"]
    cv = _ctx_canvas(ctx, f1, [f0, f1])
    s0, e0, s1, e1 = b.p("dsh", f0), b.p("del", f0), b.p("dsh", f1), b.p("del", f1)
    path = b.path("del", f0, f1)
    cv.line(s0, e0, YELLOW, dashed=True, ext=(0, 0.2))
    cv.line(s1, e1, GREEN, ext=(0, 0.2))
    cv.arc(s1, e0 + (s1 - s0), e1, CYAN, r=170)
    cv.polyline(path, WHITE)
    if len(path) > 3 and np.isfinite(path[-1]).all():
        cv.arrow(path[-4], path[-1], WHITE)
    cv.point(e0, YELLOW)
    cv.point(e1, GREEN)
    cv.point(s1)
    cv.label(e0, "Full draw", YELLOW, dx=40, dy=-60)
    cv.label(e1, "End of follow-through", GREEN, dx=40, dy=30)
    legend = [(YELLOW, True, f"Shoulder → elbow at full draw (frame {f0})"),
              (GREEN, False, f"Shoulder → elbow at end of follow-through (frame {f1})"),
              (CYAN, False, "Angular displacement of the draw elbow"),
              (WHITE, False, "Elbow path through release")]
    return cv.finish(), legend, f1, []


def r_E5(ctx):
    b, k = ctx["body"], ctx["k"]
    phases = [("Set-up", k["setup"], WHITE), ("Draw", k["draw"], CYAN), ("Anchor", k["anchor"], YELLOW),
              ("Release", k["release"], GREEN)]
    seen = [(n, f, c) for n, f, c in phases if f is not None]
    f_bg = k["release"]
    cv = _ctx_canvas(ctx, f_bg, [f for _, f, _ in seen])
    an = b.p("mid_an", f_bg)
    cv.horizontal(an, WHITE, left=1.2 * ctx["sw"], right=1.2 * ctx["sw"])
    for i, (name, f, col) in enumerate(seen):
        a, e = b.p("mid_an", f), b.p("mid_ear", f)
        cv.line(a, e, col, ext=(0, 0.12))
        cv.point(e, col, r=11)
        cv.label(e, name, col, dx=-340, dy=-170 + 95 * i)
    first = seen[0][1]
    head = b.path("mid_ear", first, k["ft_end"])
    cv.polyline(head, YELLOW)
    legend = [(col, False, f"Body line ankle → ear at {n.lower()} (frame {f})") for n, f, col in seen]
    legend.append((WHITE, False, "Ground line"))
    missing = [n for n, f, _ in phases if f is None]
    notes = [f"{', '.join(missing)} not observed in this clip"] if missing else []
    legend.append((YELLOW, False, "Head path (ear), first phase → end of follow-through"))
    return cv.finish(), legend, f_bg, notes


def _arm_change(ctx, colour_note):
    b, k = ctx["body"], ctx["k"]
    f0, f1 = k["F"], k["ft_end"]
    cv = _ctx_canvas(ctx, f1, [f0, f1])
    s0, e0, s1, e1 = b.p("dsh", f0), b.p("del", f0), b.p("dsh", f1), b.p("del", f1)
    w0, w1 = b.p("dwr", f0), b.p("dwr", f1)
    cv.line(s0, e0, YELLOW, dashed=True)
    cv.line(e0, w0, YELLOW, dashed=True)
    cv.line(s1, e1, GREEN)
    cv.line(e1, w1, GREEN)
    cv.arc(s1, e0 + (s1 - s0), e1, CYAN, r=170)
    bh0, bh1 = b.p("bhand", f0), b.p("bhand", f1)
    cv.line(b.p("bsh", f1), bh1, WHITE)
    cv.point(bh0, YELLOW)
    cv.point(bh1, WHITE)
    if np.linalg.norm(bh1 - bh0) > 0.03 * ctx["sw"]:
        cv.arrow(bh0, bh1, WHITE)
    for p in (e0, w0):
        cv.point(p, YELLOW)
    for p in (s1, e1, w1):
        cv.point(p, GREEN)
    cv.label(w0, "Full draw", YELLOW, dx=40, dy=-70)
    cv.label(w1, "Finish", GREEN, dx=40, dy=30)
    cv.label(bh1, "Bow hand", WHITE, dx=40, dy=30)
    legend = [(YELLOW, True, f"Draw arm at full draw (frame {f0})"),
              (GREEN, False, f"Draw arm at the finish (frame {f1})"),
              (CYAN, False, f"Angle change of the draw upper arm ({colour_note})"),
              (WHITE, False, "Bow arm at the finish; arrow = bow-hand drop from full draw")]
    return cv.finish(), legend, f1, []


def r_E6(ctx):
    return _arm_change(ctx, "overhead view" if ctx["clock"] == 12 else "rear view")


def _joint_lines(cv, b, f, sw):
    bsh, dsh, el, wr = b.p("bsh", f), b.p("dsh", f), b.p("del", f), b.p("dwr", f)
    pv, rp = b.p("bhand", f), b.p("dix", f)
    cv.line(bsh, dsh, WHITE, ext=(0.3, 0.3))
    cv.line(bsh, pv, YELLOW)
    cv.line(dsh, el, GREEN)
    cv.line(el, wr, GREEN, dashed=True)
    cv.line(pv, rp, CYAN, dashed=True, ext=(0, 0.6))
    for p, c in ((bsh, WHITE), (dsh, WHITE), (pv, YELLOW), (el, GREEN), (wr, GREEN), (rp, CYAN)):
        cv.point(p, c)
    return bsh, dsh, el, wr, pv, rp


def r_D7(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    cv = _ctx_canvas(ctx, f, pad=(0.15, 0.2, 0.15, 0.05))
    bsh, dsh, el, wr, pv, rp = _joint_lines(cv, b, f, ctx["sw"])
    for (p, q), letter, col, t, dy in (((bsh, pv), "A", YELLOW, 0.5, -95), ((bsh, dsh), "B", WHITE, 0.35, -105),
                                       ((pv, rp), "C", CYAN, 0.35, 35), ((dsh, el), "D", GREEN, 0.6, -105),
                                       ((el, wr), "E", GREEN, 0.5, 40)):
        cv.label(p + t * (q - p), letter, col, dx=-18, dy=dy)
    legend = [(YELLOW, False, "A  Bow arm: bow shoulder → pivot"),
              (WHITE, False, "B  Shoulder line"),
              (CYAN, True, "C  Line of force: pivot → release hand, extended back"),
              (GREEN, False, "D  Draw shoulder → elbow"),
              (GREEN, True, "E  Elbow → wrist (forearm)")]
    return cv.finish(), legend, f, ["high oblique camera (not straight down): horizontal-plane angles are "
                                    "perspective-distorted"]


def r_C2(ctx):
    b, k = ctx["body"], ctx["k"]
    phases = [("1  Set", k["set"]), ("2  Set-up", k["setup"]),
              ("3  Draw", (k["draw"] + k["anchor"]) // 2 if k["draw"] is not None else None),
              ("4  Full draw", k["F"])]
    used = [f for _, f in phases if f is not None]
    box = crop_box(b, used, ctx["tw"], ctx["th"], pad=(0.15, 0.2, 0.15, 0.05))
    out = np.zeros((OUT_H, OUT_W, 3), np.uint8)
    pw, ph = OUT_W // 2, OUT_H // 2
    font = _font(54, bold=True)
    small = _font(36)
    for i, (name, f) in enumerate(phases):
        r, c = divmod(i, 2)
        if f is None:
            panel = np.full((ph, pw, 3), 40, np.uint8)
        else:
            cv = Canvas(ctx["frames"].tile(ctx["view"], f), box, size=(pw, ph))
            _joint_lines(cv, b, f, ctx["sw"])
            panel = cv.finish()
        im = Image.fromarray(cv2.cvtColor(panel, cv2.COLOR_BGR2RGB))
        dr = ImageDraw.Draw(im)
        sub = f"frame {f} · {f / ctx['fps']:.2f} s" if f is not None else "not observed: the clip starts later"
        dr.rounded_rectangle((20, 20, 640, 160), radius=14, fill=(0, 0, 0))
        dr.text((44, 34), name, font=font, fill=(255, 235, 0))
        dr.text((44, 104), sub, font=small, fill=(255, 255, 255))
        out[r * ph:(r + 1) * ph, c * pw:(c + 1) * pw] = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)
    cv2.line(out, (pw, 0), (pw, OUT_H), (255, 255, 255), 6)
    cv2.line(out, (0, ph), (OUT_W, ph), (255, 255, 255), 6)
    legend = [(WHITE, False, "Shoulder line"), (YELLOW, False, "Bow arm: shoulder → pivot"),
              (GREEN, False, "Draw arm: shoulder → elbow"), (GREEN, True, "Draw forearm: elbow → wrist"),
              (CYAN, True, "Line of force: pivot → release hand, extended back")]
    missing = [n.split()[-1] for n, f in phases if f is None]
    notes = [f"{', '.join(missing)} not observed in this clip"] if missing else []
    return out, legend, k["F"], notes + ["high oblique camera: angles are perspective-distorted"]


def r_A6(ctx):
    b, f = ctx["body"], ctx["k"]["F"]
    cv = _ctx_canvas(ctx, f, pad=(0.30, 0.22, 0.30, 0.06))
    ls, rs, lh, rh = b.p("bsh", f), b.p("dsh", f), b.p("bhip", f), b.p("dhip", f)
    c7, sac = (ls + rs) / 2, (lh + rh) / 2
    cv.vertical(sac, WHITE, dashed=True, up=1.5 * abs(sac[1] - c7[1]), down=0.3 * abs(sac[1] - c7[1]))
    cv.line(sac, c7, GREEN, ext=(0.15, 0.35))
    cv.arc(sac, c7, sac - [0, 1], CYAN, r=220)
    cv.line(ls, rs, YELLOW, ext=(0.3, 0.3))
    cv.line(lh, rh, YELLOW, ext=(0.3, 0.3))
    for p in (ls, rs, lh, rh):
        cv.point(p, YELLOW)
    cv.point(c7, GREEN, r=16)
    cv.point(sac, GREEN, r=16)
    cv.label(c7, "C7 (est.)", GREEN, dx=40, dy=-90)
    cv.label(sac, "Sacrum (est.)", GREEN, dx=-420, dy=30)
    cv.label(rs, "Shoulder line", YELLOW, dx=40, dy=-80)
    cv.label(rh, "Pelvis line", YELLOW, dx=40, dy=20)
    legend = [(GREEN, False, "Spine line C7 → sacrum (shoulder / hip midpoints, est.)"),
              (WHITE, True, "Vertical reference"),
              (CYAN, False, "Trunk lateral lean"),
              (YELLOW, False, "Shoulder line (acromions) and pelvis line: parallel?")]
    return cv.finish(), legend, f, []


RENDER = dict(A3=r_A3, C3=r_C3, D2=r_D2, D5=r_D5, D6=r_D6, A4=r_A4, A5=r_A5, E1=r_E1, E5=r_E5, E6=r_E6,
              A6=r_A6, C2=r_C2, D7=r_D7)


# ---- page composition (banner + image + legend) ------------------------------------------------
def compose(img, pid, clock, video, frame, fps, legend, notes, view_name):
    name, phase, _ = PARAMS[pid]
    H = BANNER_H + OUT_H + LEGEND_H
    page = Image.new("RGB", (OUT_W, H), NAVY)
    dr = ImageDraw.Draw(page)
    # banner: navy gradient, amber rule, logo, titles
    for x in range(OUT_W):
        t = x / OUT_W
        dr.line([(x, 0), (x, BANNER_H)], fill=tuple(int(NAVY[i] + (NAVY_2[i] - NAVY[i]) * t) for i in range(3)))
    dr.rectangle((0, BANNER_H - 10, OUT_W, BANNER_H), fill=AMBER)
    if os.path.exists(LOGO):
        logo = Image.open(LOGO).convert("RGBA")
        logo.thumbnail((180, 180))
        disc = Image.new("RGBA", (196, 196), (0, 0, 0, 0))
        ImageDraw.Draw(disc).ellipse((0, 0, 195, 195), fill=(255, 255, 255, 255))
        disc.alpha_composite(logo, ((196 - logo.width) // 2, (196 - logo.height) // 2))
        page.paste(disc, (40, 12), disc)
    x0 = 270
    tag = "SSAIT Athlete 360 · Kinovea shot-cycle"
    f_tag = _font(36, bold=True)
    tw = dr.textlength(tag, font=f_tag)
    title, size = f"{pid}  ·  {name}", 76
    while size > 44 and dr.textlength(title, font=_font(size, bold=True)) > OUT_W - tw - 160 - x0:
        size -= 2
    dr.text((x0, 26 + (76 - size) // 2), title, font=_font(size, bold=True), fill=(255, 255, 255))
    sub = f"{clock} o'clock  ·  {CLOCKS[clock]['view']}  ·  Phase: {phase}  ·  {video}  ·  frame {frame}  ·  {frame / fps:.2f} s"
    dr.text((x0, 128), sub, font=_font(44), fill=(219, 234, 254))
    dr.rounded_rectangle((OUT_W - tw - 90, 40, OUT_W - 40, 100), radius=30, fill=AMBER)
    dr.text((OUT_W - tw - 65, 50), tag, font=f_tag, fill=NAVY)
    page.paste(Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)), (0, BANNER_H))
    # legend
    y = BANNER_H + OUT_H
    dr.rectangle((0, y, OUT_W, H), fill=(17, 24, 39))
    font = _font(40)
    x, row = 50, 0
    for col, dashed, text in legend:
        w = 90 + dr.textlength(text, font=font) + 70
        if x + w > OUT_W - 40:
            x, row = 50, row + 1
        yy = y + 40 + row * 62
        rgb = tuple(int(c) for c in col[::-1])
        if dashed:
            for s in range(0, 72, 24):
                dr.line([(x + s, yy + 24), (x + s + 14, yy + 24)], fill=rgb, width=9)
        else:
            dr.line([(x, yy + 24), (x + 72, yy + 24)], fill=rgb, width=9)
        dr.text((x + 90, yy), text, font=font, fill=(255, 255, 255))
        x += w
    foot = (f"View: {view_name}  ·  pose-based 2-D landmarks (MediaPipe), reference geometry only  ·  "
            "Source: SSAIT Kinovea Shot-Cycle Parameter Guide v1.0")
    dr.text((50, H - 56), foot, font=_font(32), fill=(156, 163, 175))
    if notes:
        dr.text((50, H - 106), "Note: " + "; ".join(notes), font=_font(34, bold=True), fill=AMBER)
    return cv2.cvtColor(np.asarray(page), cv2.COLOR_RGB2BGR)


# ---- driver ------------------------------------------------------------------------------------
def render_clock_views(path, out_dir, rig, poses, report, draw_speed=None, trust_roles=False, progress=None,
                       log=print):
    """Render every clock's parameters for every shot. Returns the manifest (also written to disk)."""
    fps, n, draw = report["fps"], report["frames"], report["draw_hand"]
    root = os.path.join(out_dir, "clock_views")
    manifest = dict(video=report["video"], fps=fps, draw_hand=draw, clocks=[], camera_notes={})
    if not report["shots"]:
        return manifest
    frames = Frames(path, rig)
    th = report["height"] // rig.rows
    tw = report["width"] // rig.cols
    k0 = shot_frames(report["shots"][0], fps, n, draw_speed)
    bodies = {v.name: Body(poses[v.name], draw, fps, k0["F"]) for v in rig.views if v.name in poses}
    clock_view, cam_notes = assign_clocks(rig, bodies, draw, k0["F"], trust_roles)
    manifest["camera_notes"] = cam_notes
    for msg in cam_notes.values():
        log(f"  clock views: {msg}")
    views = {v.name: v for v in rig.views}
    total = sum(len(c["params"]) for c in CLOCKS.values()) * len(report["shots"])
    done = 0
    video = os.path.splitext(report["video"])[0]
    for clock, spec in CLOCKS.items():
        vname = clock_view.get(clock)
        entry = dict(clock=clock, label=f"{clock} o'clock", view=spec["view"], tile=vname, params=[])
        manifest["clocks"].append(entry)
        d = os.path.join(root, f"{clock:02d}_oclock")
        for sub in ("png", "tif", "preview"):
            os.makedirs(os.path.join(d, sub), exist_ok=True)
        for shot in report["shots"]:
            k = shot_frames(shot, fps, n, draw_speed)
            for pid in spec["params"]:
                name, phase, what = PARAMS[pid]
                item = dict(id=pid, name=name, phase=phase, what=what, shot=shot["shot"])
                done += 1
                if progress:
                    progress(done / total)
                if vname is None:
                    item.update(status="no_camera", notes=[f"no {spec['role']} camera in this recording"])
                    entry["params"].append(item)
                    continue
                body = bodies[vname]
                sw = np.nanmedian(np.linalg.norm(body.xy[:, PAIRS["sh"][0]] - body.xy[:, PAIRS["sh"][1]], axis=1))
                if not np.isfinite(sw) or sw < 5:  # side views: shoulders overlap -> use trunk length
                    sw = 0.5 * np.nanmedian(np.linalg.norm(body.xy[:, 11] - body.xy[:, 23], axis=1))
                ctx = dict(body=body, k=k, frames=frames, view=views[vname], th=th, tw=tw, sw=float(sw), fps=fps,
                           draw=draw, clock=clock)
                try:
                    img, legend, frame, notes = RENDER[pid](ctx)
                except Exception as e:  # one bad parameter must not sink the rest
                    log(f"  clock views: {pid} @ {clock} o'clock failed: {type(e).__name__}: {e}")
                    item.update(status="error", notes=[f"{type(e).__name__}: {e}"])
                    entry["params"].append(item)
                    continue
                page = compose(img, pid, clock, video, frame, fps, legend, notes, vname)
                stem = pid if len(report["shots"]) == 1 else f"{pid}_s{shot['shot']}"
                rel = {ext: f"clock_views/{clock:02d}_oclock/{ext}/{stem}.{ext if ext != 'preview' else 'jpg'}"
                       for ext in ("png", "tif", "preview")}
                imwrite(os.path.join(out_dir, rel["png"]), page, [cv2.IMWRITE_PNG_COMPRESSION, 6])
                stale_tif = os.path.join(out_dir, rel["tif"])  # TIFFs are made on first download
                if os.path.exists(stale_tif):
                    os.remove(stale_tif)
                prev = cv2.resize(page, (1440, int(1440 * page.shape[0] / page.shape[1])), interpolation=cv2.INTER_AREA)
                imwrite(os.path.join(out_dir, rel["preview"]), prev, [cv2.IMWRITE_JPEG_QUALITY, 88])
                item.update(status="ok", frame=int(frame), time_s=round(frame / fps, 3), files=rel,
                            legend=[t for _, _, t in legend], notes=notes, size=[page.shape[1], page.shape[0]])
                entry["params"].append(item)
    frames.close()
    write_json(os.path.join(root, "manifest.json"), manifest)
    return manifest


TIFF_PARAMS = [cv2.IMWRITE_TIFF_COMPRESSION, 5, cv2.IMWRITE_TIFF_RESUNIT, 2,
               cv2.IMWRITE_TIFF_XDPI, 300, cv2.IMWRITE_TIFF_YDPI, 300]


def ensure_tiff(png_path, tif_path):
    """Write the 300 dpi LZW TIFF of a clock-view still from its lossless PNG, once."""
    if not os.path.exists(tif_path):
        tmp = f"{tif_path}.{os.getpid()}-{threading.get_ident()}.tmp.tif"
        imwrite(tmp, imread(png_path), TIFF_PARAMS)
        os.replace(tmp, tif_path)


def main():
    """Re-render clock views for an existing analysis folder: python -m phasekit.kinovea <out_dir> <video>"""
    import argparse
    import pandas as pd
    from .pipeline import rig_from_json
    ap = argparse.ArgumentParser(description=main.__doc__)
    ap.add_argument("out_dir")
    ap.add_argument("video")
    ap.add_argument("--only", help="comma-separated parameter IDs to render (debug)")
    a = ap.parse_args()
    lay = read_json(os.path.join(a.out_dir, "layout.json"))
    rig = rig_from_json(lay["rig"])
    report = read_json(os.path.join(a.out_dir, "phases.json"))
    poses = dict(np.load(os.path.join(a.out_dir, "pose.npz")))
    poses.pop("_rois", None)
    sp = pd.read_csv(os.path.join(a.out_dir, "frames.csv"))["draw_hand_speed_sw_s"].to_numpy()
    if a.only:
        keep = set(a.only.split(","))
        for c in CLOCKS.values():
            c["params"] = [p for p in c["params"] if p in keep]
    m = render_clock_views(a.video, a.out_dir, rig, poses, report, sp)
    for c in m["clocks"]:
        print(c["label"], c["tile"], [(p["id"], p["status"]) for p in c["params"]])


if __name__ == "__main__":
    main()
