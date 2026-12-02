---
status: built
desk_test: closed 2026-11-22
sources: []
updated: 2026-11-24
---
# DeetsHealth — The agent (`agent/`), as built

> Built 2026-10-21 for Phase 1, the text slice (BUILD-ORDER.md). The design is
> [VOICE-AGENT.md](VOICE-AGENT.md) §8.1 (the call path) and §9 (the test layers); the wire to
> the Rust service is [EHR-SERVICE.md](EHR-SERVICE.md). Where this doc and the code disagree,
> the code wins and this doc is corrected.

**Terms**
- **Typed call:** a call with text in and text out: the real Flow, the real LLM service, the
  real `ehr`, no audio (test layer 3).
- **Replay cache:** each request to Claude is kept on disk under a hash of its exact
  parameters, and replayed when the same request comes again.

## 1. Run it
```
cd agent
uv sync                                   # once; uv is at ...\WinGet\Packages\astral-sh.uv_*\uv.exe until the shell restarts
uv run python scripts/gen_proto.py        # after any change to ehr.proto
uv run python harness/typed_call.py       # type a call (record mode)
uv run python harness/typed_call.py --script tests/scripts/book_a_visit.txt
uv run python harness/show_call.py        # the newest call record as a timeline (--all: every event)
uv run pytest                             # replay only: no tokens
uv run ruff check .
```
`ehr` must be built (`cargo build -p deetshealth-ehr`) and the dev certificates made
(`cargo run -p deetshealth-ehr --example dev_certs`). The harness starts `ehr` itself on a
free port.

**The request log and the EHR ledger** (schema 12, the owner, 2026-11-15: "log it and tag it"):
each `llm` event also holds what was sent to Claude, as a delta: `system` when the role prompt
changed, `new_messages` added since the last request, or `all_messages` when a step change
rewrote the context (compared without cache markers and thinking blocks). `epic` events hold
ehr's own requests to the EHR from `CloseCall` (`ehr/src/ledger.rs`): the gRPC call that sent
it, the request by resource and parameter names, the HTTP status, the time, the results and
the bytes, never a value. ehr keeps them in the session even when the agent stopped waiting
(`service.rs` › `ledgered`), so a timeout still shows what Epic did. `harness/show_call.py
--requests` prints both. Synthetic test calls only, like the rest of the record.

**The repeat guard** (`call.py` › `TurnCollector`, the owner, 2026-11-15): the first model reply
after a fixed line is held while it reads as that line; the line again is dropped before the
voice gets it, and when the model then said nothing new and called no tool, it is asked once to
act (`note.repeat_dropped`). A normal reply goes on at the first word that differs. Each drop is
a `repeat_dropped` event. Test: `test_repeat_guard.py`. Without a note the model repeats the
line again (tried 2026-11-15, 2 of 2).

