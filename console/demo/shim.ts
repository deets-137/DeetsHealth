// The shell's shim (docs/ops/PUBLIC-DEMO.md §11), loaded before the console's main.ts by
// vite.demo.config.ts. Every request the console makes goes through `at()` and `socketAt()`
// (console/src/agent/api.ts), so wrapping fetch, WebSocket and EventSource for paths under the
// page's base + "agent/" serves the whole console with no change in console/src. Every other
// address goes to the browser as it is.
import { ScriptedCall, SCRIPTS, watchOpen } from "./call";
import { answer } from "./handlers";

const AGENT = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/agent/`;
/** The route of an address under the page's own base + "agent/", or null for any other. By
 * host, not origin: `socketAt()` names the page's host with ws: or wss:. */
const agentPath = (url: string | URL): string | null => {
  const u = new URL(String(url), location.href);
  return u.host === location.host && u.pathname.startsWith(AGENT) ? u.pathname.slice(AGENT.length - "/agent/".length) : null;
};

// ---- fetch

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  const path = agentPath(url);
  if (path === null) return realFetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  let body: unknown = null;
  if (typeof init?.body === "string") {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = null;
    }
  }
  const reply = await answer({ method, path, query: new URL(url, location.href).searchParams, body });
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
};

// ---- WebSocket: the watch stream and the text seat

const RealSocket = window.WebSocket;

class ShellSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = 0;
  binaryType: BinaryType = "blob";
  readonly bufferedAmount = 0;
  readonly extensions = "";
  readonly protocol = "";
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private stop: (() => void) | undefined;
  private call: ScriptedCall | undefined;

  constructor(
    readonly url: string,
    path: string,
  ) {
    super();
    setTimeout(() => this.open(path, new URL(url).searchParams), 0);
  }

  private fire(e: Event): void {
    this.dispatchEvent(e);
    const handler = (this as unknown as Record<string, ((e: Event) => void) | null>)[`on${e.type}`];
    handler?.call(this, e);
  }

  private deliver(data: unknown): void {
    if (this.readyState === this.OPEN) this.fire(new MessageEvent("message", { data: JSON.stringify(data) }));
  }

  private open(path: string, query: URLSearchParams): void {
    if (path === "/agent/call" && query.get("ehr") === "epic") return this.shut(4003, "Epic is not in the web demo");
    this.readyState = this.OPEN;
    this.fire(new Event("open"));
    if (path === "/agent/watch") this.stop = watchOpen((m) => this.deliver(m));
    else if (path === "/agent/call") this.call = new ScriptedCall(query, () => this.shut(1000, ""));
    else this.shut(4004, "not in the web demo");
  }

  send(data: string): void {
    if (this.readyState !== this.OPEN || !this.call) return;
    let m: { type?: string; id?: string } | null = null;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m?.type === "client-ready") this.deliver({ label: "rtvi-ai", type: "bot-ready", id: m.id, data: { version: "2.3.0" } });
    else if (m?.type === "send-text") this.call.say();
  }

  close(code = 1000, reason = ""): void {
    this.call?.hangUp();
    this.shut(code, reason);
  }

  private shut(code: number, reason: string): void {
    if (this.readyState === this.CLOSED) return;
    this.stop?.();
    this.readyState = this.CLOSED;
    this.fire(new CloseEvent("close", { code, reason, wasClean: code === 1000 }));
  }
}

window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
  const path = agentPath(url);
  return path === null ? new RealSocket(url, protocols) : (new ShellSocket(String(url), path) as unknown as WebSocket);
} as unknown as typeof WebSocket;
Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

// ---- EventSource: the tunnel demo's live reload (reload.ts) hears nothing here

const RealSource = window.EventSource;
window.EventSource = function (url: string | URL, init?: EventSourceInit) {
  if (agentPath(url) === null) return new RealSource(url, init);
  const quiet = new EventTarget() as EventSource;
  return Object.assign(quiet, { url: String(url), readyState: 1, withCredentials: false, close() {}, onopen: null, onmessage: null, onerror: null });
} as unknown as typeof EventSource;

// ---- the label box beside Start offers the kept scripts (call.ts)

function offerScripts(): boolean {
  const box = document.getElementById("call-label") as HTMLInputElement | null;
  if (!box) return false;
  if (box.getAttribute("list") === "shell-scripts") return true;
  const list = document.createElement("datalist");
  list.id = "shell-scripts";
  for (const s of SCRIPTS) list.append(new Option(s, s));
  document.body.append(list);
  box.setAttribute("list", "shell-scripts");
  return true;
}
new MutationObserver(() => offerScripts()).observe(document.documentElement, { childList: true, subtree: true });
