import { ArrowUp, Check, ChevronDown, Copy, FolderOpen, GitBranch, LoaderCircle, Lock, Search, Settings2, ShieldCheck, SquareTerminal } from "lucide-react";
import { siGithub } from "simple-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, AGENT_NAME, AGENT_SHORT, api, onPhone, type AgentId, type AppState, type Chat, type Mode, type Project, type Repo, type Session } from "./api";
import { LedgerButton, openChat, useChats, type Sheet as SheetName } from "./Sidebar";
import { greetingAt, type Greeting as Hour } from "./clock";
import { GithubSignIn } from "./GithubSignIn";
import { ModelMenu, useModels } from "./ModelMenu";
import { scene } from "./scene";
import { Rounds, TeamBar, useTeam, WhoSwitch } from "./TeamBar";
import { useSlash } from "./SlashMenu";
import { ago, Button, CAP, cx, Led, ModeSwitch, Sheet, shortPath } from "./ui";
import { AgentLogo, ChatTile } from "./marks";

const INSTALL: Record<AgentId, { cmd: string; login: string }> = {
  claude: { cmd: "npm install -g @anthropic-ai/claude-code", login: "claude" },
  codex: { cmd: "npm install -g @openai/codex", login: "codex login" },
  opencode: { cmd: "npm install -g @opencode/cli", login: "opencode auth login" },
};
// On a server that stays on, Claude Code wants a long-lived token (a normal sign-in ends after a few weeks).
const SIGN_IN: Record<AgentId, string> = { claude: "claude setup-token", codex: "codex login --device-auth", opencode: "opencode auth login" };

export function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      className="group flex w-full items-center justify-between gap-2 rounded-[10px] bg-black/25 px-3 py-2 text-left font-mono text-[12.5px] text-silk-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] hover:text-silk"
    >
      <span className="truncate">{text}</span>
      {done ? <Check className="h-3.5 w-3.5 shrink-0 text-go" aria-label="Copied" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-silk-3 group-hover:text-silk" aria-label="Copy" />}
    </button>
  );
}

const GREETING: Record<Hour, string> = { morning: "Good morning.", afternoon: "Good afternoon.", evening: "Good evening.", night: "The lanterns are lit." };
const HOURS: { label: string; v: number | "live" }[] = [{ label: "Auto", v: "live" }, { label: "Morning", v: 0 }, { label: "Afternoon", v: 1 }, { label: "Evening", v: 2 }, { label: "Night", v: 3 }];

// The painting follows the real day by itself; this holds it at another hour for a while (on wide screens,
// where it is seen).
function HourDial() {
  const [now, setNow] = useState(scene.get());
  useEffect(() => scene.subscribe(setNow), []);
  return (
    <div role="radiogroup" aria-label="Time of day" className="fixed top-4 right-5 z-10 hidden items-center gap-0.5 rounded-full border border-white/10 bg-black/30 p-1 backdrop-blur-md lg:flex">
      {HOURS.map((h) => {
        const on = h.v === "live" ? now.live : !now.live && Math.round(now.hour) === h.v;
        return (
          <button key={h.label} type="button" role="radio" aria-checked={on} onClick={() => scene.setHour(h.v)} className={cx("min-h-7 rounded-full px-2.5 font-mono text-[10.5px] tracking-[0.14em] uppercase transition-colors", on ? "bg-white/[0.14] text-silk" : "text-silk-3 hover:text-silk")}>
            {h.label}
          </button>
        );
      })}
    </div>
  );
}

// The greeting writes itself in, word by word, and again whenever the hour changes.
function Greeting() {
  const [tod, setTod] = useState(() => greetingAt());
  useEffect(() => {
    const t = setInterval(() => setTod(greetingAt()), 60_000);
    return () => clearInterval(t);
  }, []);
  return (
    <p key={tod} className="text-[14px] text-dawn/90">
      {GREETING[tod].split(" ").map((w, i) => (
        <span key={i} className="ink-word" style={{ animationDelay: `${i * 70}ms` }}>
          {w}{" "}
        </span>
      ))}
    </p>
  );
}
const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

