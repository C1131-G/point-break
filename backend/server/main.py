"""FastAPI backend for the SSAIT archery phase-detection web app.

Run (from the project root):
    .venv/bin/uvicorn server.main:app --port 8000

Analyses live in data/analyses/<id>/ (meta.json + the pipeline outputs). A bounded number
of background workers process jobs concurrently, and each job uses a bounded pose pool.
The built React app (web/dist) is served at / when present.
"""
import json
import os
import queue
import re
import shutil
import threading
import time
import traceback
import uuid
import zipfile

import cv2
import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from phasekit.config import STEPS, MACRO, Rules
from phasekit.fsutil import imwrite, read_json, video_capture
from phasekit.layout import ROLES
from phasekit.kinovea import ensure_tiff
from phasekit.pipeline import analyze, step_colors_hex

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("ARCHERY_DATA_DIR", os.path.join(ROOT, "data", "analyses"))
WEB = os.path.join(ROOT, "web", "dist")
os.makedirs(DATA, exist_ok=True)

app = FastAPI(title="AI-powered Computer Vision System | Archery Athlete")
API_TOKEN = os.environ.get("ARCHERY_API_TOKEN")


@app.middleware("http")
async def require_local_token(request, call_next):
    if API_TOKEN and request.url.path.startswith("/api/"):
        if request.headers.get("x-archery-token") != API_TOKEN:
            return JSONResponse({"detail": "invalid local API token"}, status_code=403)
    return await call_next(request)
_jobs: "queue.Queue[str]" = queue.Queue()
_lock = threading.RLock()
MAX_CONCURRENT_JOBS = max(1, min(4, int(os.environ.get("ARCHERY_MAX_JOBS", "2"))))
POSE_WORKERS_OVERRIDE = os.environ.get("ARCHERY_POSE_WORKERS")
_running = [0]  # analyses currently running, guarded by _lock


