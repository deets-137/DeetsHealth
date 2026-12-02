// The shell's routes (docs/ops/PUBLIC-DEMO.md §11): each request the console makes, answered as
// the dev server answers it (docs/architecture/DEV-API.md), from the fixtures and the visitor's
// store. The role walls are the dev server's own table (fixtures/needs.json, from ROUTE_NEEDS),
// so a role refuses here what it refuses there, with the same words.
import type { CallRow, Lever, Level, People, Role } from "../src/agent/api";
import { eventsOf, liveCount } from "./call";
import api from "./fixtures/api.json";
import needs from "./fixtures/needs.json";
import {
  SETTINGS,
  activeRoles,
  activeVersion,
  audit,
  levels,
  newVersion,
  save,
  state,
  visitor,
  type Service,
} from "./store";
import { WORDS } from "./words";

export type Reply = { status: number; body: unknown };
type Req = { method: string; path: string; query: URLSearchParams; body: unknown };

const ok = (body: unknown): Reply => ({ status: 200, body });
const no = (status: number, detail: string): Reply => ({ status, body: { detail } });
const fx = (key: string) => structuredClone((api as Record<string, unknown>)[key]) as Record<string, unknown>;

// ---- the walls

type Need = [Lever, Level] | string | null;
const WALLS = Object.entries(needs as unknown as Record<string, Need>).map(([route, need]) => {
  const [method, path] = route.split(" ");
  const pattern = new RegExp(`^${path.replace(/\{[^}]+\}/g, "[^/]+")}$`);
  return { method, pattern, need };
});
const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2 };

function wall(req: Req): Reply | null {
  const found = WALLS.find((w) => w.method === req.method && w.pattern.test(req.path));
  if (!found || !Array.isArray(found.need)) return null;
  const [lever, level] = found.need;
  if (RANK[levels()[lever]] >= RANK[level]) return null;
  audit({ action: `route.${req.method.toLowerCase()}`, object_kind: "route", object_id: req.path, lever, level, allowed: false });
  return { status: 403, body: { error: "forbidden", lever, level } };
}

// ---- settings and roles: versions in the visitor's store

function settingsView(path: keyof typeof SETTINGS, service: Service, version: number): Reply {
  const view = fx(path);
  const list = state.versions[service];
  const active = activeVersion(service);
  const picked = version ? list.find((v) => v.id === version) : active;
  if (!picked) return no(404, "no such version");
  const meta = (v: typeof active) => ({ id: v.id, label: v.label, active: v.active, created_at: v.created_at, created_by: v.created_by });
  return ok({
    ...view,
    versions: [...list].reverse().map(meta),
    version: meta(picked),
    values: structuredClone(picked.values),
    active: structuredClone(active.values),
  });
}

function rolesView(version: number): Reply {
  const view = fx("/agent/roles");
  const list = state.versions.roles;
  const picked = version ? list.find((v) => v.id === version) : activeVersion("roles");
  if (!picked) return no(404, "no such version");
  const meta = (v: typeof picked) => ({ id: v.id, label: v.label, active: v.active, created_at: v.created_at, created_by: v.created_by });
  return ok({ ...view, versions: [...list].reverse().map(meta), version: meta(picked), roles: picked.values, active: activeRoles() });
}

// ---- people

function peopleView(extra: Partial<People> = {}): Reply {
  const me = visitor();
  return ok({ people: state.people, store: true, linked: false, invite: null, you: me.email, me: me.id, ...extra });
}

function catalogView(): Reply {
  const view = fx("/agent/catalog") as { calls: CallRow[] };
  const rows = [...state.calls.map((c) => c.row).reverse(), ...view.calls];
  for (const row of rows) {
    const a = state.annotations[row.id];
    if (!a) continue;
    if (a.label !== undefined) row.label = a.label || null;
    if (a.note !== undefined) row.note = a.note || null;
    if (a.keep !== undefined) row.keep = a.keep;
    row.ratings = [...row.ratings.filter((r) => !a.ratings.some((x) => x.dimension === r.dimension && x.grader === r.grader)), ...a.ratings];
  }
  return ok({ ...view, calls: rows });
}

function statsView(query: URLSearchParams): Reply {
  // The recordings are all of one day, so a range changes nothing; one filter at a time is kept.
  for (const name of ["origin", "outcome", "ehr", "seat"]) {
    const word = query.get(name);
    if (word) return ok(fx(`/agent/stats?${name}=${word}`) ?? fx("/agent/stats"));
  }
  return ok(fx("/agent/stats"));
}

// ---- the table