// Which project the next chat works in: recent ones, the folder picker (on the computer), or a path.
function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={cx("h-3.5 w-3.5 shrink-0", className)}>
      <path d={siGithub.path} />
    </svg>
  );
}

// Your GitHub repos: the ones you own, collaborate on or reach through an org, newest push first. Picking
// one opens a clone this computer already has, or clones it once.
function RepoList({ onOpen, busy, machine }: { onOpen: (slug: string) => void; busy: string; machine?: string }) {
  const [list, setList] = useState<{ signedIn: boolean; why?: string; repos: Repo[] } | null>(null);
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState("");
  const load = () =>
    void api<{ signedIn: boolean; why?: string; repos: Repo[] }>("/api/github/repos")
      .then((r) => setList({ signedIn: r?.signedIn === true, why: r?.why, repos: Array.isArray(r?.repos) ? r.repos : [] }))
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  useEffect(load, []);
  const needle = q.trim().toLowerCase();
  const shown = (list?.repos ?? []).filter((r) => !needle || r.slug.toLowerCase().includes(needle) || r.description.toLowerCase().includes(needle)).slice(0, 60);
  const typedSlug = (() => {
    const m = q.trim().replace(/\.git$/i, "").replace(/\/+$/, "").match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)$/i);
    return m && !shown.some((r) => r.slug.toLowerCase() === m[1].toLowerCase()) ? m[1] : null;
  })();
  return (
    <div>
      <form
        className="flex items-center gap-2 rounded-[12px] bg-black/25 px-2.5 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] focus-within:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]"
        onSubmit={(e) => {
          e.preventDefault();
          const pick = typedSlug ?? (shown.length === 1 ? shown[0].slug : null);
          if (pick) onOpen(pick);
        }}
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-silk-3" aria-hidden />
        <label htmlFor="repo-q" className="sr-only">
          Find a repo, or paste owner/name
        </label>
        <input id="repo-q" autoFocus={!onPhone} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a repo, or paste owner/name" className="min-h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-silk-3" />
      </form>
      <ul className="mt-1.5 max-h-[min(300px,45dvh)] overflow-y-auto">
        {typedSlug && (
          <li>
            <RepoRow repo={{ slug: typedSlug, description: "Open this repo", private: false, fork: false, archived: false, language: null, pushedAt: "", local: null }} busy={busy} onOpen={onOpen} />
          </li>
        )}
        {!list && !failed && (
          <li className="flex items-center gap-2 px-3 py-3 text-[13px] text-silk-3">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Asking GitHub…
          </li>
        )}
        {shown.map((r) => (
          <li key={r.slug}>
            <RepoRow repo={r} busy={busy} onOpen={onOpen} />
          </li>
        ))}
        {list?.signedIn && shown.length === 0 && !typedSlug && <li className="px-3 py-3 text-[13px] text-silk-3">No repo matches "{q.trim()}".</li>}
      </ul>
      {list && !list.signedIn && list.why !== "missing" && <GithubSignIn machine={machine} onDone={load} />}
      {(failed || list?.why === "missing") && <p className="px-2.5 pt-2 pb-1 text-[12.5px] leading-relaxed text-silk-3">{failed || "Install the GitHub CLI on this computer to see your repos here. You can still paste a public repo above."}</p>}
    </div>
  );
}

