"""Biomechanical signals from multi-view 2D pose.

Every view gives its own estimate of each signal in body-relative units
(shoulder widths, degrees). Views are then fused with a visibility-weighted
median after rescaling each view to its own robust range, so a single
occluded or mis-tracked camera cannot drive the result.
"""
import numpy as np
from scipy.signal import savgol_filter

NOSE, MOUTH_L, MOUTH_R = 0, 9, 10
SH = {"L": 11, "R": 12}
EL = {"L": 13, "R": 14}
WR = {"L": 15, "R": 16}
HIP = {"L": 23, "R": 24}

VIS_MIN = 0.3


def _interp(x):
    """Linearly fill NaNs (short tracking dropouts); edges held constant."""
    x = np.asarray(x, float).copy()
    ok = np.isfinite(x)
    if ok.sum() < 2:
        return x
    idx = np.arange(len(x))
    x[~ok] = np.interp(idx[~ok], idx[ok], x[ok])
    return x


def smooth(x, fps, win_s):
    w = max(5, int(round(win_s * fps)) | 1)
    x = _interp(x)
    return savgol_filter(x, w, 2) if np.isfinite(x).all() and len(x) > w else x


def detect_handedness(poses):
    """Return 'R' for a right-handed archer (draws with right hand, bow in left).

    At full draw the draw wrist sits at the face while the bow wrist is an arm's
    length away; we compare wrist-to-nose distance over the most-spread frames.
    """
    votes = []
    for a in poses.values():
        dl = np.linalg.norm(a[:, WR["L"], :2] - a[:, NOSE, :2], axis=1)
        dr = np.linalg.norm(a[:, WR["R"], :2] - a[:, NOSE, :2], axis=1)
        spread = np.abs(dl - dr)
        ok = np.isfinite(spread)
        if ok.sum() < 30:
            continue
        top = spread >= np.nanpercentile(spread, 90)
        votes.append(np.nanmedian(dl[top] - dr[top]))  # >0: left wrist far -> bow in left hand
    return "R" if np.nansum(np.sign(votes)) >= 0 else "L"


def view_signals(a, draw, fps):
    """Per-view raw signals. a: (T,33,4) tile-pixel landmarks."""
    bow = "L" if draw == "R" else "R"
    xy, vis = a[..., :2], a[..., 3]
    sw = np.nanmedian(np.linalg.norm(xy[:, SH["L"]] - xy[:, SH["R"]], axis=1))  # clip-level scale

    def pt(i):
        return xy[:, i].copy()

    wd, wb = pt(WR[draw]), pt(WR[bow])
    sb, hip_mid = pt(SH[bow]), (xy[:, HIP["L"]] + xy[:, HIP["R"]]) / 2
    sh_mid = (xy[:, SH["L"]] + xy[:, SH["R"]]) / 2
    face = (xy[:, MOUTH_L] + xy[:, MOUTH_R] + xy[:, NOSE]) / 3

    # Bow-arm elevation: angle between trunk-down vector and shoulder->wrist (0 = hanging, 90 = horizontal)
    trunk_down = hip_mid - sh_mid
    arm = wb - sb
    cosang = np.sum(trunk_down * arm, 1) / (np.linalg.norm(trunk_down, axis=1) * np.linalg.norm(arm, axis=1))
    elev = np.degrees(np.arccos(np.clip(cosang, -1, 1)))

    raw_v = np.linalg.norm(np.gradient(_interp_xy(wd), axis=0), axis=1) * fps / sw
    raw_vb = np.linalg.norm(np.gradient(_interp_xy(wb), axis=0), axis=1) * fps / sw
    v = lambda *ids: np.nanmin(np.stack([vis[:, i] for i in ids]), 0)
    d, b = WR[draw], WR[bow]
    sig = dict(
        draw_len=np.linalg.norm(wd - wb, axis=1) / sw,          # string-hand to bow-hand separation
        hand_face=np.linalg.norm(wd - face, axis=1) / sw,       # draw hand to anchor (face)
        bow_elev=elev,                                          # bow-arm elevation, deg
        draw_speed=raw_v,                                       # draw-hand speed, shoulder widths / s
        bow_speed=raw_vb,                                       # bow-hand speed
    )
    # per-signal reliability = weakest landmark the signal depends on
    weight = dict(draw_len=v(d, b), hand_face=v(d, NOSE), bow_elev=v(SH[bow], b, HIP["L"], HIP["R"]),
                  draw_speed=v(d), bow_speed=v(b))
    return sig, weight


def _interp_xy(p):
    return np.stack([_interp(p[:, 0]), _interp(p[:, 1])], 1)


