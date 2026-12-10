import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// Crews (a lead that splits the work between agents) and councils (agents that argue until they agree),
// run against stand-in agents: each model has a script of replies, so no real model is called.

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
process.env.KUVEND_HOME = tmp("kuvend-home-");
process.env.CODEX_HOME = tmp("kuvend-codex-");
const stage = tmp("kuvend-stage-");
const log = path.join(stage, "log.jsonl");
const fake = path.join(stage, "agent.mjs");
fs.writeFileSync(
  fake,
  `import fs from "node:fs"; import path from "node:path";
const [agent, ...args] = process.argv.slice(2);
const stage = ${JSON.stringify(stage)};
const at = args.findIndex((a) => a === "-m" || a === "--model");
const model = args[at + 1].replace(/[^\\w.-]/g, "_");
let input = ""; process.stdin.on("data", (d) => (input += d)); process.stdin.on("end", () => {
  const counter = path.join(stage, model + ".n");
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0;
  fs.writeFileSync(counter, String(n + 1));
  const reply = JSON.parse(fs.readFileSync(path.join(stage, model + ".json"), "utf8"))[n] ?? { fail: "no reply left for " + model };
  const start = Date.now();
  setTimeout(() => {
    for (const [f, body] of Object.entries(reply.write ?? {})) fs.writeFileSync(f, body);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ agent, model, args, input, start, end: Date.now(), cwd: process.cwd(), pwd: process.env.PWD }) + "\\n");
    const say = (o) => console.log(JSON.stringify(o));
    const text = typeof reply.text === "string" ? reply.text : "\`\`\`json\\n" + JSON.stringify(reply.text) + "\\n\`\`\`";
    if (agent === "claude") {
      say({ type: "system", subtype: "init", session_id: "c-" + model });
      if (!reply.fail) say({ type: "assistant", message: { content: [{ type: "text", text }] } });
      say({ type: "result", subtype: reply.fail ? "error" : "success", is_error: !!reply.fail, result: reply.fail, total_cost_usd: 0.5 });
    } else if (agent === "codex") {
      say({ type: "thread.started", thread_id: "x-" + model });
      if (reply.fail) say({ type: "turn.failed", error: { message: reply.fail } });
      else { say({ type: "item.completed", item: { type: "agent_message", text } }); say({ type: "turn.completed" }); }
    } else {
      if (reply.fail) say({ type: "error", error: { message: reply.fail } });
      else say({ type: "text", sessionID: "o-" + model, part: { text } });
    }
  }, reply.ms ?? 60);
});`,
);
process.env.KUVEND_FAKE_AGENT = fake;

const sessions = await import("./sessions.js");
const team = await import("./team.js");
const git = await import("./git.js");
const { createServer } = await import("./server.js");
const { accessToken, readSession } = await import("./store.js");

