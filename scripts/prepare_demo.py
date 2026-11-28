"""Copy one finished Archery analysis into the offline desktop demo.

Usage: python scripts/prepare_demo.py [path-to-archery_phase]
"""

import csv
import json
import shutil
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "archery_phase"
ANALYSIS_ID = "20261123-08794706"
INPUT = SOURCE / "data" / "analyses" / ANALYSIS_ID
OUTPUT = ROOT / "apps" / "web" / "public" / "demo"
FILES = OUTPUT / "files"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def copy(relative: str):
    target = FILES / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(INPUT / relative, target)


def ffmpeg_executable() -> str:
    bundled = SOURCE / ".venv-win" / "Lib" / "site-packages" / "imageio_ffmpeg" / "binaries"
    executable = next(bundled.glob("ffmpeg-*.exe"), None)
    if executable:
        return str(executable)
    available = shutil.which("ffmpeg")
    if available:
        return available
    try:
        import imageio_ffmpeg
    except ImportError as error:
        raise SystemExit("ffmpeg or imageio-ffmpeg is required to make the offline WebM playback file") from error
    return imageio_ffmpeg.get_ffmpeg_exe()


def main():
    if not INPUT.exists():
        raise SystemExit(f"Missing source analysis: {INPUT}")

    meta = read_json(INPUT / "meta.json")
    report = read_json(INPUT / "phases.json")
    layout = read_json(INPUT / "layout.json")
    clocks = read_json(INPUT / "clock_views" / "manifest.json")

    OUTPUT.mkdir(parents=True, exist_ok=True)
    for relative in ("labeled.mp4", "preview.jpg", "timeline.png", "frames.csv", "phases.json"):
        copy(relative)
    subprocess.run(
        [ffmpeg_executable(), "-y", "-loglevel", "error", "-i",
         str(FILES / "labeled.mp4"), "-an", "-c:v", "libvpx-vp9", "-deadline",
         "realtime", "-cpu-used", "5", "-b:v", "0", "-crf", "36",
         str(FILES / "labeled.webm")],
        check=True,
    )
    for image in (INPUT / "thumbs").glob("*.jpg"):
        copy(str(image.relative_to(INPUT)))

    for clock in clocks["clocks"]:
        archive = FILES / "clock_views" / f"{clock['clock']:02d}_oclock.zip"
        archive.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
            for param in clock["params"]:
                if not param.get("files"):
                    continue
                for kind in ("preview", "png", "tif"):
                    relative = param["files"][kind]
                    copy(relative)
                    if kind != "preview":
                        bundle.write(INPUT / relative, Path(relative).name)

    with (INPUT / "frames.csv").open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    keys = (
        "draw_length_sw",
        "draw_hand_face_sw",
        "bow_arm_elev_deg",
        "draw_hand_pixel_energy_z",
    )
    signals = {key: [float(row[key]) if row[key] else None for row in rows] for key in keys}
    (OUTPUT / "signals.json").write_text(json.dumps(signals, separators=(",", ":")), encoding="utf-8")

    steps = [
        "Stance", "Nocking", "Hook & Grip", "Pre-draw", "Full draw",
        "Aiming & Expansion", "Release", "Follow-through",
    ]
    colors = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"]
    demo = {
        "config": {"steps": steps, "colors": dict(zip(steps, colors))},
        "analysis": {
            "id": meta["id"],
            "name": meta["name"],
            "created": meta["created"],
            "status": "done",
            "duration_s": report["duration_s"],
            "shots": len(report["shots"]),
            "hold_s": report["shots"][0]["hold_s"],
            "draw_hand": report["draw_hand"],
            "thumb": "thumbs/s1_5.jpg",
            "report": report,
            "layout": layout,
            "clock_views": clocks,
        },
    }
    (OUTPUT / "analysis.json").write_text(json.dumps(demo, separators=(",", ":")), encoding="utf-8")
    print(f"Prepared {meta['name']} demo in {OUTPUT}")


if __name__ == "__main__":
    main()
