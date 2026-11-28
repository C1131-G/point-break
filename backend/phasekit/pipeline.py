"""End-to-end analysis of one recording, shared by the CLI (app.py) and the web backend.

Stages and their share of the progress bar:
    layout 0-4%  ->  pose 4-74%  ->  hand motion 74-84%  ->  segmentation 84-86%  ->  render 86-93%
    ->  Kinovea clock views 93-100%

Everything expensive is cached in the output folder (pose.npz is keyed on the tile ROIs,
motion.npz covers every view), so re-analysing with different camera roles or handedness
only re-runs fusion, segmentation and rendering.
"""
import json
import os

import numpy as np
import pandas as pd

from .config import STEPS, MACRO, COLORS, Rig, View, Rules
from . import layout as layoutmod, pose as posemod, signals as sigmod, segment, render, motion, kinovea

SIGNAL_COLUMNS = {"draw_len_s": "draw_length_sw", "hand_face_s": "draw_hand_face_sw", "bow_elev_s": "bow_arm_elev_deg",
                  "draw_speed_s": "draw_hand_speed_sw_s", "hands_speed_s": "hands_speed_sw_s",
                  "draw_energy": "draw_hand_pixel_energy_z", "bow_energy": "bow_hand_pixel_energy_z"}


def rig_to_json(rig):
    return dict(rows=rig.rows, cols=rig.cols, pose_width=rig.pose_width,
                views=[dict(name=v.name, origin=list(v.origin), roi=list(v.roi), role=v.role) for v in rig.views])


def rig_from_json(d):
    return Rig(rows=d["rows"], cols=d["cols"], pose_width=d.get("pose_width", 720),
               views=[View(v["name"], tuple(v["origin"]), tuple(v["roi"]), v["role"]) for v in d["views"]])


def _stage(progress, lo, hi, msg):
    def f(x):
        if progress:
            progress(lo + (hi - lo) * float(x), msg)
    f(0)
    return f