type Reply = { text?: unknown; write?: Record<string, string>; fail?: string; ms?: number };
const script = (s: Record<string, Reply[]>) => {
  for (const f of fs.readdirSync(stage)) if (/\.(n|json|jsonl)$/.test(f)) fs.rmSync(path.join(stage, f));
  for (const [model, replies] of Object.entries(s)) fs.writeFileSync(path.join(stage, `${model}.json`), JSON.stringify(replies));
};
const calls = () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { agent: string; model: string; args: string[]; input: string; start: number; end: number; cwd: string; pwd: string });
async function chat() {
  const dir = tmp("kuvend-proj-");
  fs.writeFileSync(path.join(dir, "app.js"), "v1\n");
  await git.init(dir);
  return { dir, s: await sessions.createSession({ project: dir, agent: "claude", mode: "edit" }) };
}
const finished = async (id: string) => {
  for (let i = 0; i < 400 && sessions.isRunning(id); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(!sessions.isRunning(id), "the turn ended");
  return readSession(id)!.turns.at(-1)!;
};
const CREW = [{ agent: "claude" as const, model: "lead" }, { agent: "codex" as const, model: "gpt", role: "coding" }, { agent: "opencode" as const, model: "deep", role: "tests" }];

test("a plan is read out of the lead's reply, and two tasks on the same file never run at once", () => {
  const plan = team.readPlan('Here you go.\n```json\n{"tasks":[{"id":"a","title":"Page","worker":1,"brief":"b","files":["src/Page.tsx"]},{"id":"b","title":"Style","worker":2,"brief":"b","files":["./src/page.tsx"]},{"id":"c","title":"Docs","worker":9,"brief":"b","after":["b","zzz","c"]}]}\n```', 2, 1);
  assert.deepEqual(plan!.map((t) => [t.title, t.seat, t.after]), [["Page", 1, []], ["Style", 2, ["1.1"]], ["Docs", 1, ["1.2"]]]);
  assert.equal(team.readPlan("I can't do that", 2, 1), null);
  assert.deepEqual(team.readPlan('{"tasks":[]}', 2, 1), []);
});

test("a crew: the lead splits the work, agents from other makers do it side by side, the lead checks it", async () => {
  const { dir, s } = await chat();
  script({
    lead: [
      { text: { tasks: [{ id: "page", title: "Build the page", worker: 1, brief: "make page.js", files: ["page.js"] }, { id: "test", title: "Write the test", worker: 2, brief: "make test.js", files: ["test.js"] }, { id: "docs", title: "Docs", worker: 2, brief: "make docs.md", files: ["docs.md"], after: ["page"] }] } },
      { text: { tasks: [{ id: "fix", title: "Fix the page", worker: 1, brief: "fix it", files: ["page.js"] }] } },
      { text: "All three parts fit together." },
    ],
    gpt: [{ text: "page built", write: { "page.js": "1" }, ms: 500 }, { text: "fixed", write: { "page.js": "2" } }],
    deep: [{ text: "test written", write: { "test.js": "1" }, ms: 500 }, { text: "documented", write: { "docs.md": "1" } }],
  });
  await team.startCrew(s.id, { prompt: "Build it", seats: CREW });
  const t = await finished(s.id);
  assert.equal(t.status, "done");
  assert.deepEqual(t.crew!.steps.map((x) => [x.title, x.seat, x.status]), [["Build the page", 1, "done"], ["Write the test", 2, "done"], ["Docs", 2, "done"], ["Fix the page", 1, "done"]]);
  assert.equal(t.crew!.steps[0].report, "page built");
  assert.equal(t.items.at(-1)!.kind === "text" && (t.items.at(-1) as { text: string }).text, "All three parts fit together.");
  assert.deepEqual(t.files!.map((f) => f.path).sort(), ["docs.md", "page.js", "test.js"]);

  const c = calls();
  const [page, tests, docs] = [c.find((x) => x.model === "gpt")!, c.filter((x) => x.model === "deep")[0], c.filter((x) => x.model === "deep")[1]];
  assert.deepEqual([page.agent, tests.agent], ["codex", "opencode"]);
  assert.ok(page.start < tests.end && tests.start < page.end, "independent tasks overlap in time");
  assert.ok(docs.start >= page.end, "a task waits for the one it needs");
  assert.match(docs.input, /page built/, "and is told what that one did");
  assert.match(c.filter((x) => x.model === "lead")[1].input, /test written/, "the lead reads every report");

  await sessions.undo(s.id, t.id);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /page|test|docs/.test(f)), [], "one undo takes back the whole crew's work");
});

