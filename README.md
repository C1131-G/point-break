# SSAIT Archery Analysis

An offline desktop app for four-camera archery shot analysis, built with TanStack Start, shadcn/ui, Electron, and the original Python analysis engine from `archery_phase`. Upload a recording to detect the shot phases, review synchronized video and signals, edit camera roles or draw hand, reanalyse, and download result files. The completed Aryan 1 analysis is also bundled as a sample.

## Requirements

- Windows x64 for the desktop build
- Bun 1.4.5 and Node.js 22.22.2 or later
- npm, included with Node.js
- `uv` and Python 3.11 for development and building the installer

## Develop

```powershell
bun install
bun run desktop:dev
```

`desktop:dev` creates `backend/.venv`, installs the Python dependencies, starts the web development server and Python engine, then opens Electron. The first setup downloads MediaPipe, OpenCV, and other packages. To use a browser preview, run `node desktop/prepare-backend.mjs`, `backend/.venv/Scripts/python.exe backend/run_server.py`, and `bun run dev` in separate terminals, then open the local URL printed by Vite.

## Build the Windows installer

```powershell
bun run desktop:make
```

The command builds the web app, packages the Python engine with PyInstaller, and writes the Squirrel installer to `desktop/out/make/squirrel.windows/x64/`. The installer includes the analysis code and models. Locally generated demo media is excluded from the installer to keep it small; new recording analysis still works. Recipients do not need Python, `uv`, or the source `archery_phase` project. Analyses are saved under the app's Windows user data folder. The installer is unsigned, so Windows may show a publisher warning.

## Settings and updates

Use **Settings** to choose System, Light, or Dark appearance. The choice is saved on this computer. While the desktop app is open, it checks `C1131-G/point-break` for its latest published GitHub release at startup, every 30 minutes, when the window regains focus after 30 minutes, and when you choose **Check for updates**. If a newer version exists, it shows an in-app notice and can show one Windows notification per release version. The release link opens in your browser for download; installation is manual. Update checks need an internet connection and a published release tagged with a stable version such as `v0.2.0`. The repository and Windows notification preference can be changed in Settings. The browser preview supports themes but does not check desktop updates.

To make an update available, increase the version in `desktop/package.json`, rebuild with `bun run desktop:make`, and publish a GitHub Release in `C1131-G/point-break` with a matching stable tag, such as `v0.2.0`. Attach the new `Setup.exe` from `desktop/out/make/squirrel.windows/x64/` to that release. The app does not monitor GitHub while closed, and a rebuilt installer by itself does not publish a release.

## Python engine

`backend/phasekit/` contains the analysis pipeline from `archery_phase`. `backend/server/` exposes the original FastAPI job and result API. `backend/run_server.py` starts it on the local loopback address. Electron starts the engine, stores new analyses in its user data directory, and forwards requests from the app through its local server. Up to two recordings process together by default; extra recordings wait in the queue. You can select several videos in the library upload form. Reanalysis reuses saved pose and motion caches. Set `ARCHERY_MAX_JOBS=1` to process one recording at a time, or `ARCHERY_POSE_WORKERS` to tune pose processes per job. The Windows installer includes a standalone Python engine and the required pose and detection models. See [the video performance audit](docs/video-performance-audit.md) for measured timings and limits.

## Refresh the bundled demo

The large sample media under `apps/web/public/demo/files/` is kept locally and ignored by Git. To generate it from the sibling `D:\CIBI\Personal\archery_phase` project, run:

```powershell
python scripts/prepare_demo.py
```

This copies only the completed Aryan 1 analysis assets needed by the UI and creates local JSON for the signal charts. Without the local media, the sample card is hidden and new recording analysis still works. The Python backend in `backend/` runs new analyses.

## Checks

```powershell
bun run check
bun run typecheck
bun run build
```

Ultracite uses Oxlint and Oxfmt for lint and formatting. There is no Biome, ESLint, or Prettier setup.