def analyze(path, out_dir, rules=None, roles=None, draw_hand=None, make_video=True, progress=None, log=print,
            pose_workers=None):
    """Analyse one video into out_dir. Returns the phases report (also written to phases.json).

    roles: optional {view name: role} override of the auto-detected camera roles.
    progress: optional callable(fraction 0..1, stage message).
    """
    rules = rules or Rules()
    os.makedirs(out_dir, exist_ok=True)
    P = lambda name: os.path.join(out_dir, name)
    info = posemod.video_info(path)
    fps = info["fps"]
    log(f"[{os.path.basename(path)}] {info['n']} frames @ {fps:.2f} fps, {info['w']}x{info['h']}")

    # ---- 1. Camera layout ---------------------------------------------------------------
    st = _stage(progress, 0.0, 0.04, "Detecting camera views and archer position")
    if os.path.exists(P("layout.json")):
        lay = json.load(open(P("layout.json")))
    else:
        rig, rep = layoutmod.detect(path, log=log)
        lay = dict(rig=rig_to_json(rig), detected={v.name: v.role for v in rig.views}, report=rep)
    if roles:
        for v in lay["rig"]["views"]:
            v["role"] = roles.get(v["name"], v["role"])
    json.dump(lay, open(P("layout.json"), "w"), indent=2)
    rig = rig_from_json(lay["rig"])
    role_of = {v.name: v.role for v in rig.views}
    st(1)

    # ---- 2. Pose -----------------------------------------------------------------------
    st = _stage(progress, 0.04, 0.74, "Tracking body pose in every camera view")
    poses = posemod.extract(path, rig, cache=P("pose.npz"), progress=st, workers=pose_workers)
    n = min(len(a) for a in poses.values())
    poses = {k: a[:n] for k, a in poses.items()}
    tracked = {k: round(float(np.isfinite(a[:, 0, 0]).mean()), 3) for k, a in poses.items()}
    for k, t in tracked.items():
        log(f"  {k} ({role_of[k]}): archer tracked in {100 * t:5.1f}% of frames")

    # ---- 3. Signals + hand motion ------------------------------------------------------
    S, fusion, draw = sigmod.build(poses, fps, rules.smooth_s, role_of, draw=draw_hand)
    st = _stage(progress, 0.74, 0.84, "Measuring hand motion around release")
    E = dict(np.load(P("motion.npz"))) if os.path.exists(P("motion.npz")) else None
    if E is None or "_v2" not in E:  # v2: gain-normalised frames + whole-tile background column
        E = motion.hand_motion_energy(path, rig, poses, draw, progress=st)
        np.savez_compressed(P("motion.npz"), _v2=np.ones(1), **E)
    E.pop("_v2", None)
    e_views = [v for v, r in role_of.items() if r in ("overhead", "front")] or list(role_of)
    S["draw_energy"], S["bow_energy"] = motion.fuse_energy(E, e_views)
    glitch = np.zeros(n, bool)  # frames blanked as tracker glitches in any view: patch position unreliable
    for a in poses.values():
        glitch |= np.isnan(sigmod.drop_glitches(a)[0][:, 0, 0]) & np.isfinite(a[:, 0, 0])
    for k in ("draw_energy", "bow_energy"):
        S[k] = np.where(glitch[:len(S[k])], np.nan, S[k])
    log(f"  archer: {'right' if draw == 'R' else 'left'}-handed (draw hand = {draw})")

    # ---- 4. Segmentation ---------------------------------------------------------------
    st = _stage(progress, 0.84, 0.86, "Segmenting the shot cycle into phases")
    shots = segment.find_shots(S, fps, rules)
    log(f"  shots detected: {len(shots)}")
    labels = [None] * n
    report = dict(video=os.path.basename(path), fps=fps, frames=n, duration_s=round(n / fps, 3),
                  width=info["w"], height=info["h"], draw_hand=draw, tracking=tracked,
                  layout={v.name: dict(role=v.role, detected=lay["detected"].get(v.name), tile=list(v.origin))
                          for v in rig.views},
                  signal_fusion=fusion, shots=[])
    all_events = {}
    for si, (a, b, plateau) in enumerate(shots, 1):
        ev, notes = segment.segment_shot(S, fps, a, b, plateau, rules)
        segment.labels_from_events(n, a, b, ev, labels)
        steps = []
        for st_name in STEPS:
            idx = [i for i in range(a, b) if labels[i] == st_name]
            if idx:
                steps.append(dict(step=st_name, macro=MACRO[st_name], start_frame=idx[0], end_frame=idx[-1],
                                  start_s=round(idx[0] / fps, 3), end_s=round((idx[-1] + 1) / fps, 3),
                                  duration_s=round(len(idx) / fps, 3)))
        report["shots"].append(dict(shot=si, start_frame=a, end_frame=b - 1,
                                    events={k: int(v) for k, v in ev.items()},
                                    events_s={k: round(v / fps, 3) for k, v in ev.items()},
                                    steps=steps, notes=notes, confidence=segment.confidence(),
                                    hold_s=round((ev["release"] - ev["anchor"]) / fps, 3)))
        all_events.update({k if len(shots) == 1 else f"S{si}:{k}": v for k, v in ev.items()})
        for s in steps:
            log(f"    {s['step']:20s} {s['start_s']:6.2f}s - {s['end_s']:6.2f}s  ({s['duration_s']:.2f}s)")
    if not shots:
        report["warning"] = "No full-draw plateau found: the clip may not contain a complete shot."
    labels = [l or "Stance" for l in labels]
    st(1)

    df = pd.DataFrame(dict(frame=np.arange(n), time_s=np.round(np.arange(n) / fps, 4), step=labels,
                           macro_phase=[MACRO[l] for l in labels]))
    for k, col in SIGNAL_COLUMNS.items():
        df[col] = np.round(S[k][:n], 4)
    df.to_csv(P("frames.csv"), index=False)
    with open(P("phases.json"), "w") as f:
        json.dump(report, f, indent=2)
    render.plot_timeline(S, labels, all_events, fps, P("timeline.png"),
                         title=f"{os.path.splitext(report['video'])[0]} — archery shot phases")

    # ---- 5. Media for the viewer -------------------------------------------------------
    st = _stage(progress, 0.86, 0.93, "Rendering the annotated video")
    keyframes = {}
    for shot in report["shots"]:
        for s in shot["steps"]:
            mid = (s["start_frame"] + s["end_frame"]) // 2
            if s["step"] == "Release":
                mid = s["start_frame"]
            keyframes[f"s{shot['shot']}_{STEPS.index(s['step'])}"] = mid
    render.render_media(path, P("labeled.mp4") if make_video else None, P("thumbs"), rig, poses, labels, S, fps,
                        draw_side=draw, keyframes=keyframes, progress=st)

    # ---- 6. Kinovea clock views (3 / 6 / 9 / 12 o'clock parameter stills) ----------------------
    st = _stage(progress, 0.93, 1.0, "Drawing Kinovea clock-view annotations")
    man = kinovea.render_clock_views(path, out_dir, rig, poses, report, draw_speed=S["draw_speed_s"],
                                     trust_roles=bool(roles), progress=st, log=log)
    report["clock_views"] = {c["clock"]: c["tile"] for c in man["clocks"]}
    with open(P("phases.json"), "w") as f:
        json.dump(report, f, indent=2)
    log(f"  outputs -> {out_dir}")
    return report


def step_colors_hex():
    return {k: "#{2:02x}{1:02x}{0:02x}".format(*c) for k, c in COLORS.items()}
