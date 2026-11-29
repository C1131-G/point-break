"""Annotated video and timeline plot."""
import cv2
import numpy as np
import os
import subprocess

from .config import STEPS, MACRO, COLORS
from .fsutil import cv_path, imwrite, video_capture
from .pose import tiles

SKELETON = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24), (0, 11), (0, 12)]


def _bgr2hex(c):
    b, g, r = c
    return f"#{r:02x}{g:02x}{b:02x}"


def timeline_strip(labels, width, height=40):
    """Colour bar of the step label for every frame."""
    n = len(labels)
    strip = np.zeros((height, width, 3), np.uint8)
    for x in range(width):
        strip[:, x] = COLORS.get(labels[min(n - 1, x * n // width)], (0, 0, 0))
    return strip


def _text(img, txt, org, scale, color, thick=1):
    cv2.putText(img, txt, org, cv2.FONT_HERSHEY_DUPLEX, scale, color, thick, cv2.LINE_AA)


def _draw_pose(frame, rig, poses, i, dw, bw, th, tw, roles):
    for v, _ in tiles(frame, rig):
        oy, ox = v.origin[0] * th, v.origin[1] * tw
        a = poses[v.name][i]
        if np.isfinite(a[0, 0]):
            P = {j: (int(ox + a[j, 0]), int(oy + a[j, 1])) for j in range(33) if a[j, 3] > 0.5}
            for p, q in SKELETON:
                if p in P and q in P:
                    cv2.line(frame, P[p], P[q], (255, 255, 255), 6, cv2.LINE_AA)
                    cv2.line(frame, P[p], P[q], (90, 60, 30), 3, cv2.LINE_AA)
            for j, col in ((dw, (72, 73, 227)), (bw, (214, 120, 42))):
                if j in P:
                    cv2.circle(frame, P[j], 16, (255, 255, 255), -1, cv2.LINE_AA)
                    cv2.circle(frame, P[j], 12, col, -1, cv2.LINE_AA)
        label = f"{roles.get(v.name, v.name)} view"
        (w, h), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_DUPLEX, 1.3, 2)
        cv2.rectangle(frame, (ox + 24, oy + th - 40 - h - 24), (ox + 24 + w + 32, oy + th - 40), (255, 255, 255), -1)
        _text(frame, label, (ox + 40, oy + th - 40 - 12), 1.3, (40, 40, 40), 2)


def render_media(path, out_video, thumbs_dir, rig, poses, labels, signals, fps, scale=0.5, draw_side="R",
                 keyframes=None, progress=None):
    """Annotated mosaic video (light overlay: phase banner, timeline, live signals) and keyframe JPEGs.

    keyframes: {name: frame index}; for each, the front-role tile (with skeleton) is saved as
    thumbs_dir/<name>.jpg so the web viewer can show one still per detected step.
    """
    keyframes = keyframes or {}
    want = {}
    for k, f in keyframes.items():
        want.setdefault(int(f), []).append(k)
    if thumbs_dir:
        os.makedirs(thumbs_dir, exist_ok=True)
    roles = {v.name: v.role for v in rig.views}
    thumb_view = next((v for v in rig.views if v.role == "front"), rig.views[0])
    cap = video_capture(path)
    ok, frame = cap.read()
    H, W = frame.shape[:2]
    th, tw = H // rig.rows, W // rig.cols
    oh, ow = int(H * scale) // 2 * 2, int(W * scale) // 2 * 2
    bar_h, panel_h, ban_h = 48, 84, 64
    writer = None
    encoder = None
    if out_video:
        try:
            import imageio_ffmpeg

            encoder = subprocess.Popen(
                [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo",
                 "-pix_fmt", "bgr24", "-s:v", f"{ow}x{oh + bar_h + panel_h}", "-r", str(fps),
                 "-i", "-", "-an", "-c:v", "libx264", "-crf", "24", "-preset", "fast",
                 "-pix_fmt", "yuv420p", "-movflags", "+faststart", out_video + ".tmp.mp4"],
                stdin=subprocess.PIPE, stderr=subprocess.PIPE,
            )
        except (ImportError, OSError):
            writer = cv2.VideoWriter(cv_path(out_video + ".tmp.mp4"), cv2.VideoWriter_fourcc(*"mp4v"),
                                     fps, (ow, oh + bar_h + panel_h))
    strip = timeline_strip(labels, ow - 32, 20)
    dw = 16 if draw_side == "R" else 15
    bw = 15 if draw_side == "R" else 16
    n = len(labels)
    last = max(want) if want else -1
    i = 0
    while ok and i < n:
        if writer is None and encoder is None and i > last:
            break
        _draw_pose(frame, rig, poses, i, dw, bw, th, tw, roles)
        if i in want and thumbs_dir:
            r, c = thumb_view.origin
            tile = frame[r * th:(r + 1) * th, c * tw:(c + 1) * tw]
            tile = cv2.resize(tile, (720, int(720 * th / tw)), interpolation=cv2.INTER_AREA)
            for k in want[i]:
                imwrite(os.path.join(thumbs_dir, f"{k}.jpg"), tile, [cv2.IMWRITE_JPEG_QUALITY, 85])
        if writer is not None or encoder is not None:
            img = cv2.resize(frame, (ow, oh), interpolation=cv2.INTER_AREA)
            step = labels[i]
            col = COLORS[step]
            # phase banner (white card, colour chip)
            over = img.copy()
            cv2.rectangle(over, (16, 16), (ow - 16, 16 + ban_h), (255, 255, 255), -1)
            img = cv2.addWeighted(over, 0.92, img, 0.08, 0)
            cv2.rectangle(img, (16, 16), (28, 16 + ban_h), col, -1)
            _text(img, f"{STEPS.index(step) + 1}. {step}", (44, 16 + 30), 0.95, (25, 25, 25), 2)
            _text(img, MACRO[step].upper(), (44, 16 + 54), 0.5, (110, 105, 100), 1)
            _text(img, f"{i / fps:6.2f} s   frame {i}", (ow - 250, 16 + 40), 0.6, (90, 90, 90), 1)

            bar = np.full((bar_h, ow, 3), 255, np.uint8)
            bar[14:34, 16:ow - 16] = strip
            x = 16 + int(i * (ow - 32) / n)
            cv2.line(bar, (x, 6), (x, bar_h - 6), (30, 30, 30), 3)

            panel = np.full((panel_h, ow, 3), 250, np.uint8)
            vals = [("Draw length", signals["draw_len_s"][i], 3.0, "{:.2f} SW"),
                    ("Draw hand to face", signals["hand_face_s"][i], 3.0, "{:.2f} SW"),
                    ("Bow-arm elevation", signals["bow_elev_s"][i], 180.0, "{:.0f} deg"),
                    ("Draw-hand speed", signals["draw_speed_s"][i], 6.0, "{:.2f} SW/s")]
            cw = (ow - 32) // len(vals)
            for k, (name, v, vmax, fmt) in enumerate(vals):
                x0 = 16 + k * cw
                _text(panel, name, (x0, 26), 0.5, (90, 90, 90), 1)
                cv2.rectangle(panel, (x0, 38), (x0 + cw - 24, 48), (225, 225, 225), -1)
                if np.isfinite(v):
                    frac = float(np.clip(v / vmax, 0, 1))
                    cv2.rectangle(panel, (x0, 38), (x0 + int((cw - 24) * frac), 48), col, -1)
                    _text(panel, fmt.format(v), (x0, 72), 0.55, (30, 30, 30), 1)
            output_frame = np.vstack([img, bar, panel])
            if encoder is not None:
                encoder.stdin.write(output_frame.tobytes())
            else:
                writer.write(output_frame)
        ok, frame = cap.read()
        i += 1
        if progress and i % 25 == 0:
            progress(i / (n if writer is not None or encoder is not None else max(last, 1)))
    cap.release()
    if encoder is not None:
        encoder.stdin.close()
        error = encoder.stderr.read().decode("utf-8", errors="replace")
        if encoder.wait() != 0:
            raise RuntimeError(f"H.264 encode failed: {error.strip()}")
        os.replace(out_video + ".tmp.mp4", out_video)
    elif writer is not None:
        writer.release()
        _to_h264(out_video + ".tmp.mp4", out_video)


def _to_h264(src, dst):
    """Re-encode the OpenCV mp4v output to browser-playable H.264 (faststart for streaming/seeking)."""
    import os
    try:
        import imageio_ffmpeg, subprocess
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-i", src, "-c:v", "libx264",
                        "-crf", "24", "-preset", "fast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", dst],
                       check=True)
        os.remove(src)
    except Exception as e:  # keep the mp4v file if transcoding is unavailable
        print(f"  (H.264 transcode skipped: {e})")
        os.replace(src, dst)


