"""Rig layout, phase taxonomy and rule thresholds.

All biomechanical thresholds are expressed in body-relative units
(shoulder widths, degrees, fractions of the shot's own range) so that they
transfer across archers, camera distances and resolutions.
"""
from dataclasses import dataclass, field

# 8-step model (Lee & Hwang, 2025, Front. Psychol.) grouped into 4 macro phases.
STEPS = [
    "Stance",
    "Nocking",
    "Hook & Grip",
    "Pre-draw",
    "Full draw",
    "Aiming & Expansion",
    "Release",
    "Follow-through",
]
MACRO = {
    "Stance": "Preparation",
    "Nocking": "Preparation",
    "Hook & Grip": "Drawing & Anchoring",
    "Pre-draw": "Drawing & Anchoring",
    "Full draw": "Drawing & Anchoring",
    "Aiming & Expansion": "Aiming & Release",
    "Release": "Aiming & Release",
    "Follow-through": "Post-shot",
}
# BGR colours, one per step: validated categorical palette in fixed slot order
# (adjacent steps are CVD-separable; the web UI uses the same hex values).
COLORS = {
    "Stance": (214, 120, 42),  # #2a78d6
    "Nocking": (52, 104, 235),  # #eb6834
    "Hook & Grip": (122, 175, 27),  # #1baf7a
    "Pre-draw": (0, 161, 237),  # #eda100
    "Full draw": (164, 123, 232),  # #e87ba4
    "Aiming & Expansion": (0, 131, 0),  # #008300
    "Release": (167, 58, 74),  # #4a3aa7
    "Follow-through": (72, 73, 227),  # #e34948
}


@dataclass
class View:
    name: str
    origin: tuple  # (y, x) of the tile's top-left corner in the mosaic, as fractions
    roi: tuple     # (x0, y0, x1, y1) archer region inside the tile, fractions of tile size
    role: str = ""  # camera role: front / rear / side / overhead (drives signal-view selection)


@dataclass
class Rig:
    """Mosaic layout of a multi-camera recording (default: RingShot 2x2)."""
    rows: int = 2
    cols: int = 2
    views: list = field(default_factory=lambda: [
        View("rear_oblique", (0, 0), (0.15, 0.0, 0.72, 1.0), "side"),
        View("overhead",     (0, 1), (0.0, 0.0, 1.0, 1.0), "overhead"),
        View("front",        (1, 0), (0.45, 0.0, 1.0, 1.0), "front"),
        View("rear",         (1, 1), (0.0, 0.0, 0.76, 1.0), "rear"),
    ])
    pose_width: int = 720  # ROI crops are resized to this width before pose inference


@dataclass
class Rules:
    smooth_s: float = 0.20          # Savitzky-Golay window for kinematic signals
    min_step_s: float = 0.15        # minimum duration of any detected step
    # Preparation
    stance_motion_k: float = 3.0    # hand-activity onset = baseline + k * MAD
    engage_sw: float = 1.1          # draw length below this -> both hands on bow/string (set position)
    min_activity_sw_s: float = 0.25 # hand speed below this is never a manipulation burst (tracker jitter)
    activity_window_s: float = 1.0  # rolling-median window for hand activity during preparation
    # Raise / draw
    raised_margin_deg: float = 20.0 # bow arm within this of its aiming elevation at clip start -> already raised
    raise_level_frac: float = 0.12  # raise onset: bow arm rises above rest + 12% of the rest->aim range
    draw_onset_frac: float = 0.15   # draw onset: draw-length velocity > 15% of its peak
    onset_hold_s: float = 0.50      # pause >= 0.5 s ends a movement; shorter dips are mid-draw hesitations
    anchor_frac: float = 0.95       # anchor: draw length within 95% of onset->plateau rise ...
    anchor_speed_frac: float = 0.15 # ... and draw-length velocity < 15% of its peak
    # Release
    release_search_s: float = 1.0   # ignore jerk spikes closer than this to the anchor
    release_energy_z: float = 6.0   # a decisive draw-hand pixel burst exceeds this robust z ...
    release_energy_ratio: float = 3.0  # ... and this multiple of (1 + its pre-release level)
    release_rise_s: float = 0.30    # string loss is searched on the burst's rising edge, <= this before its peak
    tail_guard_s: float = 0.3       # ignore the clip's last frames (encoder glitches) when locating release
    release_window_s: float = 0.20  # release step = release frame .. +200 ms (string/hand recoil)
    shot_min_hold_s: float = 1.0    # for multi-shot segmentation: minimum full-draw hold
    plateau_frac: float = 0.60      # draw length above 60% of recording range = at/near full draw
    draw_max_s: float = 5.0         # final draw ramp is searched in the 5 s before reaching the plateau
