// The shell's store (docs/ops/PUBLIC-DEMO.md §11): what one visitor changed, in their own
// browser. Seeded from the fixtures on first use; `deets.health.shell` in localStorage, so the
// console's own keys (theme, layout) never collide with it. A store that cannot be read or
// written (a private window, blocked storage) starts from the fixtures each load.
import type { AuditRow, CallEvent, CallRow, Lever, Level, Person, Role, SettingVersion } from "../src/agent/api";
import { CAST, VISITOR_ID } from "./cast";
import api from "./fixtures/api.json";

const KEY = "deets.health.shell";
/** The visitor's role, set by the host page's picker (deets.solutions/deetshealth/demo/). */
export const ROLE_KEY = "deets.health.shell.role";
/** The scripted calls the visitor ran that the store keeps; older ones fall off. */
const KEEP_CALLS = 12;

/** One saved version and its values. */
export type Version = SettingVersion & { values: unknown };
/** The settings services, by route. */
export const SETTINGS = {
  "/agent/prompt": "prompt",
  "/agent/system": "system",
  "/agent/hospital": "hospital",
  "/agent/anthropic": "llm",
  "/agent/voice/settings": "voice",
} as const;
export type Service = (typeof SETTINGS)[keyof typeof SETTINGS] | "roles";

type Annotations = { label?: string; note?: string; keep?: boolean; ratings: CallRow["ratings"] };

export type ShellState = {
  versions: Record<Service, Version[]>;
  people: Person[];
  audit: AuditRow[];
  /** Scripted calls run here: their catalog rows and events, newest last. */
  calls: { row: CallRow; events: CallEvent[] }[];
  annotations: Record<string, Annotations>;
};

type Fixture = { versions: SettingVersion[]; values?: unknown; active?: unknown; roles?: Role[] };
const fixture = (path: string) => (api as Record<string, unknown>)[path] as Fixture;

function seed(): ShellState {
  const versions = {} as Record<Service, Version[]>;
  for (const [path, service] of Object.entries(SETTINGS)) {
    const f = fixture(path);
    versions[service] = f.versions.map((v) => ({ ...v, values: f.values }));
  }
  const roles = fixture("/agent/roles");
  versions.roles = roles.versions.map((v) => ({ ...v, values: roles.roles }));
  return { versions, people: structuredClone(CAST), audit: [], calls: [], annotations: {} };
}

function load(): ShellState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as ShellState;
  } catch {
    /* unreadable: start from the fixtures */
  }
  return seed();
}

export const state: ShellState = load();

export function save(): void {
  while (state.calls.length > KEEP_CALLS) state.calls.shift();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* full or blocked: this load keeps it in memory */
  }
}

/** Start over: the host page's button calls this through a reload. */
export function reset(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** The visitor's row, with the role the host page picked. */
export function visitor(): Person {
  const me = state.people.find((p) => p.id === VISITOR_ID) ?? state.people[1];
  let picked: string | null = null;
  try {
    picked = localStorage.getItem(ROLE_KEY);
  } catch {
    /* no pick */
  }
  if (picked && activeRoles().some((r) => r.id === picked)) me.role_ids = [picked];
  return me;
}

export const activeVersion = (service: Service): Version =>
  state.versions[service].find((v) => v.active) ?? state.versions[service][0];

export const activeRoles = (): Role[] => activeVersion("roles").values as Role[];

/** The visitor's level on each lever: the highest of their live roles. */
export function levels(): Record<Lever, Level> {
  const rank: Record<Level, number> = { none: 0, view: 1, edit: 2 };
  const out = {} as Record<Lever, Level>;
  const mine = activeRoles().filter((r) => visitor().role_ids.includes(r.id));
  for (const lever of (fixture("/agent/roles") as unknown as { levers: Lever[] }).levers) {
    out[lever] = mine.reduce<Level>((best, r) => (rank[r.levels[lever]] > rank[best] ? r.levels[lever] : best), "none");
  }
  return out;
}

/** A new version of a service, active, with the visitor's name on it ("MM-DD | n"). */
export function newVersion(service: Service, values: unknown): Version {
  const list = state.versions[service];
  const now = new Date();
  const day = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const n = list.filter((v) => v.label.startsWith(`${day} |`)).length + 1;
  const v: Version = {
    id: Math.max(0, ...list.map((x) => x.id)) + 1,
    label: `${day} | ${n}`,
    active: true,
    created_at: now.toISOString().replace(/\.\d+Z$/, "Z"),
    created_by: visitor().name,
    values,
  };
  for (const old of list) old.active = false;
  list.push(v);
  save();
  return v;
}

/** One audit row, by the visitor. */
export function audit(row: Partial<AuditRow> & Pick<AuditRow, "action" | "allowed">): void {
  const me = visitor();
  state.audit.push({
    seq: (state.audit[state.audit.length - 1]?.seq ?? 0) + 1,
    at: new Date().toISOString(),
    actor: me.id,
    source: "person",
    roles: [...me.role_ids],
    roles_version: activeVersion("roles").id,
    lever: null,
    level: null,
    object_kind: null,
    object_id: null,
    data_class: null,
    fields: [],
    before_version: null,
    after_version: null,
    ...row,
  });
  save();
}
