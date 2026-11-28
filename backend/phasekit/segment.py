"""Rule-based, order-constrained phase segmentation.

Strategy: detect the most reliable landmarks of the shot cycle first and
work outwards, so each boundary is searched only inside the window the
previous one allows (the 8-step order is enforced by construction):

    full-draw plateau -> release -> draw ramp (onset, anchor)
        -> raise onset -> preparation split (stance / nocking / hook)

Every boundary is an explicit biomechanical criterion (README, "Phase
definitions") so a coach can audit or retune it in config.Rules.
"""
import numpy as np
from scipy.ndimage import median_filter
from scipy.signal import medfilt

from .config import STEPS, Rules
from .signals import smooth


def _mad(x):
    x = x[np.isfinite(x)]
    return np.median(np.abs(x - np.median(x))) * 1.4826 + 1e-9


def _first(cond, start=0, stop=None):
    idx = np.flatnonzero(cond[start:stop])
    return start + int(idx[0]) if len(idx) else None


def _last(cond, start=0, stop=None):
    idx = np.flatnonzero(cond[start:stop])
    return start + int(idx[-1]) if len(idx) else None


def _runs(mask, fps, bridge_s=0.0, min_s=0.0):
    """Contiguous True runs, bridging gaps shorter than bridge_s, keeping runs >= min_s."""
    runs, start = [], None
    for i, h in enumerate(np.append(mask, False)):
        if h and start is None:
            start = i
        elif not h and start is not None:
            runs.append([start, i])
            start = None
    merged = []
    for r in runs:
        if merged and (r[0] - merged[-1][1]) / fps < bridge_s:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [tuple(r) for r in merged if (r[1] - r[0]) / fps >= min_s]


def _onset(v, pk, frac, a, hold):
    """Walk back from velocity peak `pk` to the movement onset: the frame after which
    velocity stays above frac*peak, tolerating dips shorter than `hold` frames."""
    thr = frac * v[pk]
    i, below = pk, 0
    while i > a:
        below = below + 1 if v[i - 1] <= thr else 0
        if below >= hold:
            return i - 1 + hold
        i -= 1
    return a


def _robust_fill(x):
    """Raw (unsmoothed) fused signal with NaNs interpolated and single-frame spikes removed."""
    x = np.asarray(x, float).copy()
    ok = np.isfinite(x)
    if ok.sum() < 2:
        return np.zeros_like(x)
    i = np.arange(len(x))
    x[~ok] = np.interp(i[~ok], i[ok], x[ok])
    return medfilt(x, 3)


def _norm01(x):
    lo, hi = np.nanpercentile(x, [2, 98])
    return (x - lo) / (hi - lo + 1e-9)


