/* File system helpers for the tests, kept in plain JavaScript so the Worker's TypeScript setup (Workers types
   only, no Node types) stays as it is. */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export const readText = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), "utf8") : null);
export function writeText(rel, text) { fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true }); fs.writeFileSync(path.join(ROOT, rel), text); }
export const updating = () => process.env.UPDATE_AUTH_TEMPLATES === "1";

/** True when src/templates.gen.json matches www/content/<locale>/emails and www/brand.json. */
export function templatesUpToDate() {
  try { execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-templates.mjs"), "--check"], { stdio: "pipe" }); return true; }
  catch { return false; }
}
