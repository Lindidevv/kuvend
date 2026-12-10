import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Everything Kuvend keeps lives in ~/.kuvend (KUVEND_HOME in tests): sessions, recent projects, the
// access token and the safe copies (git worktrees). Your project folders only ever get what the
// agents write, plus Kuvend's checkpoint refs under refs/kuvend/ in their git.

export const home = () => process.env.KUVEND_HOME ?? path.join(os.homedir(), ".kuvend");
const sessionsDir = () => path.join(home(), "sessions");

export type AgentId = "claude" | "codex" | "opencode";
export const AGENTS: AgentId[] = ["claude", "codex", "opencode"];
export const AGENT_NAME: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode" };
export type Mode = "plan" | "edit" | "full";

// How full the agent's context is after a turn, and its prompt cache. Numbers are the CLI's own; null = it
// didn't say (never guessed). `context` is the last model call's prompt size; `ttlSec` how long the cache
// it just wrote stays warm.
export type Usage = { context: number | null; window: number | null; cacheRead: number; cacheWrite: number; fresh: number; output: number; ttlSec: number | null };

export type Item =
  | { kind: "text"; text: string }
  | { kind: "tool"; id: string; name: string; detail: string; ok?: boolean; output?: string }
  | { kind: "error"; text: string }
  | { kind: "denied"; tools: { name: string; detail: string; allow: string }[] };

export type FileChange = { path: string; status: string; added: number; removed: number };

export type Turn = {
  id: string;
  kind: "chat" | "review" | "crew" | "council";
  agent: AgentId;
  mode: Mode;
  prompt: string;
  status: "running" | "done" | "failed" | "stopped";
  startedAt: string;
  endedAt?: string;
  before?: string; // checkpoint commit before the turn
  after?: string; // and after it
  undone?: { at: string; redo: string }; // the turn was undone; `redo` is the state it was undone from
  items: Item[];
  files?: FileChange[];
  costUsd?: number;
  usage?: Usage;
  council?: Council; // the take was put before an Agentic OS Roast room
  crew?: Crew;
  room?: Room;
};

// One place at the table: a CLI, the model it runs, and what it's there for. In a team the first seat leads
// (a crew's lead, a council's chair) and the rest do the work or the arguing.
export type Seat = { agent: AgentId; model?: string; role?: string };
export type TeamKind = "crew" | "council";

// A crew: the lead splits the request into steps, the others do them side by side, the lead checks the lot.
export type CrewStep = {
  id: string;
  title: string;
  seat: number; // index into seats
  brief: string;
  after: string[]; // steps that must finish first
  files: string[]; // what it plans to touch
  status: "waiting" | "running" | "done" | "failed" | "skipped";
  startedAt?: string;
  endedAt?: string;
  items: Item[];
  report?: string;
  error?: string;
};
export type Crew = { seats: Seat[]; phase: "planning" | "working" | "checking" | "done"; steps: CrewStep[]; at?: number }; // at: how many of the turn's items came before the first plan

// A council: the seats argue in rounds until the chair finds they agree, then the chair writes the decision.
export type Voice = { status: "running" | "done" | "failed"; position?: string; confidence?: number | null; text?: string; changed?: boolean; challenges?: { seat: number; claim: string; why: string }[]; error?: string; startedAt: string; endedAt?: string };
export type Ruling = { agreement: number; poles: [string, string]; stances: number[]; open: { topic: string; blocking: boolean }[]; note?: string };
export type Round = { answers: Voice[]; ruling?: Ruling }; // answers[i] and stances[i] belong to seats[i + 1]
export type Verdict = { agreed: boolean; decision: string; why: string; next: string[]; dissent: string[]; confidence: number | null };
export type Room = { seats: Seat[]; maxRounds: number; phase: "debating" | "judging" | "verdict" | "done"; rounds: Round[]; verdict?: Verdict };

export type Council = {
  roomId: string;
  url: string; // the room on the dashboard
  status: string; // queued, debating, judging, done, cancelled, refused, failed
  rounds: number;
  agreement: number | null;
  verdict?: { outcome: string; decision: string | null; recommendation: string; next_step: string; actions: string[]; dissent: string[]; confidence: number | null; judge: string } | null;
  error?: string;
  askedAt: string;
};

export type Session = {
  id: string;
  title: string;
  project: string; // the folder the user picked
  cwd: string; // where the agents work: the project, or its safe copy
  branch?: string; // the safe copy's branch
  agent: AgentId;
  mode: Mode;
  model?: string;
  agentSessions: Partial<Record<AgentId, string>>; // each CLI's own conversation id, for resuming
  turns: Turn[];
  createdAt: string;
  updatedAt: string;
  origin?: { agent: AgentId; id: string; imported: number }; // a terminal chat this session continues; its first `imported` turns came from there
  handoff?: { from: string; at: string; project: string }; // handed over from another computer's Kuvend
  sentTo?: { peer: string; name: string; remoteId: string; url: string; at: string }; // handed over to another computer: continue it there
  brief?: string; // the conversation so far in plain text, for an agent that can't resume the original chat
  mirrorOf?: { name: string; at: string; takenAt?: string }; // a copy kept for another computer (your laptop); taken over when it's off
};

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
const ID_RE = /^s[a-z0-9]{8,24}$/;

