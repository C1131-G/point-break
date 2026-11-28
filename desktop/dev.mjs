import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const vite = spawn("bun", ["run", "--cwd", "apps/web", "dev"], {
  cwd: root,
  stdio: "inherit",
});
let electron = null;

const stop = () => {
  electron?.kill();
  vite.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const url = "http://localhost:3000";
for (let attempt = 0; attempt < 100; attempt += 1) {
  if (vite.exitCode !== null) {
    process.exit(vite.exitCode);
  }
  try {
    const response = await fetch(url);
    if (response.ok) {
      break;
    }
  } catch {
    /* Vite is starting. */
  }
  if (attempt === 99) {
    throw new Error("Vite did not become ready on port 3000");
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}

const electronCli = path.join(
  root,
  "desktop",
  "node_modules",
  "electron",
  "cli.js"
);
electron = spawn(process.execPath, [electronCli, "desktop/main.cjs"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, ARCHERY_DEV_URL: url },
});
electron.on("exit", (code) => {
  vite.kill();
  process.exit(code ?? 0);
});