def _pose_workers():
    """Tracker processes for a starting job: share roughly one per physical core among running jobs,
    so a video analysed alone uses every core and two concurrent videos split them."""
    if POSE_WORKERS_OVERRIDE:
        return max(1, min(4, int(POSE_WORKERS_OVERRIDE)))
    cores = max(1, (os.cpu_count() or 4) // 2)
    return max(1, min(4, cores // max(1, _running[0])))
ALLOWED_FILES = re.compile(r"^(labeled\.mp4|phases\.json|frames\.csv|timeline\.png|layout\.json|preview\.jpg|"
                           r"thumbs/s\d+_\d\.jpg|clock_views/\d\d_oclock/(png|tif|preview)/[A-E]\d(_s\d+)?\.(png|tif|jpg))$")
CLOCK_FILE = re.compile(r"^clock_views/(\d\d)_oclock/(png|tif)/([A-E]\d(?:_s\d+)?)\.(png|tif)$")


# ---- storage -------------------------------------------------------------------------------
def _dir(aid):
    if not re.fullmatch(r"[a-z0-9-]{6,40}", aid):
        raise HTTPException(404, "analysis not found")
    d = os.path.join(DATA, aid)
    if not os.path.isdir(d):
        raise HTTPException(404, "analysis not found")
    return d


def _meta(aid):
    return read_json(os.path.join(_dir(aid), "meta.json"))


def _save_meta(m):
    d = os.path.join(DATA, m["id"])
    tmp = os.path.join(d, "meta.json.tmp")
    with _lock:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(m, f, indent=2)
        os.replace(tmp, os.path.join(d, "meta.json"))


def _update(aid, **kw):
    with _lock:
        m = _meta(aid)
        m.update(kw)
        _save_meta(m)
        return m


def _source(m):
    source = m["source_path"]
    if source.startswith("ringshot_videos/"):
        return os.path.join(ROOT, source)
    return source if os.path.isabs(source) else os.path.join(DATA, m["id"], source)


def _summary(m):
    """List-card summary: duration, shot count, hold time and a thumbnail."""
    d = os.path.join(DATA, m["id"])
    out = dict(m)
    p = os.path.join(d, "phases.json")
    if m["status"] == "done" and os.path.exists(p):
        r = read_json(p)
        out["duration_s"] = r.get("duration_s")
        out["shots"] = len(r["shots"])
        out["draw_hand"] = r.get("draw_hand")
        if r["shots"]:
            out["hold_s"] = r["shots"][0]["hold_s"]
            out["thumb"] = f"thumbs/s1_{STEPS.index('Aiming & Expansion')}.jpg"
    return out


def create_analysis(name, source_path, draw_hand=None, copy_from=None, queue_job=True):
    aid = time.strftime("%Y%m%d") + "-" + uuid.uuid4().hex[:8]
    d = os.path.join(DATA, aid)
    os.makedirs(d)
    if copy_from:  # reuse cached layout/pose/motion from a CLI run
        for f in ("layout.json", "pose.npz", "motion.npz"):
            if os.path.exists(os.path.join(copy_from, f)):
                shutil.copy(os.path.join(copy_from, f), d)
    m = dict(id=aid, name=name, source_path=source_path, created=time.strftime("%Y-%m-%dT%H:%M:%S"),
             status="queued", progress=0.0, stage="Waiting in queue", error=None,
             options=dict(draw_hand=draw_hand, roles=None))
    _save_meta(m)
    if queue_job:
        _jobs.put(aid)
    return m


# ---- worker --------------------------------------------------------------------------------
def _preview(src, out):
    """Middle frame of the mosaic, for the camera-layout panel."""
    cap = video_capture(src)
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(cap.get(cv2.CAP_PROP_FRAME_COUNT) * 0.6))
    ok, fr = cap.read()
    cap.release()
    if ok:
        imwrite(out, cv2.resize(fr, (1152, int(1152 * fr.shape[0] / fr.shape[1]))), [cv2.IMWRITE_JPEG_QUALITY, 82])


def _run(aid):
    with _lock:
        _running[0] += 1
        workers = _pose_workers()
    try:
        _analyse(aid, workers)
    finally:
        with _lock:
            _running[0] -= 1


def _analyse(aid, pose_workers):
    m = _update(aid, status="running", progress=0.0, stage="Starting", error=None, started=time.time())
    d = os.path.join(DATA, aid)
    last = [0.0]

    def progress(x, stage):
        if time.time() - last[0] > 0.7 or x >= 1:
            last[0] = time.time()
            _update(aid, progress=round(x, 4), stage=stage)

    try:
        src = _source(m)
        if not os.path.exists(os.path.join(d, "preview.jpg")):
            _preview(src, os.path.join(d, "preview.jpg"))
        opts = m.get("options") or {}
        analyze(src, d, Rules(), roles=opts.get("roles"), draw_hand=opts.get("draw_hand"), progress=progress,
                pose_workers=pose_workers,
                log=lambda s: print(f"[{aid}] {s}", flush=True))
        _update(aid, status="done", progress=1.0, stage="Complete", finished=time.time())
    except Exception as e:
        traceback.print_exc()
        _update(aid, status="error", stage="Failed", error=f"{type(e).__name__}: {e}")


def _worker():
    while True:
        aid = _jobs.get()
        try:
            if os.path.isdir(os.path.join(DATA, aid)):
                _run(aid)
        except FileNotFoundError:
            # A queued analysis may be deleted before a worker claims it.
            pass
        except Exception:
            traceback.print_exc()
        finally:
            _jobs.task_done()


@app.on_event("startup")
def _startup():
    # Re-queue jobs interrupted by a server restart.
    for aid in sorted(os.listdir(DATA)):
        p = os.path.join(DATA, aid, "meta.json")
        if os.path.exists(p):
            m = read_json(p)
            if m["status"] in ("queued", "running"):
                _update(aid, status="queued", stage="Waiting in queue")
                _jobs.put(aid)
    for index in range(MAX_CONCURRENT_JOBS):
        threading.Thread(target=_worker, name=f"analysis-worker-{index + 1}", daemon=True).start()


# ---- API -----------------------------------------------------------------------------------
@app.get("/api/config")
def config():
    return dict(steps=STEPS, macro=MACRO, colors=step_colors_hex(), roles=ROLES,
                max_concurrent_jobs=MAX_CONCURRENT_JOBS,
                confidence_note="High: sharp multi-view kinematic event. Low: inferred from hand activity.")


@app.get("/api/analyses")
def list_analyses():
    out = []
    for aid in os.listdir(DATA):
        p = os.path.join(DATA, aid, "meta.json")
        if os.path.exists(p):
            out.append(_summary(read_json(p)))
    return sorted(out, key=lambda m: m["created"], reverse=True)


@app.post("/api/analyses")
async def upload(file: UploadFile = File(...), name: str = Form(""), draw_hand: str = Form("")):
    if not file.filename.lower().endswith((".mp4", ".mov", ".avi", ".mkv", ".m4v")):
        raise HTTPException(400, "Please upload a video file (.mp4, .mov, .avi, .mkv).")
    aid_tmp = os.path.join(DATA, "_upload_" + uuid.uuid4().hex)
    with open(aid_tmp, "wb") as f:
        while chunk := await file.read(8 << 20):
            f.write(chunk)
    cap = video_capture(aid_tmp)
    ok = cap.isOpened() and cap.get(cv2.CAP_PROP_FRAME_COUNT) > 30
    cap.release()
    if not ok:
        os.remove(aid_tmp)
        raise HTTPException(400, "The file could not be read as a video.")
    ext = os.path.splitext(file.filename)[1].lower()
    m = create_analysis(name.strip() or os.path.splitext(file.filename)[0], "source" + ext,
                        draw_hand=draw_hand if draw_hand in ("R", "L") else None, queue_job=False)
    os.replace(aid_tmp, os.path.join(DATA, m["id"], "source" + ext))
    _jobs.put(m["id"])
    return m


@app.get("/api/analyses/{aid}")
def get_analysis(aid: str):
    m = _summary(_meta(aid))
    d = _dir(aid)
    for key, f in (("report", "phases.json"), ("layout", "layout.json"), ("clock_views", "clock_views/manifest.json")):
        p = os.path.join(d, f)
        if os.path.exists(p):
            m[key] = read_json(p)
    with _jobs.mutex:
        queued = list(_jobs.queue)
    m["queue_position"] = queued.index(aid) + 1 if aid in queued else 0
    return m


@app.get("/api/analyses/{aid}/signals")
def signals(aid: str):
    p = os.path.join(_dir(aid), "frames.csv")
    if not os.path.exists(p):
        raise HTTPException(404, "signals not ready")
    df = pd.read_csv(p)
    df = df.astype(object).where(pd.notna(df), None)
    return {c: df[c].tolist() for c in df.columns if c not in ("macro_phase",)}


class Reanalyze(BaseModel):
    roles: dict | None = None
    draw_hand: str | None = None


@app.post("/api/analyses/{aid}/reanalyze")
def reanalyze(aid: str, body: Reanalyze):
    with _lock:
        m = _meta(aid)
        if m["status"] in ("queued", "running"):
            raise HTTPException(409, "This analysis is already in progress.")
        if body.roles and any(r not in ROLES for r in body.roles.values()):
            raise HTTPException(400, f"roles must be one of {ROLES}")
        m["options"] = dict(roles=body.roles, draw_hand=body.draw_hand if body.draw_hand in ("R", "L") else None)
        m.update(status="queued", progress=0.0, stage="Waiting in queue", error=None)
        _save_meta(m)
        _jobs.put(aid)
        return m


@app.delete("/api/analyses/{aid}")
def delete(aid: str):
    with _lock:
        m = _meta(aid)
        if m["status"] == "running":
            raise HTTPException(409, "Cannot delete an analysis while it is running.")
        shutil.rmtree(_dir(aid))
        return dict(deleted=aid)


@app.get("/api/analyses/{aid}/files/{path:path}")
def files(aid: str, path: str):
    if not ALLOWED_FILES.match(path):
        raise HTTPException(404, "file not found")
    p = os.path.join(_dir(aid), path)
    if path.endswith(".tif"):
        _tiff_for(p)
    if not os.path.exists(p):
        raise HTTPException(404, "file not found")
    name = None
    if path in ("phases.json", "frames.csv"):
        name = f"{_safe(_meta(aid)['name'])}_{path}"
    elif m := CLOCK_FILE.match(path):
        name = f"{_safe(_meta(aid)['name'])}_{int(m[1])}oclock_{m[3]}.{m[4]}"
    return FileResponse(p, filename=name, headers={"Cache-Control": "no-cache"})


def _tiff_for(tif_path):
    """Create a clock-view TIFF from its PNG on first request; analysis only writes the PNG."""
    png = os.path.join(os.path.dirname(os.path.dirname(tif_path)), "png",
                       os.path.splitext(os.path.basename(tif_path))[0] + ".png")
    if os.path.exists(png):
        ensure_tiff(png, tif_path)


def _safe(s):
    return re.sub(r"[^A-Za-z0-9_-]+", "_", s)


@app.get("/api/analyses/{aid}/clock_views/{clock}.zip")
def clock_zip(aid: str, clock: int):
    """Every parameter still of one clock position, PNG + TIFF, as one zip (images are already compressed)."""
    d = os.path.join(_dir(aid), "clock_views", f"{clock:02d}_oclock")
    if clock not in (3, 6, 9, 12) or not os.path.isdir(d):
        raise HTTPException(404, "clock views not found")
    base = f"{_safe(_meta(aid)['name'])}_{clock}oclock"
    out = os.path.join(_dir(aid), "clock_views", f"{base}.zip")
    pngs = sorted(os.listdir(os.path.join(d, "png")))
    for f in pngs:
        _tiff_for(os.path.join(d, "tif", os.path.splitext(f)[0] + ".tif"))
    files = [os.path.join(d, ext, f) for ext in ("png", "tif") for f in sorted(os.listdir(os.path.join(d, ext)))]
    if not os.path.exists(out) or os.path.getmtime(out) < max(map(os.path.getmtime, files), default=0):
        with zipfile.ZipFile(out + ".tmp", "w", zipfile.ZIP_STORED) as z:
            for f in files:
                z.write(f, f"{base}/{os.path.basename(os.path.dirname(f))}/{os.path.basename(f)}")
        os.replace(out + ".tmp", out)
    return FileResponse(out, filename=f"{base}.zip")


if os.path.isdir(WEB):
    app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