test("a chat opened while its turn is running shows the turn as it stands now, under its own title", async () => {
  const { s } = await chat();
  script({ gpt: [say("SQLite")], deep: [say("SQLite", 0.8)], chair: [ruling(95, false, [5, 5]), { text: { decision: "SQLite", why: "w", next: [], dissent: [], confidence: 0.9 } }] });
  const stale: string[] = [];
  const off = sessions.subscribe(s.id, (m) => {
    const msg = m as { type: string; turn: { id: string }; ended?: boolean };
    if (msg.type !== "turn" || msg.ended) return;
    const opened = readSession(s.id)!;
    sessions.settle(opened);
    if (opened.title !== "Which database should the booking page of the restaurant…") stale.push(`title: ${opened.title}`);
    if (JSON.stringify(opened.turns.at(-1)) !== JSON.stringify(msg.turn)) stale.push("turn");
  });
  await team.startCouncil(s.id, { prompt: "Which database should the booking page of the restaurant use?", seats: COUNCIL, rounds: 1 });
  await finished(s.id);
  off();
  assert.deepEqual(stale, []);
});

test("when an agent fails, what depends on it is skipped and the lead can hand the work to someone else", async () => {
  const { s } = await chat();
  script({
    lead: [
      { text: { tasks: [{ id: "a", title: "A", worker: 1, brief: "a" }, { id: "b", title: "B", worker: 2, brief: "b", after: ["a"] }] } },
      { text: { tasks: [{ id: "a2", title: "A again", worker: 2, brief: "a" }] } },
      { text: "Done after a swap." },
    ],
    gpt: [{ fail: "usage limit reached" }],
    deep: [{ text: "did A" }],
  });
  await team.startCrew(s.id, { prompt: "x", seats: CREW });
  const t = await finished(s.id);
  assert.equal(t.status, "done");
  assert.deepEqual(t.crew!.steps.map((x) => x.status), ["failed", "skipped", "done"]);
  assert.match(calls().filter((x) => x.model === "lead")[1].input, /usage limit/);
});

test("stop ends every agent of the crew", async () => {
  const { s } = await chat();
  script({ lead: [{ text: { tasks: [{ id: "a", title: "A", worker: 1, brief: "a" }, { id: "b", title: "B", worker: 2, brief: "b" }] } }], gpt: [{ text: "late", ms: 60_000 }], deep: [{ text: "late", ms: 60_000 }] });
  await team.startCrew(s.id, { prompt: "x", seats: CREW });
  for (let i = 0; i < 200 && !fs.existsSync(path.join(stage, "deep.n")); i++) await new Promise((r) => setTimeout(r, 25));
  sessions.stop(s.id);
  const t = await finished(s.id);
  assert.equal(t.status, "stopped");
  assert.ok(t.crew!.steps.every((x) => x.status !== "running" && x.status !== "waiting"));
});

const say = (position: string, confidence = 0.7) => ({ text: { position, confidence, challenges: [{ seat: "B", claim: "c", why: "w" }] } });
const ruling = (agreement: number, blocking: boolean, stances: number[]) => ({ text: { agreement, poles: ["SQLite", "Postgres"], stances, open: blocking ? [{ topic: "scale", blocking }] : [] } });
const COUNCIL = [{ agent: "claude" as const, model: "chair" }, { agent: "codex" as const, model: "gpt" }, { agent: "opencode" as const, model: "deep" }];

