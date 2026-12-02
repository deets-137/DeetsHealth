"""The shell's fixtures (docs/ops/PUBLIC-DEMO.md §11): every GET the console makes, answered by
the real dev server over a throwaway store, written as JSON for console/demo/.

    uv run python scripts/shell_fixtures.py --calls DIR --out DIR

Run by scripts/shell-fixtures.mjs, which makes the throwaway database, records the kept scripts
into DIR with the typed harness (replay mode: no tokens) and sets the store's environment. Never
point it at agent/calls/ or the dev database: Teams › People, the audit trail and the logs there
hold real names and emails. People and the audit trail are not taken at all: the shell has its
own cast (console/demo/cast.ts).
"""

from __future__ import annotations

import argparse
import json
import re
import secrets
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from starlette.testclient import TestClient

from deets_agent.dev_server import ROUTE_NEEDS, TOKEN_HEADER, State, build_app

ORIGIN = "http://localhost:1"
# The filters Analytics sends one at a time (dev_server.py › stats' words). Every call is made
# today, so each range answers the same: one take serves them all.
STAT_FILTERS = {
    "origin": ("test", "kept", "typed", "live"),
    "outcome": ("booked", "handed_off", "abandoned", "crashed", "locked", "ended"),
    "ehr": ("local", "epic"),
    "seat": ("text", "voice"),
}
# What must never be in a fixture: an email, or a phone number that is not one of the
# sandbox's own 555 numbers. A phone is written with separators ("608-555-0140", "(608)
# 555 0140") or as E.164 ("+16085550140"); a bare run of digits is an id (Epic's visit type
# codes are ten digits).
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE = re.compile(
    r"(?<![\d+])\+1(\d{3})(\d{3})(\d{4})(?!\d)|(?<![\d-])\(?(\d{3})\)?[ .-](\d{3})[ .-](\d{4})(?![\d-])"
)


def take(client: TestClient, token: str, path: str) -> Any:
    r = client.get(path, headers={TOKEN_HEADER: token, "origin": ORIGIN})
    if r.status_code != 200:
        raise SystemExit(f"[shell] {path}: {r.status_code} {r.text[:200]}")
    return r.json()


def scrub_check(name: str, body: Any) -> None:
    text = json.dumps(body)
    if EMAIL.search(text):
        raise SystemExit(f"[shell] {name}: holds an email; not written")
    for m in PHONE.finditer(text):
        if (m.group(2) or m.group(5)) != "555":
            at = text[max(0, m.start() - 40) : m.start()]
            raise SystemExit(
                f"[shell] {name}: holds a phone number outside 555 after {at!r}; not written"
            )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--calls", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.calls.resolve() == (Path(__file__).resolve().parents[1] / "calls").resolve():
        raise SystemExit(
            "[shell] --calls is agent/calls/: the owner's own records. Use a fresh folder."
        )

    token = secrets.token_hex(16)
    state = State(token, {ORIGIN}, 8790, calls=args.calls)
    app = build_app(state)
    api: dict[str, Any] = {}
    calls: dict[str, Any] = {}
    with TestClient(app) as client:
        # A fresh store has no owner row (the dev server takes it from Cloudflare's group), so
        # ehr would refuse the reads that name a person. A made-up owner, alone on the list, gets
        # Deets (users.rs › seed). Its address never leaves this store: People is not taken.
        assert state.ehr is not None and client.portal is not None
        client.portal.call(state.ehr.seed_users, ["owner@shell.invalid"])
        state.identity.forget()
        for path in (
            "/agent/health",
            "/agent/me",
            "/agent/roles",
            "/agent/prompt",
            "/agent/system",
            "/agent/hospital",
            "/agent/anthropic",
            "/agent/voice/settings",
            "/agent/resources",
            "/agent/sandbox?ehr=local",
            "/agent/catalog",
            "/agent/logs?limit=2000",
            "/agent/stats",
        ):
            api[path] = take(client, token, path)
        for name, words in STAT_FILTERS.items():
            for word in words:
                api[f"/agent/stats?{name}={word}"] = take(
                    client, token, f"/agent/stats?{name}={word}"
                )
        for row in api["/agent/catalog"]["calls"]:
            calls[row["id"]] = take(client, token, f"/agent/calls/{row['id']}")["events"]
        flags = {}
        for row in api["/agent/logs?limit=2000"]["calls"]:
            if row["staff_flags"]:
                flags[row["id"]] = take(client, token, f"/agent/flags/{row['id']}")["flags"]
        api["flags"] = flags

    needs = {f"{m} {p}": need for (m, p), need in ROUTE_NEEDS.items()}
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "calls").mkdir(exist_ok=True)
    for old in (args.out / "calls").glob("*.json"):
        old.unlink()
    for name, body in (
        ("api", api),
        ("needs", needs),
        *((f"calls/{k}", v) for k, v in calls.items()),
    ):
        scrub_check(name, body)
        (args.out / f"{name}.json").write_text(
            json.dumps(body, indent=1, sort_keys=True) + "\n", encoding="utf-8"
        )
    print(f"[shell] {len(api)} routes, {len(calls)} calls, {len(flags)} flagged, written to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
