import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const desktop = import.meta.dirname;
const vendor = path.join(
  desktop,
  "node_modules",
  "electron-winstaller",
  "vendor"
);
const { arch } = process;

if (process.platform === "win32") {
  for (const extension of ["exe", "dll"]) {
    const source = path.join(vendor, `7z-${arch}.${extension}`);
    if (!existsSync(source)) {
      throw new Error(`Missing Squirrel packaging tool: ${source}`);
    }
    copyFileSync(source, path.join(vendor, `7z.${extension}`));
  }
}