function writeAtomic(file: string, data: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function readSession(id: string): Session | null {
  if (!ID_RE.test(id)) return null;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(sessionsDir(), `${id}.json`), "utf8")) as Session;
    // Older files may miss fields: default them instead of trusting the shape.
    return { ...s, turns: Array.isArray(s?.turns) ? s.turns : [], agentSessions: s?.agentSessions ?? {}, mode: s?.mode ?? "edit" };
  } catch {
    return null;
  }
}

export function saveSession(s: Session) {
  s.updatedAt = new Date().toISOString();
  writeAtomic(path.join(sessionsDir(), `${s.id}.json`), JSON.stringify(s));
}

export function listSessions(): Session[] {
  let files: string[] = [];
  try {
    files = fs.readdirSync(sessionsDir()).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return files
    .map((f) => readSession(f.slice(0, -5)))
    .filter((s): s is Session => !!s)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteSession(id: string) {
  if (ID_RE.test(id)) fs.rmSync(path.join(sessionsDir(), `${id}.json`), { force: true });
}

// Settings that apply to every session: which model each agent uses (blank = the CLI's own default).
export type Settings = { models: Partial<Record<AgentId, string>>; council?: { url: string; code: string } };
const settingsFile = () => path.join(home(), "settings.json");
// Never starts with a dash, so a model name can't pass for a command-line flag.
export const MODEL_RE = /^\w[\w.:/~[\]-]{0,99}$/;
export function readSettings(): Settings {
  try {
    const v = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    const models = Object.fromEntries(Object.entries(v?.models ?? {}).filter(([k, m]) => AGENTS.includes(k as AgentId) && typeof m === "string" && MODEL_RE.test(m)));
    const c = v?.council;
    const council = c && typeof c.url === "string" && typeof c.code === "string" ? { url: c.url, code: c.code } : undefined;
    return { models, council };
  } catch {
    return { models: {} };
  }
}
export function saveSettings(patch: Partial<Settings>) {
  const current = readSettings();
  // Models merge per agent; an empty value clears that agent's choice back to the CLI default.
  const models = Object.fromEntries(Object.entries({ ...current.models, ...patch.models }).filter(([, m]) => typeof m === "string" && MODEL_RE.test(m)));
  const next: Settings = { ...current, ...patch, models };
  writeAtomic(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

// Recent project folders, newest first.
const projectsFile = () => path.join(home(), "projects.json");
export function recentProjects(): string[] {
  try {
    const v = JSON.parse(fs.readFileSync(projectsFile(), "utf8"));
    return Array.isArray(v) ? v.filter((p) => typeof p === "string" && fs.existsSync(p)) : [];
  } catch {
    return [];
  }
}
export function rememberProject(dir: string) {
  writeAtomic(projectsFile(), JSON.stringify([dir, ...recentProjects().filter((p) => p !== dir)].slice(0, 20)));
}

// Other computers running Kuvend that this one can hand sessions to (a server that stays on).
// role "server": a machine this one copies its chats to. role "laptop": the machine that copies to this one
// (a server reaches its laptop through it, to show the laptop's live chats in one app).
export type Peer = { id: string; name: string; url: string; token: string; addedAt: string; role?: "server" | "laptop"; linked?: boolean | string }; // linked: the address this laptop gave the server
const peersFile = () => path.join(home(), "peers.json");
export function readPeers(): Peer[] {
  try {
    const v = JSON.parse(fs.readFileSync(peersFile(), "utf8"));
    return Array.isArray(v) ? v.filter((p) => typeof p?.id === "string" && typeof p?.url === "string" && /^[a-f0-9]{48}$/.test(p?.token ?? "")) : [];
  } catch {
    return [];
  }
}
export function writePeers(list: Peer[]) {
  writeAtomic(peersFile(), JSON.stringify(list, null, 2));
}

// Where the running server listens, so `kuvend handoff` in a terminal can reach it.
export function writeRunning(port: number) {
  writeAtomic(path.join(home(), "running.json"), JSON.stringify({ port, pid: process.pid }));
}
export function readRunning(): { port: number; pid: number } | null {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(home(), "running.json"), "utf8"));
    return typeof v?.port === "number" ? v : null;
  } catch {
    return null;
  }
}

// One random token per install: the browser tab must present it on every request, so no other site or
// program on this machine can drive your agents through Kuvend's port.
export function accessToken(): string {
  const file = path.join(home(), "token");
  try {
    const t = fs.readFileSync(file, "utf8").trim();
    if (/^[a-f0-9]{48}$/.test(t)) return t;
  } catch {
    /* first run */
  }
  const t = crypto.randomBytes(24).toString("hex");
  writeAtomic(file, t);
  return t;
}