def plot_timeline(signals, labels, events, fps, out_png, title=""):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    t = np.arange(len(labels)) / fps
    rows = [("draw_len_s", "Draw length\n(norm.)"), ("hand_face_s", "Draw hand → face\n(norm.)"),
            ("bow_elev_s", "Bow-arm\nelevation (°)"), ("draw_speed_s", "Draw-hand speed\n(SW/s)")]
    fig, axes = plt.subplots(len(rows) + 1, 1, figsize=(13, 9), sharex=True,
                             gridspec_kw=dict(height_ratios=[1] * len(rows) + [0.35]))
    for ax, (k, name) in zip(axes, rows):
        ax.plot(t, signals[k], color="#333", lw=1.4)
        ax.set_ylabel(name, fontsize=9)
        ax.grid(alpha=0.25)
        for e, f in events.items():
            ax.axvline(f / fps, color="#999", ls=":", lw=0.8)
    ax = axes[-1]
    start = 0
    for i in range(1, len(labels) + 1):
        if i == len(labels) or labels[i] != labels[start]:
            ax.axvspan(t[start], t[min(i, len(t) - 1)], color=_bgr2hex(COLORS[labels[start]]))
            if (i - start) / fps > 1.2:
                ax.text((t[start] + t[min(i, len(t) - 1)]) / 2, 0.5, labels[start], ha="center", va="center",
                        fontsize=8, rotation=0)
            start = i
    ax.set_yticks([])
    ax.set_xlabel("time (s)")
    for e, f in events.items():
        axes[0].text(f / fps, axes[0].get_ylim()[1], e, rotation=90, fontsize=7, va="top", ha="right", color="#666")
    fig.suptitle(title)
    fig.tight_layout()
    fig.savefig(out_png, dpi=130)
    plt.close(fig)