function RepoRow({ repo: r, busy, onOpen }: { repo: Repo; busy: string; onOpen: (slug: string) => void }) {
  const [owner, name] = r.slug.split("/");
  const working = busy === r.slug;
  return (
    <button type="button" disabled={!!busy} onClick={() => onOpen(r.slug)} className="flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-60">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-white/[0.06] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">{working ? <LoaderCircle className="h-4 w-4 animate-spin text-silk-2" /> : <GithubMark className="h-4 w-4 text-silk" />}</span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 text-[14px]">
          <span className="truncate">{name}</span>
          {r.private && <Lock className="h-3 w-3 shrink-0 text-silk-3" aria-label="Private" />}
        </span>
        <span className="block truncate text-[11.5px] text-silk-3">{working ? (r.local ? "Opening…" : "Cloning, this can take a minute…") : [owner, r.language, r.local ? "on this computer" : null, r.pushedAt ? ago(r.pushedAt) : null].filter(Boolean).join(" · ")}</span>
      </span>
    </button>
  );
}

function ProjectPicker({ projects, value, onPick, onError, machine }: { machine?: string; projects: Project[]; value: Project | null; onPick: (p: Project) => void; onError: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"folders" | "github">("folders");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && !busy && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && setOpen(false);
    addEventListener("mousedown", off);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("mousedown", off);
      removeEventListener("keydown", esc);
    };
  }, [open, busy]);
  async function run(key: string, fn: () => Promise<Project | null>) {
    setBusy(key);
    onError("");
    try {
      const p = await fn();
      if (p) {
        onPick(p);
        setOpen(false);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  }
  const openRepo = (slug: string) => void run(slug, async () => (await api<{ project: Project | null }>("/api/github/open", { body: { repo: slug } })).project);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-9 max-w-[220px] items-center gap-2 rounded-full bg-white/[0.06] px-3.5 text-[13px] text-silk shadow-[inset_0_0_0_1px_rgb(255_255_255/0.09)] transition-colors hover:bg-white/[0.1]">
        {value?.github ? <GithubMark className="text-silk" /> : <FolderOpen className="h-3.5 w-3.5 shrink-0 text-silk-2" aria-hidden />}
        <span className="truncate">{value ? value.name : "Choose a project"}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-silk-3" aria-hidden />
      </button>
      {open && (
        <div role="dialog" aria-label="Choose a project" className="glass take-in absolute top-[calc(100%+10px)] left-0 z-30 w-[min(380px,86vw)] origin-top-left rounded-[18px] bg-[rgb(12_14_20/0.82)] p-2 max-sm:fixed max-sm:inset-x-3 max-sm:top-[max(0.75rem,env(safe-area-inset-top))] max-sm:bottom-auto max-sm:w-auto max-sm:origin-top">
          <div role="tablist" aria-label="Where the project is" className="mb-1.5 grid grid-cols-2 gap-1 rounded-[12px] bg-black/25 p-[3px]">
            {(["folders", "github"] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("flex min-h-8 items-center justify-center gap-1.5 rounded-[10px] text-[12.5px] font-medium transition-colors", tab === t ? "bg-white/[0.12] text-silk" : "text-silk-3 hover:text-silk")}>
                {t === "github" ? <GithubMark /> : <FolderOpen className="h-3.5 w-3.5" aria-hidden />}
                {t === "github" ? "GitHub" : "Folders"}
              </button>
            ))}
          </div>
          {tab === "github" ? (
            <RepoList onOpen={openRepo} busy={busy} machine={machine} />
          ) : (
            <>
              {!onPhone && (
                <button type="button" disabled={!!busy} onClick={() => void run("pick", async () => (await api<{ project: Project | null }>("/api/pick-folder", { body: {} })).project)} className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-[14px] hover:bg-white/[0.07]">
                  {busy === "pick" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4 text-silk-2" />} Choose a folder…
                </button>
              )}
              {projects.length > 0 && <p className="silk px-3 pt-2 pb-1">Recent</p>}
              <ul className="max-h-[240px] overflow-y-auto">
                {projects.map((p) => (
                  <li key={p.path}>
                    <button type="button" onClick={() => (onPick(p), setOpen(false))} className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left hover:bg-white/[0.07]">
                      {p.github ? <GithubMark className="text-silk-2" /> : <FolderOpen className="h-3.5 w-3.5 shrink-0 text-silk-3" aria-hidden />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px]">{p.name}</span>
                        <span className="block truncate font-mono text-[11.5px] text-silk-3">{p.github ?? shortPath(p.path)}</span>
                      </span>
                      {value?.path === p.path && <Check className="h-4 w-4 text-dawn" aria-hidden />}
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className="mt-1 flex gap-1.5 border-t border-rule p-1.5 pt-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed.trim()) void run("path", () => api<Project>("/api/project/inspect", { body: { path: typed.trim() } }));
                }}
              >
                <label htmlFor="path" className="sr-only">
                  Folder path
                </label>
                <input id="path" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="or paste a folder path" className="min-h-9 min-w-0 flex-1 rounded-[10px] bg-black/25 px-2.5 font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-silk-3 focus:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]" />
                <Button size="sm" type="submit" disabled={!typed.trim() || !!busy}>
                  Open
                </Button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type Recent = { key: string; title: string; where: string; seed: string; dir?: string; at: string; agent: AgentId; tag: string | null; running: boolean; open: () => Promise<string> };

// A chat on the home screen: its project's constellation, lit by its agent's lantern from the corner.
function Letter({ recent: r, feature, onClick }: { recent: Recent; feature: boolean; onClick: (title: HTMLElement) => void }) {
  const title = useRef<HTMLSpanElement>(null);
  return (
    <button type="button" onClick={() => title.current && onClick(title.current)} className={cx("letter group flex h-full w-full items-start text-left", feature ? "gap-4 rounded-[24px] p-5 sm:items-center sm:gap-6 sm:p-6" : "gap-3.5 rounded-[20px] p-4", r.running && "is-working")} style={{ "--c": CAP[r.agent] } as React.CSSProperties}>
      <ChatTile title={r.title} seed={r.seed} dir={r.dir} color={CAP[r.agent]} mark={feature ? 34 : 24} sigil={feature ? 76 : 50} className={cx("letter-sigil", feature ? "h-16 w-16 rounded-[18px] sm:h-24 sm:w-24 [&_.sigil]:max-sm:h-[54px] [&_.sigil]:max-sm:w-[54px]" : "h-14 w-14 rounded-[16px]")} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 self-stretch">
        <span className="flex min-w-0 items-center gap-2 font-mono text-[10.5px] tracking-[0.12em] text-silk-3 uppercase">
          <span className="truncate">{r.where}</span>
          {r.tag && (
            <span className="flex shrink-0 items-center gap-1">
              <span aria-hidden>·</span>
              {r.tag === "terminal" && <SquareTerminal className="h-3 w-3" aria-hidden />}
              {r.tag}
            </span>
          )}
          <span className="ml-auto shrink-0">{ago(r.at).replace(" ago", "")}</span>
        </span>
        <span ref={title} data-vt-title className={cx("display line-clamp-2 leading-[1.08] text-silk/90 transition-colors group-hover:text-silk", feature ? "text-[clamp(26px,3.4vw,34px)]" : "text-[21px]")}>
          {r.title}
        </span>
        <span className="mt-auto flex items-center gap-2 pt-1 text-[12px] text-silk-3">
          <AgentLogo agent={r.agent} className="h-3.5 w-3.5 text-silk" />
          <span style={{ color: CAP[r.agent] }}>{AGENT_SHORT[r.agent]}</span>
          {r.running && <span className="flex items-center gap-1.5 text-dawn"><span className="ember-dot" aria-hidden /> working</span>}
        </span>
      </span>
    </button>
  );
}

export function Launch({ state, onOpen, initialProject, onNav, onSheet }: { state: AppState | null; onOpen: (id: string) => void; initialProject?: string; onNav: () => void; onSheet: (s: SheetName) => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const firstReady = AGENTS.find((a) => state?.agents?.[a]?.installed) ?? "claude";
  const [agent, setAgent] = useState<AgentId | null>(null);
  const [mode, setMode] = useState<Mode>("edit");
  const [safeCopy, setSafeCopy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { chats } = useChats();
  const who = agent ?? firstReady;
  const slash = useSlash(who, prompt, setPrompt);
  const { chosen, lists, save: saveModel } = useModels(setError);
  const team = useTeam(state);
  useEffect(() => scene.set({ picked: who, working: null, owner: null }), [who]);

  useEffect(() => {
    if (initialProject) void api<Project>("/api/project/inspect", { body: { path: initialProject } }).then(setProject).catch(() => {});
  }, [initialProject]);
  useEffect(() => {
    if (!project && state?.projects[0]) setProject(state.projects[0]);
  }, [state, project]);

  const recents = useMemo<Recent[]>(() => {
    const list: Recent[] = (state?.sessions ?? []).filter((s) => !(s.mirrorOf && (!s.mirrorOf.takenAt || s.sentTo))).slice(0, 12).map((s) => ({ key: s.id, title: s.title, where: s.sentTo ? `on ${s.sentTo.name}` : folder(s.project), seed: folder(s.project), dir: s.project, running: s.running, at: s.updatedAt, agent: s.agent, tag: s.from === "terminal" ? "terminal" : s.from ? `from ${s.from}` : null, open: async () => s.id }));
    for (const c of (chats ?? []).filter((c: Chat) => !c.session && c.here).slice(0, 12)) list.push({ key: c.id, title: c.title, where: folder(c.cwd), seed: folder(c.cwd), dir: c.cwd, running: false, at: c.updatedAt, agent: c.agent, tag: "terminal", open: () => openChat(c) });
    return list.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [state, chats]);
  // the lanterns' names would show through the chat cards, so they step back while there are any
  useEffect(() => (scene.set({ labels: recents.length === 0 }), () => scene.set({ labels: true })), [recents.length]);

  async function start() {
    if (!project) return setError("Choose a project first.");
    if (team.body && !prompt.trim()) return setError(team.who === "crew" ? "Tell the crew what to build." : "Give the council a question.");
    setBusy("start");
    setError("");
    try {
      onOpen((await api<Session>("/api/sessions", { body: { project: project.path, agent: team.who === "crew" ? team.seats[0].agent : who, mode, safeCopy, prompt, team: team.body } })).id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy("");
    }
  }
  async function turnOnUndo() {
    if (!project) return;
    setBusy("git");
    try {
      setProject(await api<Project>("/api/project/git-init", { body: { path: project.path } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  }
  const missing = state ? AGENTS.filter((a) => !state.agents[a]?.installed) : [];
  const signedOut = state ? AGENTS.filter((a) => state.agents[a]?.installed && state.agents[a]?.signedIn === false) : [];

  return (
    <div className="h-dvh overflow-y-auto">
      <HourDial />
      <div className="sticky top-0 z-20 flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
        <LedgerButton state={state} onClick={onNav} />
      </div>
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-[820px] flex-col justify-center gap-10 px-4 pt-6 pb-16 sm:px-8">
        <header className="rise flex flex-col gap-3">
          <Greeting />
          <h1 className="display text-[clamp(44px,7vw,76px)]">What are we building?</h1>
        </header>

        <form
          className="rise glass relative z-20 flex flex-col rounded-[26px] [animation-delay:80ms]"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          {slash.menu}
          <TeamBar team={team} chosen={chosen} lists={lists} />
          <label htmlFor="first" className="sr-only">
            {team.who === "council" ? "What the council should settle" : `What you want ${team.who === "crew" ? "the crew" : AGENT_NAME[who]} to do`}
          </label>
          <textarea
            id="first"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (slash.onKey(e)) return;
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && prompt.trim()) {
                e.preventDefault();
                void start();
              }
            }}
            rows={3}
            placeholder={team.who === "crew" ? "Describe it to the crew. The lead splits it up and hands it out." : team.who === "council" ? "Ask something worth arguing about. Which database? Rewrite or repair?" : `Describe it to ${AGENT_NAME[who]}. A page, a fix, a whole app.`}
            className="block min-h-[112px] w-full resize-none bg-transparent px-5 pt-5 text-[17px] leading-relaxed outline-none placeholder:text-silk-3"
          />
          <div className="flex flex-wrap items-center gap-2 px-3 pt-1 pb-3">
            <ProjectPicker projects={state?.projects ?? []} value={project} onPick={setProject} onError={setError} machine={state?.machine} />
            <WhoSwitch team={team} />
            {team.who === "solo" && <div role="radiogroup" aria-label="Agent" className="inline-flex rounded-full bg-black/25 p-[3px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]">
              {AGENTS.map((a) => (
                <button key={a} type="button" role="radio" aria-checked={who === a} disabled={!!state && !state.agents[a]?.installed} onClick={() => setAgent(a)} className={cx("flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors disabled:opacity-35", who === a ? "bg-white/[0.12] text-silk" : "text-silk-3 hover:text-silk")}>
                  <AgentLogo agent={a} className="h-3.5 w-3.5" />
                  {AGENT_SHORT[a]}
                </button>
              ))}
            </div>}
            {team.who === "council" ? <Rounds team={team} /> : <ModeSwitch value={mode} onChange={setMode} />}
            {team.who === "solo" && <ModelMenu agent={who} value={chosen[who] ?? ""} lists={lists} onPick={saveModel} />}
            <button type="submit" aria-label="Start" disabled={!!busy || !project} className="ml-auto grid h-10 w-10 place-items-center rounded-full bg-[linear-gradient(180deg,#fff,#e9e4dc)] text-desk shadow-[0_6px_18px_-6px_rgb(246_211_168/0.6)] transition-transform active:scale-95 disabled:opacity-40">
              {busy === "start" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" />}
            </button>
          </div>
          {project && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-5 py-3 text-[12.5px] text-silk-3">
              {project.repo ? (
                <>
                  <span className="flex items-center gap-1.5">
                    <Led /> Undo is on
                  </span>
                  {project.branch && (
                    <span className="flex items-center gap-1 font-mono">
                      <GitBranch className="h-3.5 w-3.5" aria-hidden /> {project.branch}
                    </span>
                  )}
                  <label className={cx("flex items-center gap-2", !project.commits && "opacity-50")} title={project.commits ? "The agent works in a separate copy on its own branch; your folder stays untouched until you bring it back." : "Needs at least one commit first."}>
                    <input type="checkbox" className="h-3.5 w-3.5" checked={safeCopy} disabled={!project.commits} onChange={(e) => setSafeCopy(e.target.checked)} />
                    Work on a safe copy
                  </label>
                </>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <Led color="var(--color-warn)" /> Undo is off for this folder.
                  <button type="button" onClick={() => void turnOnUndo()} disabled={!!busy} className="inline-flex items-center gap-1 text-dawn hover:underline">
                    {busy === "git" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} Turn it on
                  </button>
                </span>
              )}
              <span className="ml-auto hidden truncate font-mono sm:inline">{shortPath(project.path)}</span>
            </div>
          )}
        </form>
        {error && <p className="-mt-6 px-2 text-[14px] text-clip">{error}</p>}

        {missing.length > 0 && (
          <div className="plate flex flex-col gap-3 rounded-[18px] p-4">
            <p className="text-[14px] text-silk-2">
              {missing.map((a) => AGENT_NAME[a]).join(" and ")} {missing.length === 1 ? "isn't" : "aren't"} installed here yet.{" "}
              <button type="button" className="text-dawn hover:underline" onClick={() => onSheet("settings")}>
                Set {missing.length === 1 ? "it" : "them"} up
              </button>
            </p>
          </div>
        )}
        {signedOut.length > 0 && (
          <div className="plate flex flex-col gap-2 rounded-[18px] p-4">
            <p className="text-[14px] text-silk-2">
              {signedOut.map((a) => AGENT_NAME[a]).join(" and ")} {signedOut.length === 1 ? "isn't" : "aren't"} signed in on {state?.machine ?? "this computer"}. In a terminal there, run once:
            </p>
            {signedOut.map((a) => (
              <CopyLine key={a} text={SIGN_IN[a]} />
            ))}
          </div>
        )}

        {recents.length > 0 && (
          <section aria-labelledby="continue" className="flex flex-col gap-3">
            <div className="flex items-baseline gap-3 px-1">
              <h2 id="continue" className="text-[13px] font-medium text-silk [text-shadow:0_1px_10px_rgb(7_8_12/0.75)]">
                Continue
              </h2>
              <button type="button" onClick={onNav} className="-my-1.5 ml-auto rounded-full px-2 py-1.5 text-[13px] text-silk underline-offset-4 [text-shadow:0_1px_10px_rgb(7_8_12/0.75)] hover:underline">
                All chats
              </button>
            </div>
            {/* A shelf you swipe on a phone; a grid with the newest chat as the feature on a computer. */}
            <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden">
              {recents.slice(0, 7).map((r, i) => (
                <li key={r.key} className={cx("rise w-[78vw] max-w-[340px] shrink-0 snap-start sm:w-auto sm:max-w-none", i === 0 && "sm:col-span-2")} style={{ animationDelay: `${140 + i * 55}ms` }}>
                  <Letter recent={r} feature={i === 0} onClick={(title) => {
                    // the title flies into the chat's header
                    title.style.viewTransitionName = "chat-title";
                    void r
                      .open()
                      .then(onOpen)
                      .catch((e) => {
                        title.style.viewTransitionName = "";
                        setError(e instanceof Error ? e.message : String(e));
                      });
                  }} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}

// ---------- setup: the agents on this computer, and the optional council link ----------

function ChannelCheck({ agent, info }: { agent: AgentId; info?: { installed: boolean; version?: string } }) {
  return (
    <div className="flex flex-col gap-2.5 border-t border-rule pt-3 first:border-0 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[15px]">
          <AgentLogo agent={agent} className="h-3.5 w-3.5" /> {AGENT_NAME[agent]}
        </span>
        {info ? (
          <span className="flex items-center gap-1.5 font-mono text-[12px] text-silk-3">
            <Led on={info.installed} color={info.installed ? "var(--color-go)" : "var(--color-clip)"} />
            {info.installed ? (info.version?.replace(/\s*\(.*\)/, "") ?? "ready") : "not found"}
          </span>
        ) : (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-silk-3" aria-label="Checking" />
        )}
      </div>
      {info && !info.installed && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] text-silk-2">Install it, then sign in once in a terminal:</p>
          <CopyLine text={INSTALL[agent].cmd} />
          <CopyLine text={INSTALL[agent].login} />
        </div>
      )}
    </div>
  );
}

export function Settings({ state, onClose }: { state: AppState | null; onClose: () => void }) {
  return (
    <Sheet title="Setup" icon={<Settings2 className="h-[18px] w-[18px]" />} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <section className="plate flex flex-col gap-3 rounded-[16px] p-4">
          {AGENTS.map((a) => (
            <ChannelCheck key={a} agent={a} info={state?.agents?.[a]} />
          ))}
        </section>
        <GithubSetup machine={state?.machine} />
        <p className="text-[13px] leading-relaxed text-silk-3">Kuvend runs the agents you already have, signed in as you, with your skills, MCP servers and hooks. It never sees your logins.</p>
        {!onPhone && <Autostart />}
        <CouncilLink />
      </div>
    </Sheet>
  );
}

// Whether this computer is signed in to GitHub, and the way in when it isn't.
function GithubSetup({ machine }: { machine?: string }) {
  const [state, setState] = useState<{ signedIn: boolean; why?: string; repos?: Repo[] } | null>(null);
  const load = () =>
    void api<{ signedIn: boolean; why?: string; repos?: Repo[] }>("/api/github/repos")
      .then(setState)
      .catch(() => setState(null));
  useEffect(load, []);
  if (!state) return null;
  return (
    <section className="plate flex flex-col gap-2 rounded-[16px] p-4">
      <h3 className="flex items-center gap-2 text-[15px]">
        <GithubMark /> GitHub
        {state.signedIn && (
          <span className="ml-auto flex items-center gap-1.5 text-[12.5px] text-silk-3">
            <Led /> signed in, {state.repos?.length ?? 0}{(state.repos?.length ?? 0) >= 100 ? "+" : ""} repos
          </span>
        )}
      </h3>
      {!state.signedIn && (state.why === "missing" ? <p className="text-[13px] text-silk-2">Install the GitHub CLI on this computer first, from cli.github.com.</p> : <div className="-mx-2.5 -mb-2.5"><GithubSignIn machine={machine} onDone={load} /></div>)}
    </section>
  );
}

// The optional link to an Agentic OS dashboard, whose Roast room can debate a take.
export function CouncilLink() {
  const [linked, setLinked] = useState<string | null | undefined>(undefined);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ council?: string | null }>("/api/settings")
      .then((s) => setLinked(s.council ?? null))
      .catch(() => setLinked(null));
  }, []);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ url: string }>("/api/council/link", { body: { url, code } });
      setLinked(r.url);
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
  const field = "min-h-10 rounded-[12px] bg-black/25 px-3 font-mono text-[12.5px] outline-none shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] placeholder:font-sans placeholder:text-silk-3 focus:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]";
  return (
    <div className="flex flex-col gap-2.5 border-t border-rule pt-4">
      <h3 className="text-[15px] font-medium">The Roast room</h3>
      {linked === undefined ? null : linked ? (
        <>
          <p className="flex items-center gap-1.5 text-[13px] text-silk-2">
            <Led /> Linked to <span className="truncate font-mono text-[12px]">{linked.replace(/^https?:\/\//, "")}</span>
          </p>
          <Button size="sm" tone="quiet" className="self-start" onClick={() => void api("/api/council/link", { method: "DELETE" }).then(() => setLinked(null))}>
            Unlink
          </Button>
        </>
      ) : (
        <>
          <p className="text-[13px] text-silk-3">Optional. Link your Agentic OS dashboard and any take can go to its Roast room: several AIs debate it and a judge rules.</p>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-dashboard" aria-label="Dashboard address" className={field} />
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Link code (kvd_…)" aria-label="Link code" type="password" className={field} />
          <Button size="sm" className="self-start" disabled={busy || !url.trim() || !code.trim()} onClick={() => void save()} icon={busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : undefined}>
            Link
          </Button>
          {error && <p className="text-[13px] text-clip">{error}</p>}
        </>
      )}
    </div>
  );
}

// Start with the computer: Kuvend runs quietly in the background from login, so your phone and your server
// always find it.
function Autostart() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ on: boolean }>("/api/autostart")
      .then((r) => setOn(r.on))
      .catch(() => setOn(null));
  }, []);
  if (on === null) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-4">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={on}
          onChange={(e) =>
            void api<{ on: boolean }>("/api/autostart", { body: { on: e.target.checked } })
              .then((r) => (setOn(r.on), setError("")))
              .catch((err) => setError(err instanceof Error ? err.message : String(err)))
          }
        />
        <span>
          <span className="block text-[15px] font-medium">Start with this computer</span>
          <span className="block text-[13px] text-silk-3">Kuvend starts quietly in the background when you log in, so your phone and your server can always reach it.</span>
        </span>
      </label>
      {error && <p className="text-[13px] text-clip">{error}</p>}
    </div>
  );
}
