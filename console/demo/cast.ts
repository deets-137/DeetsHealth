// The shell's people (docs/ops/PUBLIC-DEMO.md §11): made up, every one. The fixtures carry no
// person: Teams › People, Security › Auth and the audit trail start from this cast. Emails use
// example.com, the domain kept for examples (RFC 2606), so none can reach anyone.
import type { Person } from "../src/agent/api";

/** The visitor's own row: the one `/agent/me` speaks for. */
export const VISITOR_ID = "00000000-0000-4000-8000-000000000001";

const at = "2026-11-24T17:00:00Z";
const person = (
  id: string,
  first: string,
  last: string,
  role: string,
  extra: Partial<Person> = {},
): Person => ({
  id,
  email: `${first}.${last}@example.com`.toLowerCase(),
  name: `${first} ${last}`,
  owner: false,
  added_by: "Sam R.",
  added_at: at,
  last_seen_at: at,
  first_name: first,
  last_name: last,
  phone: null,
  phone_verified: false,
  source: "access",
  photo_at: null,
  role_ids: [role],
  ...extra,
});

export const CAST: Person[] = [
  person("00000000-0000-4000-8000-000000000010", "Sam", "Rivera", "deets", { owner: true, added_by: null }),
  person(VISITOR_ID, "Guest", "Visitor", "deets", { email: "guest@example.com", name: "Guest Visitor" }),
  person("00000000-0000-4000-8000-000000000011", "Morgan", "Lee", "director"),
  person("00000000-0000-4000-8000-000000000012", "Avery", "Chen", "clinician"),
  person("00000000-0000-4000-8000-000000000013", "Casey", "Park", "senior_analyst"),
  person("00000000-0000-4000-8000-000000000014", "Riley", "Shah", "compliance"),
];
