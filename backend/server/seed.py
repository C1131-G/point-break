"""Register the sample RingShot recordings as analyses (videos are referenced, not copied).

    .venv/bin/python -m server.seed [ringshot_videos/*.mp4]

Cached layout/pose/motion from a previous CLI run in outputs/<name>/ is reused, so the
server only re-runs segmentation and rendering. Start the server afterwards to process them.
"""
import glob
import os
import sys

from server.main import ROOT, create_analysis, list_analyses

if __name__ == "__main__":
    vids = sys.argv[1:] or sorted(glob.glob(os.path.join(ROOT, "ringshot_videos", "*.mp4")))
    have = {m["source_path"] for m in list_analyses()}
    for v in vids:
        v = os.path.abspath(v)
        sample = "ringshot_videos/" + os.path.basename(v)
        if sample in have or v in have:
            print(f"skip (already registered): {v}")
            continue
        name = os.path.splitext(os.path.basename(v))[0]
        m = create_analysis(name.replace("_", " "), sample, copy_from=os.path.join(ROOT, "outputs", name))
        print(f"registered {m['id']}  {v}")