type Handler = (req: Req, m: RegExpMatchArray) => Reply | Promise<Reply>;
const ROUTES: [string, RegExp, Handler][] = [];
const route = (method: string, path: string, h: Handler) =>
  ROUTES.push([method, new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}$`), h]);

route("GET", "/agent/health", () => ok({ ...fx("/agent/health"), epic: false, voice: false, key: true, calls: liveCount() }));
route("GET", "/agent/me", () => {
  const me = visitor();
  return ok({ user_id: me.id, door: "access", role_ids: me.role_ids, roles_version: activeVersion("roles").id, levels: levels(), store: true });
});
route("POST", "/agent/log", (req) => {
  const b = req.body as { lever: Lever; level: Level; action: string; object_kind?: string; object_id?: string };
  audit({ action: b.action, lever: b.lever, level: b.level, object_kind: b.object_kind || null, object_id: b.object_id || null, allowed: true });
  return ok({ ok: true });
});

for (const [path, service] of Object.entries(SETTINGS) as [keyof typeof SETTINGS, Service][]) {
  route("GET", path, (req) => settingsView(path, service, Number(req.query.get("version") ?? 0)));
  route("POST", path, (req) => {
    const before = activeVersion(service).id;
    const v = newVersion(service, (req.body as { values: unknown }).values);
    audit({ action: "settings.save", object_kind: service, object_id: String(v.id), before_version: before, after_version: v.id, allowed: true });
    return settingsView(path, service, 0);
  });
}
route("POST", "/agent/hospital/import-places", () => no(503, WORDS.epic));
route("POST", "/agent/prompt/estimate", () => no(503, WORDS.record));
route("POST", "/agent/prompt/record", () => no(503, WORDS.record));
route("GET", "/agent/voice/voices", (req) => {
  const vendor = req.query.get("vendor") ?? "cartesia";
  const cat = fx("/agent/voice/settings").catalog as { vendors: { id: string; speaking?: { voices?: { name: string; id?: string }[] } }[] };
  const listed = cat.vendors.find((v) => v.id === vendor)?.speaking?.voices ?? [];
  const voices = listed.map((v, i) => ({ id: v.id ?? `${vendor}-${i}`, name: v.name, tagline: "", description: "", gender: null, accent: null, locales: [] }));
  return ok({ key: true, checked_at: new Date().toISOString(), fault: null, ttl_s: 600, voices });
});
route("POST", "/agent/voice", () => no(503, WORDS.voice));
route("GET", "/agent/ice", () => no(503, WORDS.voice));
route("GET", "/agent/resources", () => ok(fx("/agent/resources")));

route("GET", "/agent/sandbox", (req) => (req.query.get("ehr") === "epic" ? no(503, WORDS.epic) : ok(fx("/agent/sandbox?ehr=local"))));
route("GET", "/agent/catalog", () => catalogView());
route("GET", "/agent/calls/:id", async (_req, m) => {
  const id = decodeURIComponent(m[1]);
  const events = await eventsOf(id);
  if (!events) return no(404, "no such call");
  audit({ action: "transcript.view", object_kind: "call", object_id: id, lever: "testing", level: "view", allowed: true });
  return ok({ id, events });
});
route("POST", "/agent/annotations", (req) => {
  const a = req.body as { kind: string; call: string; text?: string; value?: boolean } & CallRow["ratings"][number];
  const held = (state.annotations[a.call] ??= { ratings: [] });
  if (a.kind === "label") held.label = a.text ?? "";
  else if (a.kind === "note") held.note = a.text ?? "";
  else if (a.kind === "keep") held.keep = !!a.value;
  else if (a.kind === "rating")
    held.ratings = [
      ...held.ratings.filter((r) => !(r.dimension === a.dimension && r.grader === a.grader)),
      {
        grader_kind: a.grader_kind,
        grader: a.grader,
        dimension: a.dimension,
        verdict: a.verdict,
        score: a.score ?? null,
        note: a.note ?? null,
        rubric_version: String(fx("/agent/catalog").rubric_version),
        rated_at: new Date().toISOString(),
      },
    ];
  save();
  return ok({ ok: true });
});
route("GET", "/agent/logs", () => ok(fx("/agent/logs?limit=2000")));
route("GET", "/agent/stats", (req) => statsView(req.query));
route("GET", "/agent/flags/:id", (_req, m) => {
  const id = decodeURIComponent(m[1]);
  audit({ action: "flag.view", object_kind: "call", object_id: id, lever: "phi", level: "view", allowed: true });
  return ok({ flags: (fx("flags") as Record<string, unknown>)[id] ?? [] });
});

route("GET", "/agent/people", () => peopleView());
route("POST", "/agent/people", (req) => {
  const b = req.body as { email: string; name: string };
  const id = crypto.randomUUID();
  const [first = "", ...rest] = b.name.trim().split(/\s+/);
  const now = new Date().toISOString();
  state.people.push({
    id,
    email: b.email,
    name: b.name,
    owner: false,
    added_by: `${visitor().first_name} ${visitor().last_name.charAt(0)}.`,
    added_at: now,
    last_seen_at: null,
    first_name: first,
    last_name: rest.join(" "),
    phone: null,
    phone_verified: false,
    source: "access",
    photo_at: null,
    role_ids: [],
  });
  audit({ action: "person.add", object_kind: "person", object_id: id, lever: "people", level: "edit", allowed: true });
  save();
  return peopleView({ added: id, warning: WORDS.invite });
});
route("DELETE", "/agent/people/:id", (_req, m) => {
  const id = decodeURIComponent(m[1]);
  const p = state.people.find((x) => x.id === id);
  if (!p) return no(404, "no such person");
  if (p.owner || p.id === visitor().id) return no(409, p.owner ? "the owner stays on the list" : "you cannot remove yourself");
  state.people = state.people.filter((x) => x.id !== id);
  audit({ action: "person.remove", object_kind: "person", object_id: id, lever: "people", level: "edit", allowed: true });
  save();
  return peopleView();
});
route("PATCH", "/agent/people/:id", (req, m) => {
  const id = decodeURIComponent(m[1]);
  const p = state.people.find((x) => x.id === id);
  if (!p) return no(404, "no such person");
  const b = req.body as { first_name: string; last_name: string; phone: string; email: string };
  Object.assign(p, { first_name: b.first_name, last_name: b.last_name, phone: b.phone || null, email: b.email, name: `${b.first_name} ${b.last_name}`.trim() });
  audit({ action: "person.card", object_kind: "person", object_id: id, lever: "auth", level: "edit", fields: ["first_name", "last_name", "phone", "email"], allowed: true });
  save();
  return peopleView();
});
route("GET", "/agent/people/:id/photo", () => no(404, "no picture"));
route("PUT", "/agent/people/:id/photo", () => no(503, WORDS.photo));
route("DELETE", "/agent/people/:id/photo", () => no(503, WORDS.photo));
route("POST", "/agent/people/:id/roles/:role", (_req, m) => grant(decodeURIComponent(m[1]), decodeURIComponent(m[2]), true));
route("DELETE", "/agent/people/:id/roles/:role", (_req, m) => grant(decodeURIComponent(m[1]), decodeURIComponent(m[2]), false));

function grant(id: string, role: string, on: boolean): Reply {
  const p = state.people.find((x) => x.id === id);
  if (!p) return no(404, "no such person");
  if (!activeRoles().some((r) => r.id === role)) return no(404, "no such role");
  if (!on && p.owner && role === "deets") return no(409, "the owner keeps Deets");
  p.role_ids = on ? [...new Set([...p.role_ids, role])] : p.role_ids.filter((r) => r !== role);
  audit({ action: on ? "role.grant" : "role.revoke", object_kind: "person", object_id: id, lever: "roles", level: "edit", allowed: true });
  save();
  return peopleView();
}

route("GET", "/agent/roles", (req) => rolesView(Number(req.query.get("version") ?? 0)));
route("POST", "/agent/roles", (req) => {
  const before = activeVersion("roles").id;
  const v = newVersion("roles", (req.body as { roles: Role[] }).roles);
  audit({ action: "settings.save", object_kind: "roles", object_id: String(v.id), lever: "roles", level: "edit", before_version: before, after_version: v.id, allowed: true });
  return rolesView(0);
});
route("GET", "/agent/audit", (req) => {
  const before = Number(req.query.get("before") ?? 0);
  const limit = Number(req.query.get("limit") ?? 100);
  const changes = req.query.get("changes") === "true";
  const rows = [...state.audit]
    .reverse()
    .filter((r) => (before ? r.seq < before : true))
    .filter((r) => (changes ? !r.allowed || !["page.open", "transcript.view", "flag.view"].includes(r.action) : true))
    .slice(0, limit);
  return ok({ rows });
});
route("GET", "/agent/audit/verify", () => ok({ ok: true, rows: state.audit.length, first_bad: null }));
route("POST", "/agent/csp-report", () => ok({ ok: true }));

let warned = false;
/** Answers one request under `/agent/`. */
export async function answer(req: Req): Promise<Reply> {
  const refused = wall(req);
  if (refused) return refused;
  for (const [method, pattern, h] of ROUTES) {
    const m = req.path.match(pattern);
    if (m && method === req.method) return h(req, m);
  }
  if (!warned) {
    warned = true;
    console.debug("[shell] a route the shell does not serve:", req.method, req.path);
  }
  return no(404, WORDS.notHere);
}
