// The shell's calls (docs/ops/PUBLIC-DEMO.md §11): the watch stream, and a test call played from
// a kept script's recording. There is no model behind the page, so a test call is the script's:
// each line the visitor sends moves it on by one caller turn, and the console's input is filled
// with the script's next line. The script is the one named in the label box beside Start (a list
// of the kept scripts is offered there), else `book_a_visit`.
import type { CallEvent, CallRow, LiveInfo, WatchMessage } from "../src/agent/api";
import { state, save, visitor } from "./store";
import api from "./fixtures/api.json";

const DEFAULT_SCRIPT = "book_a_visit";
/** The pause before each event, and before an agent's line (it reads as the agent thinking). */
const STEP_MS = 140;
const AGENT_MS = 650;

const recorded = import.meta.glob<CallEvent[]>("./fixtures/calls/*.json", { import: "default" });
const catalogRows = (api["/agent/catalog"] as { calls: CallRow[] }).calls;

/** The kept scripts, by name: the ones with a recording. */
export const SCRIPTS = catalogRows.map((r) => r.scenario).filter((s): s is string => !!s).sort();

/** A fixture call's events, or a call the visitor ran here. */
export async function eventsOf(id: string): Promise<CallEvent[] | null> {
  const mine = state.calls.find((c) => c.row.id === id);
  if (mine) return mine.events;
  const load = recorded[`./fixtures/calls/${id}.json`];
  return load ? load() : null;
}

// ---- the watch stream: every open watch socket hears every message

type Sink = (m: WatchMessage) => void;
const sinks = new Set<Sink>();
const live = new Map<string, LiveInfo>();

export function watchOpen(sink: Sink): () => void {
  sinks.add(sink);
  sink({ type: "hello", live: [...live.keys()].pop() ?? null, calls: [...live.values()] });
  return () => sinks.delete(sink);
}
const tell = (m: WatchMessage) => sinks.forEach((s) => s(m));
export const liveCount = () => live.size;

// ---- one scripted call

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Puts the script's next caller line in the console's input, ready to send. */
function offer(line: string | null): void {
  const input = document.getElementById("chat-input") as HTMLInputElement | null;
  if (!input) return;
  input.value = line ?? "";
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export class ScriptedCall {
  private readonly id: string;
  private events: CallEvent[] = [];
  private played: CallEvent[] = [];
  private at = 0; // the next event to play
  private busy: Promise<void> = Promise.resolve();
  private over = false;
  private readonly base: CallRow;

  constructor(
    query: URLSearchParams,
    private readonly close: () => void,
  ) {
    const asked = (query.get("label") ?? "").trim().replace(/\.txt$/, "");
    const script = SCRIPTS.includes(asked) ? asked : DEFAULT_SCRIPT;
    const base = catalogRows.find((r) => r.scenario === script) ?? catalogRows[0];
    this.base = base;
    this.id = `shell_${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`;
    const info: LiveInfo = {
      call: this.id,
      started: new Date().toISOString(),
      seat: "text",
      ehr: "local",
      by: visitor().name,
      label: asked || null,
      tag: query.get("tag"),
    };
    live.set(this.id, info);
    tell({ type: "started", call: this.id, info });
    this.busy = (async () => {
      this.events = (await eventsOf(base.id)) ?? [];
      await this.playTurn();
    })();
  }

  /** The visitor sent a line: play the script's next caller turn and the agent's answer. */
  say(): void {
    this.busy = this.busy.then(() => this.playTurn(true));
  }

  /** The visitor hung up: the call ends where it is, and is not kept. */
  hangUp(): void {
    if (this.over) return;
    this.over = true;
    this.finish(false);
  }

  /** Plays from the next event up to (not including) the next caller line, or to the end. With
   * `caller`, the caller line first. */
  private async playTurn(caller = false): Promise<void> {
    if (this.over) return;
    if (caller && this.events[this.at]?.kind === "caller") await this.emit(this.events[this.at++]);
    while (this.at < this.events.length && this.events[this.at].kind !== "caller") {
      if (this.over) return;
      await this.emit(this.events[this.at++]);
    }
    if (this.at >= this.events.length) {
      offer(null);
      this.over = true;
      this.finish(true);
      return;
    }
    offer(String(this.events[this.at].text ?? ""));
  }

  private async emit(e: CallEvent): Promise<void> {
    await sleep(e.kind === "agent" ? AGENT_MS : STEP_MS);
    const event: CallEvent = e.kind === "call_start" ? { ...e, call_id: this.id, started: new Date().toISOString() } : e;
    this.played.push(event);
    tell({ type: "event", call: this.id, event });
  }

  private finish(kept: boolean): void {
    live.delete(this.id);
    if (kept) {
      state.calls.push({
        row: { ...this.base, id: this.id, started: new Date().toISOString(), label: null, ratings: [], keep: false },
        events: this.played,
      });
      save();
    }
    tell({ type: "ended", call: this.id });
    this.close();
  }
}