**The dev call record** (2026-11-11, the owner's ask): each typed call writes one JSON Lines
file to `agent/calls/` (committed to the private repo since 2026-11-11, the owner's call;
synthetic only, so never type a real person's details), and the harness prints its path and a cost line at the
end. It holds both sides of the conversation, each Flow node, each tool call with its
arguments, result and time, each Claude request (replayed or live, time to first event, time to
the first word and to the first tool call, total time, tokens, thinking blocks dropped, or the full error), each `ehr` call (name, time,
outcome), and the full text of library warnings and errors. `--no-record` turns it off.
**Synthetic callers only**: the record holds what the PHI wall keeps out of the logs. Only the
harness opens one (`deets_agent/call_record.py`); a deployed call has no path to it.

The agent's "today" in a typed call is Monday, October 26, 2026 (§3); `--today real` uses the
real date, but the fake slots are then in the past.

**Fake callers** (`ehr/src/verify.rs`): Jordan Ellis, 1984-03-12, has a visit on November 10.
Priya Raman, 1971-11-30, has none. Casey Morgan and Casey Morgen share 1990-06-05, so neither
verifies. The text code is always `246810`. No text is sent. The harness prints these at
the start of every typed call (2026-11-11; the owner got stuck at the code step without them).

**The kept scripts** (`tests/scripts/`, each one also a replay test in `test_typed_call.py`):
`book_a_visit.txt` (verify, book, next visit, goodbye), `leave_at_greet.txt` and
`leave_at_code.txt` (the caller says goodbye before and during verification; the call must
end with the goodbye line and no hand off). The full list is `tests/scripts/`; the newest,
`visit_reason_offer.txt` (2026-11-13), asks for the next visit and its reason in one turn, then
for something the agent cannot do: the offer of a person, a "no", and the call goes on
(FUTURE-SETTINGS.md §9, §10). All 13 were recorded again on 2026-11-13 for the new prompt.

## 2. The parts
| File | What it does |
|---|---|
| `deets_agent/flow.py` | The nodes: greet, verify, menu, schedule, goodbye, hand off. Each node's tools and the global ones (`hand_off`, `end_call`, `emergency`, `medical_question`). The fixed lines (`_say`), the name guard. |
| `deets_agent/call.py` | One typed call: the pipeline, the turn collector, `start()`, `say()`, `hang_up()`. With a transport (the dev server), RTVI on and `serve()` in place of `start()` and `say()`. |
| `deets_agent/dev_server.py` | The console's dev server (CHAT.md §6): the caller's seat over RTVI, the watch stream, the catalog API. 127.0.0.1, the launch token, the console's origin only. |
| `deets_agent/rtvi_json.py` | RTVI as JSON text on the seat's WebSocket; logs nothing. |
| `deets_agent/catalog.py` | The catalog of dev call records in SQLite, and the committed annotations file (CHAT.md §7). |
| `deets_agent/ehr_client.py` | The gRPC client: mTLS, a deadline on each call, the edge into `Shielded` types, error kinds. |
| `deets_agent/llm.py` | Pipecat's Anthropic service behind our client: GA only, the replay cache, stale thinking blocks dropped. |
| `deets_agent/call_record.py` | The dev call record: one JSON Lines file per typed or test call, named by its id. Schema 2 (2026-11-12) adds the id, source and scenario to `call_start` and ehr's domain answer to `CheckCode` and `Book`. Each event also goes to the record's listeners (the watch stream). |
| `deets_agent/redact.py` | The PHI-free log processor; `redacted_text` for a wire message. |
| `prompts/AGENT-PROMPT.md` | **Every word**: the role prompt, each step's task, each tool's description, every fixed line. The owner reads and edits it by hand; its top says how. |
| `deets_agent/prompts.py` | Loads AGENT-PROMPT.md and checks it at start-up: every section there, no unknown one, the right `{placeholders}`. |
| `deets_agent/screen.py` | The caller screen: the emergency phrase list, and each caller line to the name guard. |
| `deets_agent/shielded.py` | The Python wrapper for protected data. |
| `deets_agent/ehr_process.py` | Starts `ehr` on a free port and reads its address. |
| `harness/typed_call.py` | The typed call for the owner's desk test. |
| `harness/show_call.py` | Prints a call record as a timeline. |
| `tests/` | The gate with no model, the PHI wall, the LLM client, a whole call from replays. |

## 3. What was decided while building (inside the owner's choices)
- **Pipecat 1.16 with Flows built in** (`pipecat.flows`). The separate `pipecat-ai-flows`
  package stopped at Pipecat 1.4, so it is not used. Raised from 1.13 on 2026-11-11: every
  replay still matched, so no request to Claude changed. 1.16 sends `effort: low` to Haiku 5.5
  when no effort is set (before: thinking off, which made the model speak its reasoning before
  a tool call). We already set `effort: low`, so this changes nothing for us. The 1.16 lock
  also drops `resampy`, `numba`, `llvmlite` and `soxr` and adds `pipecat-resampler`.
- **GA only.** Pipecat sends every request to `client.beta.messages.create` with the beta flag
  `interleaved-thinking-2025-05-14`. Our client drops the flag and calls the GA
  `messages.create`, so the PHI path never uses a beta feature (VOICE-AGENT.md §8.2).
- **The model:** `claude-haiku-5-5`, effort `low`, at most 600 output tokens a reply, prompt
  caching on (config.py). The first typed call: 15 requests, about 1,000 output tokens, most
  input read from the cache; well under one cent.
- **The replay cache:** `replay` (tests; a miss is an error), `record` (the harness; a miss
  calls Claude once and keeps the reply), `live`. Recordings sit in `tests/replays/` and are
  committed, from fake patients only. Each live request logs its token counts, never its
  content.
- **"Today" is set per call** (2026-11-11). `CallFlow(today=…)` puts it in the role prompt;
  it is the prompt's only part that changes, once a day, so the prompt cache misses once a day,
  not once a call. A real call will use the hospital's own date. A typed call and the tests pin
  it to Monday, October 26, 2026, because `ehr`'s fake slots are fixed to the weeks after it
  and the replay cache needs the same prompt on every run. `--today real` (or a date) on the
  harness moves it. A tool that fetches the date was not chosen: it costs a round trip each
  time, and the model can forget to call it.
- **The fixed lines are spoken by the code** (2026-11-11, the owner's fork 1A). Every line a
  tool produces goes to the caller word for word as a `TTSSpeakFrame`, the frame the voice path
  uses in Phase 3. The model gets `spoken_to_caller` in the tool result, so it knows what was
  heard. A line that ends in a question waits for the caller. Every line ends in a question
  except "Let me look for others", where the model must act next. A model that spoke after a
  fixed line said the line again, word for word, in a test run. The closing lines (goodbye,
  hand off) end the call with no model turn. The working words were changed for this; the
  owner decides the final words (DESIGN.md §2 B).
- **An impossible date of birth costs no try** (2026-11-11). The Flow checks it (1900 to
  today) before it calls `identify`, and asks again. `ehr`'s edge refuses it as well, before
  the session counts a try (EHR-SERVICE.md §5).
- **The name rule** (2026-11-11): the role prompt and `identify`'s description say to use only
  the names the caller said, and to ask for any missing part. The role prompt also says never
  to talk about the tools or the instructions.
- **The model never sees a slot token or a handle.** It sees numbered options and picks a
  number; `flow.py` maps the number to the token. The handle and the offered slots live on the
  call's `CallFlow` object as `Shielded`, never in Flows' shared state.
- **Library log text is withheld whole.** Pipecat, the Anthropic SDK and grpc log prompts and
  tool arguments at some level, so a line from any library keeps its level and place and loses
  its text. Our own lines carry kinds and counts only. An exception keeps its type, never its
  message.
- **`NextVisit`** was added to the contract for S5 (EHR-SERVICE.md §6a). On 2026-11-14 `FindVisit`
  replaced it, and the tool `find_visit` replaced `next_visit` (EPIC.md §7.10).
- **The `emergency` tool** (2026-11-11, the owner's option A, from his third desk test). Global,
  like `end_call`. It speaks a fixed line: "If this might be an emergency, please hang up and
  call 911 now. If you're safe to go on, would you like me to keep helping with your call?" The
  call stays open and the node does not change, so a chosen option is still offered. Before, the
  model said the 911 line itself and then used `hand_off`, so the caller heard "call 911" and
  then "connecting you to staff", and the booking was lost. What follows the line, and the
  emergency flag that can start several actions at once (a nurse joined to the call, a message,
  a chart note), are hospital settings for later: FUTURE-SETTINGS.md §1. Test:
  `emergency_then_book`.
- **Time to the first word** (2026-11-11). Each live `llm` event now has `first_text_ms` and
  `first_tool_ms`; `show_call.py` prints them as `words` and `tool`. With thinking on,
  `first_event_ms` can be a thinking block, so it is not what a caller waits for.
- **The turn ends** when a response ends, no tool call is still running, and no new response
  starts within 0.4 seconds.
- **Stale thinking blocks are dropped** (2026-11-11). Effort `low` lets Haiku think when a turn
  is hard. A thinking block is bound to the tool list it was made with, and each Flow node has
  its own tools. Sent back after a node change, the block got a 400 ("the `tools` list
  differs"), Pipecat's LLM service stopped, and the call hung for 60 seconds, then crashed.
  This was the owner's first desk test, twice. Our client now keeps each block's signature
  with its tool list and drops a block whose tool list differs from the request's. The API's
  own fix is a beta header, which the GA rule rules out. Test: `test_llm.py`.
- **A failed Claude request ends the call at once** (`CallFailed`), not after the 60-second
  turn limit.
- **`end_call` is global, like `hand_off`** (2026-11-11, the owner's second desk test). Before,
  only the menu and schedule steps had it. In the call logs: "end call" at the code step got
  `hand_off` ("connecting you with a member of our staff"); "goodbye" at the greeting got a
  goodbye in the model's own words and the call stayed open; a caller who said "or I'm done"
  got an unasked goodbye in the model's own words. The role prompt now says: on goodbye, use
  `end_call`; never say goodbye in your own words; a caller who only wants to hang up does not
  need a person.
- **Words before a tool are checked, not held** (2026-11-11, the owner's fork C). On a voice
  call the model's words are spoken as they stream; a tool call in the same reply comes after
  them. Holding every reply until it ends would add 0.4 to 0.7 seconds to each one (the time
  from first event to the end, in the typed-call records) and would remove "let me check"
  before a slow tool. So: the role prompt says to say nothing with `end_call`, `hand_off` or
  `emergency`; `llm.py`'s `WordsBeforeTool` reads each reply's blocks (text, then
  tool_use) and notes every tool call that came after words; the call record writes it as
  `words_before_tool`, and `show_call.py` prints it with `!!`; the replay tests fail on any
  words before a fixed-line tool (`config.SILENT_TOOLS`). The check reads the API's events, not
  Pipecat's frames: the tool-call frame is a system frame and can overtake the text frames
  before it (a frame-based first try passed on live runs and failed on replay).
- **Code before prompt: the caller screen, the medical line, the name guard** (2026-11-11, the
  owner's 1A and 2A: "tools give us a route to add more config and more levers later").
  - **`medical_question`** (global): a fixed line, "I can't answer medical questions, but a
    clinician can talk with you about that at your visit. Shall we go on with your visit?" It
    first ended in a statement; the model then spoke next and said the line again, so it ends in
    a question like every fixed line. The agent never screens symptoms: that is clinical triage,
    for a hospital-approved script only. Test: `medical_question`.
  - **The caller screen** (`screen.py`, first in the pipeline): it reads each caller line before
    the model does. A phrase on the emergency list ("chest pain", "can't breathe", "am I dying",
    "overdose", "911", …) makes the code speak the 911 line itself: the caller's line and the 911
    line go into the context, and the model does not run. It fires once per call; later matches
    are recorded and left to the model's tool. "I'm dying to get in" does not match. The list is
    a hospital setting later; the full list is in FUTURE-SETTINGS.md §3, checked against the code by `test_screen.py`. Tests: `test_screen.py`,
    `emergency_then_book` (the screen now speaks that line, not the model).
  - **The name guard**: `identify` runs only when each word of both names is a word the caller
    said on this call (the screen feeds every line to `CallFlow.heard`, kept as `Shielded`). If
    not, the agent asks for the full name again, and no try is used. This replaces the prompt
    rule alone ("Billy Bob" sent as both names). Test: `test_gate.py`. Since 2026-11-16 a name
    the caller spelled letter by letter counts too (`_spelled`: each run of two or more single
    letters in one line, "D E R R I C K, space, L I N"); speech-to-text had heard "Derek Lynn"
    and the guard refused the spelled name. Test: `test_screen.py`.
  - **Off-topic**: one prompt rule. Small talk (a greeting, a thank-you) is fine; anything else
    gets no answer, not even arithmetic, and the agent says kindly in one sentence that it can
    only help with visits, then asks what the caller needs. The first version only said to name
    what it can help with, and the model still gave sums ("17 plus 6 is 23"; the owner's desk
    test, 2026-11-11). Test: `off_topic` (a sum fails the invented-value check).
  - **The invented-value check** (`TurnCollector`): each model reply is checked for a number,
    a time, a month or a day that is in none of the role prompt, the caller's lines or the
    fixed lines. A hit is an `invented_value` event (`!!` in `show_call.py`); every replay test
    fails on one.
- **The read-back** (2026-11-11, the owner's option A, from "ellis jordan 21 3 1984": the name
  order and the day were both wrong, so no code came). `identify` no longer looks anyone up: it
  reads the name and date of birth back as a fixed line ("I have Jordan Ellis, born March 12,
  1984. Is that right?") and keeps them as `Shielded`. Only `confirm_details`, after the caller
  says yes, sends them to ehr. A correction is a new `identify` and a new read-back, so a slip
  costs no try. It repeats only the caller's own words, so it tells them nothing about the
  record. Cost: one short turn per call. Tests: `test_gate.py`, `read_back_correction`.
- **The prompt file** (2026-11-11, the owner's ask: one file to read and hand-edit). Every word
  the model reads and every fixed line is in `agent/prompts/AGENT-PROMPT.md`; `flow.py` holds the
  logic only. `prompts.py` loads the file at start-up and stops with a message on a missing or
  unknown section or a wrong placeholder (`test_prompts.py`). An edit changes the prompt, so the
  kept scripts must be recorded again (a cent or so); the replay tests then show what changed.
- **The gaps of 2026-11-24** (the owner: "Can we do the caller gaps now?"; his two forks, both
  the first option). Tested first: three live draws of a caller line with a medical question and
  a request; the words-before-tool events in every record on disk.
  - **A medical question and a request in one line: both in one reply.** Before, 2 of 3 draws
    spoke only the medical line and dropped the search, and 1 of 3 never spoke it.
    `medical_question` now takes `also_asked`. With it true the code speaks the line as a
    statement (`line.medical_question_then`) and sends `note.after_medical`, so the model goes on
    to the request in the same turn, as after the 911 reminder. The `role` rule changed from "do
    that first" (2026-11-11, below) to this. 5 of 5 live draws held. Test:
    `medical_with_request`.
  - **Off-topic: a tool with a fixed line** (`off_topic`, `line.off_topic`), as for a medical
    question. The prompt rule that let the model refuse in its own words is gone. Each use is a
    tool call in the record. Test: `off_topic`.
  - **A time or a day of the month said in words** ("three thirty", "half past two", "November
    third", "noon") counts in the invented-value check by its value (`call.py › _worded`). A bare
    number word does not ("option one"). No prompt word changed for it. Test: `test_screen.py`.
  - **Words before a fixed-line tool: no change.** Fork C stands (above): 0 such events in 154
    tool calls on record (the 9 records in `agent/calls/` and that day's 15 recordings).
  - **Decided inside his choices** (for his review): the draft words of the five new sections
    and of the two changed `role` rules; `also_asked` is a required true or false; `off_topic` is
    a tool of every step and one the model says nothing with (`config.SILENT_TOOLS`); the minute
    words the check reads ("fifteen", "thirty", "forty-five", "o'clock"; not "twenty", which reads
    as a count).
  - **Desk test:** `npm run dev` (after a restart), a typed call on Local as Jordan Ellis. After
    the code, type a medical question and a request in one line: the reply is the medical line
    and then the times, with no question between them. Type a medical question alone: the line
    ends in its question. Type "17+6?": the off-topic line, word for word, and the Tools panel
    shows `off_topic`.
- **Worry is not a medical question** (2026-11-11). "I'm safe, I'm just worried. Please book
  option 1." got `medical_question` and no booking. The rule now says worry alone is not a
  medical question, and a request in the same sentence is done first with its own tool.
- **How many tools** (2026-11-11). Anthropic's tool-search page: selection accuracy degrades
  past 30 to 50 tools; standard tool calling fits fewer than 10. Each node now offers 6 to 8
  (4 global: `hand_off`, `end_call`, `emergency`, `medical_question`). Anthropic's server-side
  tool search is **not HIPAA-eligible**, so it is ruled out on the PHI path; past about 10 tools a
  node, the answer is our own client-side search or smaller nodes. Each node change also
  changes the tool list, which rewrites the prompt cache (about 2,000 tokens) and caused the
  thinking-block crash; the API's mid-conversation tool changes would avoid it but are beta.
- **A statement line with a note** (2026-11-12). The safety reminder must end in a statement
  (the owner: do not ask again), and the model then said it a second time and stopped. A
  `note.*` section in the tool result now says what comes next, and the model went on with the
  read-back in the same turn. Use a note for any future statement line. There are now 5 global
  tools (`safety_reminder` added; CALL-FLOW.md §3), so each node offers 7 to 9.
- **Confirm before booking** (the owner's choice A, 2026-11-12). A test call booked option 2,
  then "option 3 instead" booked a time from a new list with new numbers, and the first visit
  stayed booked. Now `choose_option` reads the time back and `book` books only that; option
  numbers kept their time for the whole call until 2026-11-24 (the owner's N2: each new search
  starts again at Option 1; the read-back says the time, and the booking key follows the time,
  not its number); a change goes to staff by `change_visit`
  (moving and cancelling go to staff, BUILD-ORDER.md). With `flag_for_staff` and
  `change_visit`, the schedule node offers 10 tools.
- **The token cap and a cut-off reply** (the owner, 2026-11-12). In one recording the model
  spent the whole 600-token cap on thinking, wrote no reply, and the call sat silent until the
  turn limit. The owner raised the cap and asked for code to flag the call for review. Built:
  `_CutOffGuard` holds back thinking until text or a tool starts (no later speech), drops a
  cut-off reply, speaks `line.one_moment`, raises a `token_cap` review flag and retries once at
  `RETRY_MAX_TOKENS` (FLAGS.md §8).

## 4. Known gaps
- **A second cut-off is still silence** (2026-11-12). The first reply cut off by the token cap
  is handled: the holding line, a review flag and one retry at a higher cap (FLAGS.md §8). If
  the retry is cut off too, it is flagged (`final`) but the caller hears nothing until they
  speak again. Not seen yet.
- **The model's words before a fixed-line tool: held by the prompt, not by code** (fork C,
  §3). A live call can still break the rule. The record and the tests find it, but the caller
  has already heard it. Pipecat 1.16's Anthropic fix does not close it: that fix only sets the
  effort we already set (§3).
- **The emergency screen is a phrase list.** It catches the phrases on it and nothing else;
  the model's `emergency` tool covers the rest. It reads English text only; another language
  needs its own list. It fires once per call (§3).
- **The model decides what is a medical question.** The fixed line is in code (§3); the choice
  to use it is the model's. A medical question asked together with a request now gets both in
  one turn (§3, "The gaps of 2026-11-24"); whether a line holds a medical question at all is
  still the model's call.
- **Off-topic: the choice is the model's.** The refusal is a fixed line since 2026-11-24 (§3);
  the model still decides what is off-topic.
- **The model's own words: values checked, wording not.** The invented-value check (§3) finds
  a number, month or day that no one gave the model, in the record and in the tests; it does
  not stop a live caller hearing it. Since 2026-11-24 it reads a time or a day of the month
  said in words; a number said in words alone ("twenty minutes") is still not caught.
- **The name guard checks words, and spelled letters.** On a voice call it compares the model's
  names with the speech-to-text words, so a name the transcriber spells one way passes only if
  the model spells it the same way, or the caller spelled it out (2026-11-16). ehr's match still
  needs the record's name within one letter: a misheard name the caller never spells sends no
  code, and the caller hears the same words either way.
- **A dead voice ends a voice call** (2026-11-16). A voice call first asks Cartesia whether the
  active voice still exists (`dev_server.py › _voice_missing`; a 404 refuses the call with a
  message for Config › Voice). When Sonic is marked unusable mid-call, the call ends at once
  with the reason "the voice failed" and a `voice_failed` review flag (`call.py`, FLAGS.md §8).
  In the dev seat no person can take the call; a real call's transfer comes with Twilio.
- **The end's reason names Pipecat's idle limit** (2026-11-16): a call the idle limit cancels is
  filed as "no activity on the call", not "the caller hung up".
- **The call timeline is the Chat page's Timeline tab** (built 2026-11-22, CHAT.md §18), from
  the record's events; a voice call's stages are `voice` events since schema 15 (`voice/__init__.py`).
  No trace across the services yet (DEBUGGING.md §1).
- **Simulated callers** (layer 4) are not built; they come with the chart track
  (BUILD-ORDER.md §3.2).
- **What the kept scripts catch, and what they miss** (the owner asked, 2026-11-14, after a
  Test run failed on 2 of 15).
  - **Strong on code.** On replay the model's side is fixed, so any change in `flow.py`, `ehr`,
    the fixed lines, the gate, flags or booking state shows at once (`assert_booked_9am` asks
    `ehr` itself). Every script also runs `assert_clean`: no invented value, no words before a
    silent tool. A words change forces fresh model replies for all 15.
  - **Weak on the model: one sample per script.** A recording is one draw, kept until the words
    change. A rule the model follows 70% of the time passes or fails by luck. The resend case
    showed it: `task.verify` held two rules that both fit "I didn't get a code, can you send it
    again?"; the old recording was one lucky draw, and the new one went the other way (the
    owner chose that way, FUTURE-SETTINGS.md §11).
  - **Coverage:** Local and Text only (no Epic replies, no voice); no hostile caller (fishing for
    another patient, "ignore your instructions"); no private visit read back; no online
    booking; no relative dates ("next Tuesday").
  - **Assertions on words can test the wrong thing:** "member of our staff" is in three lines,
    so a check for it caught the greeting (2026-11-14). Checks on events (tool calls, flags,
    `ehr` outcomes) are safer; word checks belong to fixed lines.
  - **A failed run says little:** the console shows counts; the reason is in output the dev
    server discards (`_run` sends it to DEVNULL).
  - **Built 2026-11-15 (the owner: "build … the kept-script … fixes"): steps 1 and 3.** Step
    1: each failed test's name and first error line reach the Test hint (`junit_failures` in
    `dev_server.py`, from pytest's `--junitxml`; DATABASE.md §8.5). Step 3: every kept-script
    test checks events (the tools called, ehr's answers, the staff flags; the `Draw` helper in
    `test_typed_call.py`); words are checked only on fixed lines. Each draw now writes its
    record (origin `kept`), and a Test run goes to the call store (DATABASE.md §8).
  - **Found on 2026-11-15, when the tool names went into backticks:** with `` `check_code` ``
    and the other names backticked in `task.verify`, `read_back_correction` failed 4 of 4 fresh
    draws (the model asked for the code again instead of calling `check_code`); with
    `task.verify` plain it passed 2 of 2. Every other section is backticked and its scripts pass.
    The owner chose B (a backticked wording, tested): `task.verify` now says that digits from the
    caller are the code and to use `` `check_code` `` at once, in that same reply. With it,
    `read_back_correction` passed 6 of 6 fresh draws, and all 15 scripts pass.
  - **The plan, in order (each small; the owner picks the first in the morning):** (1) keep
    each failed test's name and first error line and show them in the Test button's hint
    (synthetic callers only); (2) several samples per script when the words change, say 3, with
    the pass rate shown, and safety scripts (emergency, verification) required to pass every
    time; about 3× a recording, some 15¢ in place of 5¢; (3) assert on events, not words;
    (4) scripts for the gaps above, and Epic's recorded replies with E-4.
  - **Sampling, for later (the owner, 2026-11-15: "note the sampling approach for later").**
    One failed draw cannot tell chance from a cause; on 2026-11-15 a failure first read as
    chance failed 4 of 4 fresh draws. The way: run each script k times with fresh model replies
    (delete the script's new replies between draws, or a run with no cache), report pass^k,
    and keep the failing draws' records for the request log. About $0.003 per draw; 5 draws of
    all 15 scripts is about 25¢.
- `grpcio` is the wheel on dev; the FIPS build against OpenSSL is a deploy-image step
  (EHR-SERVICE.md §6).
