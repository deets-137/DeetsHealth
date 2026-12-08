# DeetsHealth

**A no-code agent harness for healthcare teams.** A clinic manager or nurse lead sets up a
patient-facing AI agent in a web console: what it says, the clinic's hours and visit types,
the booking rules, the voice, the model, and which staff can see what. Then they watch every
call, review it, and score it. No code at any step.

The first agent is a **phone agent for a clinic's patients**. It books visits and answers direct
questions from the patient's chart (upcoming visits, medicines, results), but only after it
verifies the caller with two factors.

**[Try the live demo →](https://deets.solutions/deetshealth/demo/)** The real console in your
browser, loaded with synthetic calls and sandbox patients. Nothing to install and no sign-in.

> **Status:** a working prototype, built against synthetic data only. Test calls run in the
> browser, typed or spoken, against sandbox patients (a local sandbox and Epic's public FHIR
> sandbox). No real patient record and no real phone call has ever touched it. Connecting a
> live phone line to a real clinic would need every vendor's HIPAA business associate
> agreement signed first.

## What makes it interesting

- **The model never chooses a patient.** Caller verification happens in Rust, not in the
  prompt. Once a caller is verified, every chart and booking tool is bound to that patient on
  the server. No tool takes a patient argument, so a caller cannot talk the model into reading
  someone else's chart.
- **Protected data cannot leak into a log by accident.** Patient data travels in a Rust wrapper
  type (`Shielded<T>`) with no `Debug`, `Display` or `Serialize`. Code that would print it does
  not compile. Each protected field is encrypted on its own in Postgres.
- **Two-factor caller verification:** something the caller knows (date of birth, or a chart
  fact asked in a way that reveals nothing) and something they have (a one-time code by text).
- **No-code configuration.** Every word the agent speaks, each clinic list, the booking rules,
  the voice vendor (Cartesia or ElevenLabs) and the model's settings are edited in the console.
  A save reaches every call that starts after it.
- **Staff roles and a tamper-evident audit trail.** Access is granted per role, lever by lever.
  Every staff action is logged to a hash-chained audit trail that the console can verify.
- **Tests without spending tokens.** Each request to Claude is recorded once and replayed after.
  The agent's test suite, including full scripted calls, runs offline and for free.
- **Analytics for the people running it:** outcomes, cost per call, latency, logs, and calls
  the agent flagged for a nurse.

## How it fits together

```
 caller (browser test call today; phone via Twilio later)
   │  voice: Cartesia or ElevenLabs (speech in and out)
   ▼
 agent/   Python call loop: Pipecat + Pipecat Flows, Claude via the Anthropic API
   │  gRPC over mutual TLS
   ▼
 ehr/     Rust service: caller verification, tool binding, booking, audit, encrypted store
   │  FHIR R4, SMART Backend Services sign-in
   ▼
 the EHR (Epic first; any FHIR server)

 console/ web console for clinic staff: configure, test, review, analytics, roles, audit
```

| Layer | Technology |
|---|---|
| Call loop | Python, [Pipecat](https://github.com/pipecat-ai/pipecat), Pipecat Flows |
| Model | Claude, through the Anthropic Messages API (tools, streaming) |
| Speech | Cartesia (Ink and Sonic), ElevenLabs (Scribe and Flash) |
| Core service | Rust, tonic gRPC, mTLS, Postgres |
| EHR | FHIR R4, SMART Backend Services; Epic's sandbox first |
| Console | TypeScript and Vite, no framework; installable as a web app |
| Phone (planned) | Twilio Programmable Voice and Media Streams |

## Repository layout

```
agent/     the Python call loop, its dev server, the typed-call harness and tests
ehr/       the Rust service and its gRPC contract (ehr/proto/)
core/      shared Rust crate: the Shielded<T> wrapper, encryption, the FHIR client
vendors/   the catalog of voice and model vendors, their settings and cost
console/   the staff web console
scripts/   dev server, checks, local Postgres, FHIR probe
docs/      design, architecture and security docs
archive/   code from this repo's earlier life as a patient health-record viewer (not built)
```

## Run it locally

You need Rust, Node.js and [uv](https://docs.astral.sh/uv/) (it brings Python 3.12).
Postgres is optional: without it, the console runs without the call store.

```
npm install
cd agent && uv sync && cd ..
cargo run -p deetshealth-ehr --example dev_certs   # once: local dev certificates
npm run dev                                        # starts the agent and the console
```

`npm run dev` prints the console's address. Live test calls need API keys: copy `.env.example`
to `.env`, add your own keys, and run `npm run env:check` to see what is missing. The agent's
tests need no keys:

```
cd agent && uv run pytest        # replays recorded model calls; no tokens spent
node scripts/protoc.mjs          # once, before a plain cargo build: fetches a pinned protoc
cargo test -p deetshealth-ehr
```

## Read more

- [Design and scope](docs/DESIGN.md): what the product is, who it is for, what is decided.
- [The phone agent](docs/architecture/VOICE-AGENT.md): research, vendor choices and the
  reason for each decision.
- [Security design](docs/architecture/SECURITY.md) and
  [the regulations behind it](docs/architecture/REGULATIONS.md) (HIPAA and state law).
- [The web console](docs/architecture/CONSOLE.md) and
  [access by role](docs/architecture/ACCESS-ROLES.md).
- [The Rust service](docs/architecture/EHR-SERVICE.md) and
  [the agent as built](docs/architecture/AGENT.md).
- [Build order](docs/BUILD-ORDER.md): the phases, from a typed call to a first clinic.

## Data and privacy

This repository holds synthetic data only: sandbox patients and simulated callers. It contains
no real patient record, no real call and no secret. Please do not open issues or pull requests
that contain real health data.

## Author

Built by **Aditya Sundaram**.

- Email: [adityasundaram2013@gmail.com](mailto:adityasundaram2013@gmail.com)
- GitHub: [deets-137](https://github.com/deets-137)
- Portfolio: [deets.solutions/portfolio](https://deets.solutions/portfolio/) ·
  [Resume](https://deets.solutions/resume/)

## License

MIT. See [LICENSE](LICENSE).
