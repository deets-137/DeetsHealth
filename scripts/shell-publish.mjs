// Build the shell and copy it into the DeetsSolutions repo (docs/ops/PUBLIC-DEMO.md §11), after
// DeetsMusic's scripts/demo-publish.mjs.
//
//   npm run shell:publish                 build, copy console/dist-shell/ → ../DeetsSolutions/deetshealth/demo/app/
//   npm run shell:publish -- --no-build   copy the dist-shell/ that is already there
//
// It never commits or pushes in DeetsSolutions: a push to its master deploys the site, and that
// is the owner's word each time. The fixtures are not rebuilt here: `npm run shell:fixtures`.
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = resolve(root, "..", "DeetsSolutions");
const page = join(site, "deetshealth", "demo");
const dest = join(page, "app");
const out = join(root, "console", "dist-shell");
const stop = (msg) => {
  console.error(`[shell] ${msg}`);
  process.exit(1);
};

if (!existsSync(join(page, "index.html"))) stop(`no host page at ${page}: is ../DeetsSolutions checked out?`);
if (!process.argv.includes("--no-build")) execSync("npm run shell:build", { cwd: root, stdio: "inherit" });
if (!existsSync(join(out, "index.html"))) stop("console/dist-shell/index.html is missing: the build did not run");

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(out, dest, { recursive: true });
console.log(`[shell] copied console/dist-shell to ${dest}`);
console.log("[shell] next: review, commit and push in ../DeetsSolutions, on the owner's word");
