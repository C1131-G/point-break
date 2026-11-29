import { spawnSync } from "node:child_process";
import path from "node:path";

const desktop = import.meta.dirname;
const backend = path.resolve(desktop, "../backend");
const python = path.join(backend, ".venv", "Scripts", "python.exe");
const pyinstaller = path.join(backend, ".venv", "Scripts", "pyinstaller.exe");
const warmModel = spawnSync(
  python,
  [
    "-c",
    "import mediapipe as mp; mp.solutions.pose.Pose(model_complexity=2).close()",
  ],
  {
    cwd: backend,
    stdio: "inherit",
  }
);
if (warmModel.status !== 0) {
  throw new Error("Could not prepare the MediaPipe heavy pose model.");
}
const args = [
  "--noconfirm",
  "--clean",
  "--onedir",
  "--name",
  "archery-backend",
  "--distpath",
  path.join(desktop, "engine"),
  "--workpath",
  path.join(backend, "build"),
  "--specpath",
  path.join(backend, "build"),
  "--paths",
  backend,
  "--python-option",
  "X utf8",
  "--hidden-import",
  "server.main",
  "--collect-all",
  "mediapipe",
  "--collect-all",
  "imageio_ffmpeg",
  "--exclude-module",
  "jax",
  "--exclude-module",
  "jaxlib",
  "--add-data",
  `${path.join(backend, "models")};models`,
  "--add-data",
  `${path.join(backend, "ssait-logo.png")};.`,
  path.join(backend, "run_server.py"),
];
const result = spawnSync(pyinstaller, args, { cwd: backend, stdio: "inherit" });
if (result.status !== 0) {
  throw new Error(`Python backend packaging failed (${result.status}).`);
}