def find_shots(S, fps, rules: Rules):
    """Split a recording into shot windows around full-draw plateaus.

    Plateau = draw length above 60% of the recording's range for at least
    `shot_min_hold_s` (dropouts < 0.5 s bridged). The threshold is deliberately
    not near the top: after string loss the draw hand flies back past the
    anchor, so post-release separation exceeds the aiming hold. The plateau
    therefore spans hold + release + follow-through; release is located inside
    it. Windows are cut halfway between consecutive plateaus.
    """
    D01 = _norm01(S["draw_len_s"])
    runs = _runs(D01 > rules.plateau_frac, fps, bridge_s=0.5, min_s=rules.shot_min_hold_s)
    if not runs:
        return []
    cuts = [0] + [(runs[k][1] + runs[k + 1][0]) // 2 for k in range(len(runs) - 1)] + [len(D01)]
    return [(cuts[k], cuts[k + 1], runs[k]) for k in range(len(runs))]


def segment_shot(S, fps, a, b, plateau, rules: Rules):
    """Return (events: name -> frame, notes) for one shot window [a, b)."""
    D, E = S["draw_len_s"], S["bow_elev_s"]
    p0, p1 = plateau
    ev, notes = {}, {}

    # ---- 1. Release ------------------------------------------------------------------
    # At string loss the draw hand leaves the face and flies back: draw-hand-to-face distance
    # and draw length step up and stay up (a let-down instead shortens the draw). Coarse
    # location = largest sustained step of both; the last frames of a clip are excluded
    # because encoders often leave a corrupt/duplicated final frame.
    end = max(p0 + 2, b - int(rules.tail_guard_s * fps))
    s0 = min(p0 + int(rules.release_search_s * fps), end - 2)
    HF = _robust_fill(S["hand_face"])
    DL = _robust_fill(S["draw_len"])
    w1, w2 = int(0.07 * fps) + 1, int(0.5 * fps)
    step = np.full(len(HF), -np.inf)
    for t in range(max(s0, w2 + 1), min(end, len(HF) - w2)):
        step[t] = ((np.median(HF[t + w1:t + w2]) - np.median(HF[t - w2:t - w1])) +
                   (np.median(DL[t + w1:t + w2]) - np.median(DL[t - w2:t - w1])))
    if np.isfinite(step[s0:end]).any():
        r = s0 + int(np.argmax(step[s0:end]))
        notes["release"] = f"pose: draw hand leaves the anchor (step {step[r]:.2f} SW) near frame {r}"
    else:  # very short window: fall back to the hand-speed peak
        raw = medfilt(np.nan_to_num(S["draw_speed"]) + np.nan_to_num(S["bow_speed"]), 5)
        r = s0 + int(np.argmax(raw[s0:end]))
        notes["release"] = f"pose: hand-speed peak at frame {r}"
    # Refinement. String loss is the largest *relative* jump in draw-hand pixel motion: the hand
    # may already be moving a little (expansion, clicker) and the burst keeps growing for a few
    # frames as the hand recoils, so neither the peak nor a fixed fraction of it transfers between
    # archers; max delta log(1 + z) on the rising edge is scale-free. The burst is used only when
    # it is decisive (well above its own pre-release level); under strong lighting flicker or
    # motion blur it is not, and the draw-hand speed peak of the recoil is used instead.
    r0 = r
    refined = False
    if "draw_energy" in S:
        lo, hi = max(s0, r - int(0.5 * fps)), min(end, r + int(0.7 * fps))
        ez = S["draw_energy"][lo:hi]
        pre = S["draw_energy"][max(s0, lo - int(1.0 * fps)):lo]
        base = np.nanmedian(np.clip(pre, 0, None)) if np.isfinite(pre).any() else 0.0
        if len(ez) > 2 and np.isfinite(ez).any():
            ez = _robust_fill(ez) if np.isnan(ez).any() else ez
            pk = int(np.nanargmax(ez))
            decisive = ez[pk] >= rules.release_energy_z and ez[pk] >= rules.release_energy_ratio * (1 + base)
            L = np.log1p(np.clip(ez, 0, None))
            k0 = max(0, pk - int(rules.release_rise_s * fps))
            if decisive and pk > k0:
                r = lo + k0 + 1 + int(np.argmax(np.diff(L)[k0:pk]))
                refined = True
                notes["release"] += (f"; decisive draw-hand pixel burst (peak z={ez[pk]:.1f} at frame {lo + pk}), "
                                     f"sharpest rise into frame {r}")
            else:
                notes["release"] += (f"; pixel burst not decisive (peak z={ez[pk]:.1f} vs pre-release "
                                     f"level {base:.1f}: lighting flicker / blur)")
    if not refined:
        sp = medfilt(np.nan_to_num(S["draw_speed"]), 3)
        lo, hi = max(s0, r0 - int(0.2 * fps)), min(end, r0 + int(0.5 * fps))
        r = lo + int(np.argmax(sp[lo:hi]))
        notes["release"] += f"; draw-hand recoil speed peak {sp[r]:.2f} SW/s at frame {r}"
    ev["release"] = r
    ev["follow_onset"] = min(r + int(rules.release_window_s * fps), b - 1)

    # ---- 2. Draw ramp: onset of the final draw and anchor ------------------------------
    # Plateau level = draw length held during aiming; ramp = final continuous lengthening.
    k = int(0.5 * fps) | 1
    Dl = smooth(medfilt(_robust_fill(D), k), fps, 0.5)
    P = np.nanmedian(Dl[p0:r])
    dD = np.gradient(Dl) * fps
    reach = _first(Dl >= P - 0.05 * (P - np.nanpercentile(Dl[a:p0], 10)), a, r) or p0
    w0 = max(a, reach - int(rules.draw_max_s * fps))
    pk = w0 + int(np.nanargmax(dD[w0:reach + 1]))
    on = _onset(dD, pk, rules.draw_onset_frac, a, int(rules.onset_hold_s * fps))
    ev["draw_onset"] = on
    # Anchor: draw length within anchor_frac of the onset->plateau rise AND lengthening has stopped.
    lvl = Dl[on] + rules.anchor_frac * (P - Dl[on])
    A = _first((Dl >= lvl) & (dD < rules.anchor_speed_frac * dD[pk]), pk, r)
    ev["anchor"] = A if A is not None else reach
    notes["draw"] = (f"draw length {Dl[on]:.2f} -> {P:.2f} shoulder widths; "
                     f"peak draw rate {dD[pk]:.2f} SW/s at frame {pk}")

    # ---- 3. Raise onset (start of pre-draw) -------------------------------------------
    k = int(0.5 * fps) | 1
    El = smooth(medfilt(_robust_fill(E), k), fps, 1.0)  # median filter: kill tracking glitches
    e_hi = np.nanmedian(El[ev["anchor"]:r])
    e_start = np.nanmedian(El[a:a + int(0.3 * fps) + 1])
    if on - a < int(0.5 * fps) or e_start > e_hi - rules.raised_margin_deg:
        # Recording starts with the bow arm already up: the raise (and everything before it)
        # happened before the clip.
        ev["raise_onset"] = a
        notes["raise"] = (f"bow arm already raised at clip start ({e_start:.0f} deg vs {e_hi:.0f} deg at aim) "
                          "-> the raise happened before the recording (Pre-draw not observed)")
    else:
        # Raise onset = the bow arm leaves the level it was held at just before the lift: last
        # frame before the raise passes 25% of its range where elevation is still within
        # raise_level_frac of that pre-lift level. A level crossing handles fast lifts and very
        # slow gradual raises alike, and is not pulled early by a tracker bump as a velocity
        # peak is; the pre-lift reference ignores the arm hanging lower while nocking.
        e_min = np.nanpercentile(El[a:on], 5)
        # start of the *sustained* climb: last time below 25% of the range before the draw
        # (a brief lift-and-lower while setting the grip must not count as the raise)
        q = (_last(El <= e_min + 0.25 * (e_hi - e_min), a, on) or a) + 1
        rest = np.nanmedian(El[max(a, q - int(2 * fps)):q + 1])
        lvl = rest + rules.raise_level_frac * (e_hi - rest)
        ev["raise_onset"] = _last(El <= lvl, a, q + 1) or a
        notes["raise"] = (f"bow arm held at {rest:.0f} deg before the lift -> {e_hi:.0f} deg at aim; leaves that "
                          f"level (> {lvl:.0f} deg) at frame {ev['raise_onset']}")

    # ---- 4. Preparation: stance / nocking / hook & grip --------------------------------
    # Hand activity = 1 s rolling median of both hands' speed (ignores sub-second blips such as a
    # finger re-set or a short tracker swap). Active periods before the raise are arrow handling
    # (Nocking); the final settled period with both hands on bow/string before the raise is
    # Hook & Grip (hook set, grip settled, head turning to the target); anything before the first
    # active period is Stance. A clip that starts settled (arrow already nocked, hook set) gets
    # zero-length Stance/Nocking.
    warm = a + int(0.3 * fps)  # skip tracker warm-up
    ro = ev["raise_onset"]
    act = median_filter(np.nan_to_num(S["hands_speed_s"]), size=int(rules.activity_window_s * fps) | 1, mode="nearest")
    seg = act[warm:ro]
    if len(seg) < int(1.0 * fps):
        bursts = []  # nothing (or too little) before the raise to analyse
    else:
        quiet = seg[seg <= np.percentile(seg, 50)]  # baseline from the calmer half of preparation
        thr = max(np.median(quiet) + rules.stance_motion_k * _mad(quiet), rules.min_activity_sw_s)
        bursts = [(warm + s_, warm + e_) for s_, e_ in _runs(seg > thr, fps, bridge_s=1.0, min_s=0.3)]
    # activity that runs into the raise is the raise itself
    bursts = [bb for bb in bursts if bb[1] < ro - int(0.3 * fps)]
    Dprep = _robust_fill(S["draw_len"])
    engaged = Dprep[a:ro] < rules.engage_sw if ro > a else np.zeros(1, bool)
    if bursts:
        # a clip that begins mid-handling has no observable Stance
        ev["nock_onset"] = a if bursts[0][0] <= warm + int(0.2 * fps) else bursts[0][0]
        ev["hook_onset"] = bursts[-1][1]
        msg = (f"{len(bursts)} arrow-handling period(s) before the raise, last ending at frame {bursts[-1][1]}; "
               "the settled hold that follows is Hook & Grip")
    else:
        ev["nock_onset"] = ev["hook_onset"] = a
        msg = ("no hand manipulation before the raise and hands already together on bow/string"
               if engaged.mean() > 0.8 else "no hand manipulation detected before the raise")
        msg += " -> recording starts after nocking (Stance/Nocking not observed)"
    ev["hook_onset"] = min(ev["hook_onset"], ro)
    notes["preparation"] = (msg + "; stance/nocking/hook split is inferred from whole-arm hand activity "
                            "(finger-level hooking is below pose resolution) -> lowest-confidence boundaries")
    return ev, notes


def labels_from_events(n, a, b, ev, labels=None):
    if labels is None:
        labels = [None] * n
    order = [("Stance", a), ("Nocking", ev["nock_onset"]), ("Hook & Grip", ev["hook_onset"]),
             ("Pre-draw", ev["raise_onset"]), ("Full draw", ev["draw_onset"]),
             ("Aiming & Expansion", ev["anchor"]), ("Release", ev["release"]),
             ("Follow-through", ev["follow_onset"])]
    for k in range(1, len(order)):  # enforce monotonic order
        order[k] = (order[k][0], max(order[k][1], order[k - 1][1]))
    for k, (name, s) in enumerate(order):
        e = order[k + 1][1] if k + 1 < len(order) else b
        for i in range(s, e):
            labels[i] = name
    assert STEPS == [o[0] for o in order]
    return labels


def confidence():
    """Qualitative reliability of each detected step start, from what the cue can resolve.

    High: a sharp, large kinematic event visible in several views. Low: inferred from
    whole-arm hand activity, because finger-level actions are below body-pose resolution.
    """
    return {
        "Stance": "low",
        "Nocking": "low",
        "Hook & Grip": "low",
        "Pre-draw": "medium",
        "Full draw": "high",
        "Aiming & Expansion": "high",
        "Release": "high",
        "Follow-through": "high",
    }
