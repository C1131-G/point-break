import { cp, rm, stat } from "node:fs/promises";
import path from "node:path";

const desktop = import.meta.dirname;
const source = path.resolve(desktop, "../apps/web/dist/client");
const target = path.join(desktop, "renderer");

await stat(path.join(source, "_shell.html"));
await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
// Locally generated demo media is large and is not required for new analyses.
await rm(path.join(target, "demo", "files"), { recursive: true, force: true });
console.log(`Copied static renderer to ${target}`);