test("a council argues until it agrees, then the chair writes the decision", async () => {
  const { s } = await chat();
  script({
    gpt: [say("SQLite"), say("SQLite, with a way out")],
    deep: [{ ...say("Postgres"), write: { "app.js": "someone else's work\n" } }, say("SQLite, with a way out", 0.8)],
    chair: [ruling(20, true, [5, 95]), ruling(92, false, [20, 25]), { text: { decision: "Use SQLite", why: "one user", next: ["add the file"], dissent: ["revisit at 1000 users"], confidence: 0.9 } }],
  });
  await team.startCouncil(s.id, { prompt: "Which database?", seats: COUNCIL, rounds: 5 });
  const t = await finished(s.id);
  assert.equal(t.status, "done");
  const room = t.room!;
  assert.equal(room.rounds.length, 2, "it stops as soon as they agree");
  assert.deepEqual(room.rounds.map((r) => r.ruling!.agreement), [20, 92]);
  assert.deepEqual(room.rounds[1].ruling!.stances, [20, 25]);
  assert.equal(room.rounds[0].answers[1].position, "Postgres");
  assert.deepEqual([room.verdict!.agreed, room.verdict!.decision], [true, "Use SQLite"]);
  // Whatever changed in the folder meanwhile was another chat's work, so it isn't this turn's to show or undo.
  assert.deepEqual([t.before, t.files ?? []], [undefined, []]);

  const c = calls();
  const [first, second] = c.filter((x) => x.model === "gpt");
  assert.doesNotMatch(first.input, /Postgres/, "the first answers are independent");
  assert.match(second.input, /Postgres/, "then each reads the others");
  // OpenCode works in $PWD, so one left over from the shell that started Kuvend would send it to another folder.
  for (const x of c) assert.equal(fs.realpathSync(x.pwd), fs.realpathSync(x.cwd), x.agent);
  assert.ok(first.args.includes("read-only"), "a council changes nothing");
  assert.doesNotMatch(c.find((x) => x.model === "chair")!.input, /codex|opencode/i, "the chair doesn't know who said what");

  // The chat carries on knowing what was decided.
  assert.match(sessions.catchUp(readSession(s.id)!, "claude")!, /Use SQLite/);
});

test("a council that can't agree says so, and one missing voice doesn't end it", async () => {
  const { s } = await chat();
  script({
    gpt: [say("SQLite"), say("SQLite")],
    deep: [say("Postgres"), { fail: "rate limit" }],
    free: [say("Postgres"), say("Postgres")],
    chair: [ruling(10, true, [0, 100, 90]), ruling(30, true, [0, 90, 90]), { text: { decision: "Postgres, narrowly", why: "w", next: [], dissent: ["SQLite is simpler"], confidence: 0.5 } }],
  });
  await team.startCouncil(s.id, { prompt: "Which?", seats: [...COUNCIL, { agent: "opencode", model: "free" }], rounds: 2 });
  const t = await finished(s.id);
  assert.equal(t.status, "done");
  assert.equal(t.room!.verdict!.agreed, false);
  assert.equal(t.room!.rounds[1].answers[1].status, "failed");
  assert.equal(t.room!.rounds.length, 2);
});

test("the send route starts a crew or a council, and refuses a team that can't work", async () => {
  const { s } = await chat();
  script({ lead: [{ text: { tasks: [] } }, { text: "Nothing to split." }], gpt: [], deep: [] });
  const server = createServer(0);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  server.close();
  const app = createServer(port);
  await new Promise<void>((r) => app.listen(port, "127.0.0.1", r));
  const post = (body: unknown) =>
    new Promise<{ status: number; data: any }>((resolve) => {
      const req = http.request({ host: "127.0.0.1", port, path: `/api/sessions/${s.id}/send`, method: "POST", headers: { "x-kuvend-token": accessToken(), "Content-Type": "application/json" } }, (res) => {
        let d = "";
        res.on("data", (x) => (d += x));
        res.on("end", () => resolve({ status: res.statusCode!, data: JSON.parse(d) }));
      });
      req.end(JSON.stringify(body));
    });
  try {
    assert.equal((await post({ prompt: "x", team: { kind: "crew", seats: CREW.slice(0, 1) } })).status, 400, "a lead alone isn't a crew");
    assert.equal((await post({ prompt: "x", team: { kind: "council", seats: COUNCIL.slice(0, 2) } })).status, 400, "nobody to argue with");
    assert.equal((await post({ prompt: "x", team: { kind: "crew", seats: [{ agent: "claude" }, { agent: "nobody" }] } })).status, 400);
    assert.equal((await post({ prompt: "x", team: { kind: "crew", seats: [{ agent: "claude", model: "--evil" }, CREW[1]] } })).status, 400);
    const ok = await post({ prompt: "x", team: { kind: "crew", seats: CREW } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.kind, "crew");
    assert.equal((await finished(s.id)).status, "done");
  } finally {
    app.close();
  }
});