def fuse(sigs, weights, key, views, min_overlap=60, calibrate=True):
    """Cross-view calibrated, visibility-weighted fusion of one signal.

    The view with the highest mean reliability is the reference. Every other
    view is mapped onto it with a linear fit over frames where both are
    reliable (removes projection/scale differences between cameras), then
    frames are combined as a reliability-weighted mean. Views that never
    overlap the reference reliably are dropped.
    """
    views = [v for v in views if v in sigs]
    W = {v: np.where(np.isfinite(sigs[v][key]) & (weights[v][key] >= VIS_MIN), weights[v][key], 0) for v in views}
    ref = max(views, key=lambda v: W[v].mean())
    if not calibrate:  # already in common physical units: weighted median per frame
        X = np.stack([np.nan_to_num(sigs[v][key]) for v in views])
        Wm = np.stack([W[v] for v in views])
        out = np.full(X.shape[1], np.nan)
        for t in np.flatnonzero(Wm.sum(0) > 0):
            o = np.argsort(X[:, t])
            cw = np.cumsum(Wm[o, t])
            out[t] = X[o, t][np.searchsorted(cw, cw[-1] / 2)]
        return out, dict(reference="weighted-median", views=views, coverage=round(float(np.isfinite(out).mean()), 3))
    num = np.where(W[ref] > 0, sigs[ref][key] * W[ref], 0.0)
    den = W[ref].copy()
    used = {ref: (1.0, 0.0)}
    for v in views:
        if v == ref:
            continue
        both = (W[v] > 0) & (W[ref] > 0)
        if both.sum() < min_overlap:
            continue
        a, c = np.polyfit(sigs[v][key][both], sigs[ref][key][both], 1)
        if a <= 0:  # opposite trend in this projection -> not a usable proxy
            continue
        used[v] = (a, c)
        num += np.where(W[v] > 0, (a * np.nan_to_num(sigs[v][key]) + c) * W[v], 0)
        den += W[v]
    out = np.where(den > 0, num / np.maximum(den, 1e-9), np.nan)
    return out, dict(reference=ref, views={k: [round(float(a), 3), round(float(c), 3)] for k, (a, c) in used.items()},
                     coverage=round(float((den > 0).mean()), 3))


# Which camera roles carry each signal well. Draw length and hand-to-face lie along the
# arrow line, which a side (6/12 o'clock) camera sees end-on; arm elevation is in the
# frontal plane, which an overhead camera sees end-on.
SIGNAL_ROLES = {
    "draw_len": ["overhead", "front", "rear"],
    "hand_face": ["overhead", "front", "rear"],
    "bow_elev": ["front", "rear", "side"],
    "draw_speed": ["overhead", "rear", "front"],
    "bow_speed": ["overhead", "rear", "front"],
}


def views_for(key, roles):
    """Views whose role suits signal `key`; all views if none match (unusual rigs)."""
    v = [name for name, role in roles.items() if role in SIGNAL_ROLES[key]]
    return v or list(roles)


def drop_glitches(a, max_torso_sw=0.5, max_wrist_sw=1.5):
    """Blank frames where the body jumps implausibly far in one frame (tracker glitches, often
    on a clip's last frame). In 33 ms the torso never moves half a shoulder width, and even
    the release recoil moves a wrist well under 1.5 shoulder widths."""
    a = a.copy()
    sw = np.nanmedian(np.linalg.norm(a[:, SH["L"], :2] - a[:, SH["R"], :2], axis=1))
    sw = max(sw, 1e-6) if np.isfinite(sw) else 1.0

    def jump(ids):
        return np.nanmax(np.linalg.norm(np.diff(a[:, ids, :2], axis=0), axis=2), axis=1) / sw

    with np.errstate(all="ignore"):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            j = np.maximum(jump([SH["L"], SH["R"], HIP["L"], HIP["R"]]) / max_torso_sw,
                           jump([WR["L"], WR["R"]]) / max_wrist_sw)
    bad = np.zeros(len(a), bool)
    for i in np.flatnonzero(j > 1):
        # frame i+1 is the outlier if it also jumps back (spike) or if it is the last frame
        if i + 1 == len(a) - 1 or (i + 1 < len(j) and j[i + 1] > 1):
            bad[i + 1] = True
    a[bad] = np.nan
    return a, int(bad.sum())


def build(poses, fps, smooth_s, roles, draw=None):
    """roles: view name -> camera role (front / rear / side / overhead)."""
    poses = {k: drop_glitches(a)[0] for k, a in poses.items()}
    draw = draw or detect_handedness(poses)
    sigs, weights = {}, {}
    for k, a in poses.items():
        sigs[k], weights[k] = view_signals(a, draw, fps)
    S, meta = {}, {}
    for key in SIGNAL_ROLES:
        views = views_for(key, roles)
        S[key], meta[key] = fuse(sigs, weights, key, views, calibrate=not key.endswith("speed"))
    for key in ("draw_len", "hand_face", "bow_elev"):
        S[key + "_s"] = smooth(S[key], fps, smooth_s)
    S["draw_speed_s"] = smooth(S["draw_speed"], fps, smooth_s)
    S["hands_speed_s"] = smooth(np.nan_to_num(S["draw_speed"]) + np.nan_to_num(S["bow_speed"]), fps, smooth_s)
    return S, meta, draw
