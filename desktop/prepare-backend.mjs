import { spawnSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const backend = path.resolve(import.meta.dirname, "../backend");
const python = path.join(backend, ".venv", "Scripts", "python.exe");
const requirements = path.join(backend, "requirements.txt");
const marker = path.join(backend, ".venv", ".requirements-installed");
const run = (args) => {
  const result = spawnSync("uv", args, { cwd: backend, stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`uv ${args[0]} failed. Install uv and retry.`);
  }
};

if (!existsSync(python)) {
  run(["venv", "--python", "3.11", ".venv"]);
}
if (
  !existsSync(marker) ||
  statSync(marker).mtimeMs < statSync(requirements).mtimeMs
) {
  run([
    "pip",
    "install",
    "--python",
    python,
    "-r",
    requirements,
    "pyinstaller",
  ]);
  writeFileSync(marker, "installed\n");
}
