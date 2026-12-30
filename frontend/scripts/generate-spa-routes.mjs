import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(root, "dist");
const indexHtml = join(distDir, "index.html");

if (!existsSync(indexHtml)) {
  console.error("STOPPED: dist/index.html not found.");
  process.exit(1);
}

const routes = [
  "login",
  "dashboard",
  "reception",
  "doctor",
  "print-queue",
  "billing",
  "staff",
  "analytics",
  "settings",
  "audit",
  "leaves",
  "medicines",
  "tv",
];

for (const route of routes) {
  const targetDir = join(distDir, route);
  mkdirSync(targetDir, { recursive: true });
  copyFileSync(indexHtml, join(targetDir, "index.html"));
}

console.log(`Generated static SPA entrypoints for ${routes.length} routes.`);