// The shell's fixtures (docs/ops/PUBLIC-DEMO.md §11): `npm run shell:fixtures`.
//
// 1. A throwaway database, `deetshealth_shell`, made new each run in the dev cluster: never
//    the dev database, whose People, audit trail and logs hold real names and emails.
// 2. ehr built from this checkout.
// 3. Each kept script (agent/tests/scripts/) run by the typed harness in replay mode (no tokens)
//    into a fresh temporary folder, never agent/calls/, and filed into the throwaway store.
// 4. agent/scripts/shell_fixtures.py: the real dev server over that store answers every GET the
//    console makes; the answers go to console/demo/fixtures/, checked for emails and phones.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROLE, ensurePostgres, pgBin } from "./postgres.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const agent = join(root, "agent");
const SHELL_DB = "deetshealth_shell";
const exe = process.platform === "win32" ? ".exe" : "";

function fail(line) {
  console.error(`[shell] ${line}`);
  process.exit(1);
}

/** Runs a tool; on failure, stops with the tool's own first error line and its exit code. */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (r.status !== 0) {
    const said = `${r.stderr || ""}\n${r.stdout || ""}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const line = said.find((l) => /error|failed|Error/.test(l)) ?? said.at(-1) ?? "no output";
    fail(`${cmd} ${args.slice(0, 3).join(" ")}: exit ${r.status ?? r.signal}: ${line}`);
  }
  return r;
}

const db = await ensurePostgres();
if (db.error) fail(db.error);
const bin = pgBin();
const password = readFileSync(join(root, ".pg", "password"), "utf8").trim();
const conn = ["-h", "127.0.0.1", "-p", String(db.port), "-U", ROLE];
const pgEnv = { ...process.env, PGPASSWORD: password };
run(join(bin, `dropdb${exe}`), [...conn, "--if-exists", SHELL_DB], { env: pgEnv });
run(join(bin, `createdb${exe}`), [...conn, SHELL_DB], { env: pgEnv });
const url = db.url.replace(/\/[^/]+$/, `/${SHELL_DB}`);
if (url === db.url) fail("the shell's database URL is the dev database's");
const env = { ...process.env, ...db.env, DEETS_DATABASE_URL: url };
console.log(`[shell] database ${SHELL_DB} made new`);

console.log("[shell] building ehr…");
run("cargo", ["build", "-p", "deetshealth-ehr"], { cwd: root, stdio: ["ignore", "ignore", "pipe"] });

const calls = mkdtempSync(join(tmpdir(), "deetshealth-shell-calls-"));
try {
  const scripts = readdirSync(join(agent, "tests", "scripts")).filter((f) => f.endsWith(".txt")).sort();
  for (const s of scripts) {
    run(
      "uv",
      ["run", "python", "harness/typed_call.py", "--mode", "replay", "--script", `tests/scripts/${s}`, "--calls", calls],
      { cwd: agent, env },
    );
    console.log(`[shell] recorded ${s}`);
  }
  const out = join(root, "console", "demo", "fixtures");
  const r = run("uv", ["run", "python", "scripts/shell_fixtures.py", "--calls", calls, "--out", out], { cwd: agent, env });
  process.stdout.write(r.stdout);
} finally {
  rmSync(calls, { recursive: true, force: true });
}
