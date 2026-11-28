import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const desktop = import.meta.dirname;
const electron = path.join(desktop, "node_modules", "electron");
const binary = path.join(
  electron,
  "dist",
  process.platform === "win32" ? "electron.exe" : "electron"
);

if (!existsSync(binary)) {
  const result = spawnSync(process.execPath, ["install.js"], {
    cwd: electron,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`Electron download failed with exit code ${result.status}`);
  }
}
