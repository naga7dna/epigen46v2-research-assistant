import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const standaloneDir = join(projectDir, ".next", "standalone");
const serverPath = join(standaloneDir, "server.js");

if (!existsSync(serverPath)) {
  throw new Error(`Next.js standalone server was not generated at ${serverPath}`);
}

const staticDir = join(projectDir, ".next", "static");
if (existsSync(staticDir)) {
  const target = join(standaloneDir, ".next", "static");
  mkdirSync(dirname(target), { recursive: true });
  cpSync(staticDir, target, { recursive: true, force: true });
}

const publicDir = join(projectDir, "public");
if (existsSync(publicDir)) {
  cpSync(publicDir, join(standaloneDir, "public"), { recursive: true, force: true });
}
