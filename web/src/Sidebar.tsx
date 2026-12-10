import { LoaderCircle, Plus, Search, Server, Settings2, Smartphone, SquareTerminal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AGENT_SHORT, api, onPhone, type AgentId, type AppState, type Chat, type Peer, type SessionSummary } from "./api";
import { ago, CAP, cx, Led, Mark } from "./ui";
import { AgentLogo, ChatTile } from "./marks";

const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

// Your terminal chats (Claude Code and Codex, from the CLI or their apps), newest first. Opening one
// continues that exact chat in Kuvend, with its whole history.
export function useChats(enabled = true) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const load = useCallback(() => {
    api<{ chats: Chat[] }>("/api/chats")
      .then((r) => setChats(r.chats))
      .catch(() => setChats((c) => c ?? []));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [enabled, load]);
  return { chats, reload: load };
}

export async function openChat(c: Chat): Promise<string> {
  if (c.session) return c.session;
  const r = await api<{ id: string }>("/api/chats/import", { body: { agent: c.agent, id: c.id } });
  return r.id;
}

export type Sheet = "phone" | "server" | "settings" | null;

const visible = (s: SessionSummary) => !(s.mirrorOf && (!s.mirrorOf.takenAt || s.sentTo));

// The button that opens the ledger: the mark, and how many chats are working right now.
export function LedgerButton({ state, onClick, compact }: { state: AppState | null; onClick: () => void; compact?: boolean }) {
  const working = (state?.sessions ?? []).filter((s) => visible(s) && s.running).length;
  return (
    <button type="button" onClick={onClick} aria-label="Chats" aria-keyshortcuts="Control+K Meta+K" className={cx("group glass-quiet flex min-h-10 shrink-0 items-center gap-2.5 rounded-full py-1 pl-2.5", compact ? "pr-3 max-sm:pr-2.5" : "pr-3.5", " transition-transform duration-150 active:scale-[0.97]")}>
      <Mark className="h-[18px] w-[18px]" />
      {!compact && <span className="display text-[20px] leading-none max-sm:hidden">Kuvend</span>}
      {!compact && <span aria-hidden className="h-4 w-px bg-white/12 max-sm:hidden" />}
      <span className="flex items-center gap-1.5 text-[13px] text-silk-2 group-hover:text-silk">
        <span className={cx(compact && "max-sm:hidden")}>Chats</span>
        {working > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-dawn/15 px-1.5 py-px font-mono text-[11px] text-dawn">
            <span className="ember-dot" aria-hidden /> {working}
          </span>
        )}
      </span>
      <kbd className="ml-1 rounded-[5px] px-1 font-mono text-[10.5px] text-silk-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)] max-md:hidden">{/Mac|iP/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

type Row = { key: string; title: string; seed: string; dir?: string; where: string; agent: AgentId; at: string; running: boolean; source: "kuvend" | "terminal"; disabled?: boolean; note?: string; open: () => void | Promise<void> };

const DAYS = ["Today", "Yesterday", "This week", "Earlier"] as const;
function dayOf(iso: string) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  const n = Math.round((start.getTime() - d.getTime()) / 864e5);
  return n <= 0 ? DAYS[0] : n === 1 ? DAYS[1] : n < 7 ? DAYS[2] : DAYS[3];
}

// The ledger: every chat, searchable, by day. A panel that grows out of its button on a computer, a sheet
// from the bottom on a phone (swipe it down to close). Arrow keys move, Enter opens, Escape closes.
export function Ledger({ open, onClose, state, current, currentRunning, onOpen, onHome, onSheet }: { open: boolean; onClose: () => void; state: AppState | null; current: string | null; currentRunning: boolean; onOpen: (id: string) => void; onHome: () => void; onSheet: (s: Sheet) => void }) {
  const { chats, reload } = useChats();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "kuvend" | "terminal">("all");
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    reload();
    if (!onPhone && matchMedia("(min-width: 768px)").matches) setTimeout(() => search.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>("[data-ledger-item]:not(:disabled)") ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[e.key === "ArrowDown" ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1)]?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, onClose, reload]);

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = (state?.sessions ?? []).filter(visible).map((s) => ({
      key: s.id,
      title: s.title,
      seed: folder(s.project),
      dir: s.project,
      where: s.sentTo ? `on ${s.sentTo.name}` : folder(s.project),
      agent: s.agent,
      at: s.updatedAt,
      running: s.id === current ? currentRunning : s.running,
      source: "kuvend",
      open: () => onOpen(s.id),
    }));
    for (const c of (chats ?? []).filter((c) => !c.session).slice(0, 60))
      list.push({
        key: `${c.agent}:${c.id}`,
        title: c.title,
        seed: folder(c.cwd),
        dir: c.cwd,
        where: folder(c.cwd),
        agent: c.agent,
        at: c.updatedAt,
        running: false,
        source: "terminal",
        disabled: !c.here,
        note: c.here ? undefined : "Its folder isn't here anymore",
        open: async () => {
          setOpening(`${c.agent}:${c.id}`);
          setError("");
          try {
            onOpen(await openChat(c));
            reload();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
          setOpening(null);
        },
      });
    const q = query.trim().toLowerCase();
    return list.filter((r) => (filter === "all" || r.source === filter) && (!q || r.title.toLowerCase().includes(q) || r.where.toLowerCase().includes(q))).sort((a, b) => b.at.localeCompare(a.at));
  }, [state, chats, current, currentRunning, query, filter, onOpen, reload]);

  // phone: drag the sheet down to close it; a quick flick is enough
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (!matchMedia("(max-width: 767px)").matches || (e.target as HTMLElement).closest("input,button")) return;
    drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !panel.current) return;
    const dy = e.clientY - drag.current.y;
    drag.current.dy = dy;
    panel.current.style.transition = "none";
    panel.current.style.transform = `translateY(${dy > 0 ? dy : dy / 6}px)`;
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !panel.current) return;
    panel.current.style.transition = "";
    panel.current.style.transform = "";
    if (d.dy > 110 || d.dy / Math.max(1, performance.now() - d.t) > 0.5) onClose();
  };

  const groups = DAYS.map((day) => ({ day, rows: rows.filter((r) => dayOf(r.at) === day) })).filter((g) => g.rows.length);

  return (
    <>
      <button type="button" aria-label="Close chats" tabIndex={-1} onClick={onClose} className={cx("fixed inset-0 z-40 bg-black/45 backdrop-blur-[3px] transition-opacity duration-300", open ? "opacity-100" : "pointer-events-none opacity-0")} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Chats"
        inert={!open}
        className={cx("ledger glass fixed z-50 flex min-h-0 flex-col max-md:inset-x-0 max-md:bottom-0 max-md:h-[90dvh] max-md:rounded-t-[28px] md:top-2 md:bottom-2 md:left-2 md:w-[400px] md:rounded-[24px]", open && "is-open")}
      >
        <div className="flex shrink-0 touch-none flex-col gap-3 px-4 pt-3 md:touch-auto md:pt-4" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span className="mx-auto h-1 w-9 rounded-full bg-white/15 md:hidden" aria-hidden />
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => (onHome(), onClose())} className="flex min-w-0 items-center gap-2.5 rounded-[10px]" aria-label="Kuvend home">
              <Mark />
              <span className="display text-[24px] leading-none">Kuvend</span>
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="ml-auto grid h-9 w-9 place-items-center rounded-full text-silk-2 transition-colors hover:bg-white/[0.07] hover:text-silk">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex gap-2">
            <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-[13px] bg-black/25 px-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)] focus-within:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.22)]">
              <Search className="h-4 w-4 shrink-0 text-silk-3" aria-hidden />
              <span className="sr-only">Search chats</span>
              <input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && panel.current?.querySelector<HTMLButtonElement>("[data-ledger-item]:not(:disabled)")?.click()} placeholder="Search chats and projects" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-silk-3 md:text-[14px]" />
            </label>
            <button type="button" onClick={() => (onHome(), onClose())} className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-[13px] bg-[linear-gradient(180deg,#fff,#e9e4dc)] px-3.5 text-[13.5px] font-medium text-desk transition-transform active:scale-[0.97]">
              <Plus className="h-4 w-4" aria-hidden /> New
            </button>
          </div>
          <div role="radiogroup" aria-label="Show" className="flex gap-1">
            {(["all", "kuvend", "terminal"] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cx("min-h-7 rounded-full px-3 font-mono text-[10.5px] tracking-[0.14em] uppercase transition-colors", filter === f ? "bg-white/[0.12] text-silk" : "text-silk-3 hover:text-silk")}>
                {f === "all" ? "All" : f === "kuvend" ? "Kuvend" : "Terminal"}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-4">
          {chats === null && rows.length === 0 ? (
            <LoaderCircle className="mx-3 my-3 h-4 w-4 animate-spin text-silk-3" aria-label="Finding your chats" />
          ) : groups.length === 0 ? (
            <p className="px-3 py-6 text-[13.5px] text-silk-3">{query ? "Nothing matches that." : `Chats you start here, and Claude Code and Codex chats on ${onPhone ? "your computer" : "this computer"}, show up here.`}</p>
          ) : (
            groups.map((g) => (
              <section key={g.day} aria-label={g.day} className="mb-3">
                <h2 className="silk px-3 pt-1 pb-1.5">{g.day}</h2>
                <ul className="flex flex-col gap-px">
                  {g.rows.map((r) => (
                    <li key={r.key}>
                      <LedgerRow row={r} on={r.key === current} busy={opening === r.key} disabled={!!opening || !!r.disabled} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {error && <p className="px-3 pt-1 text-[12.5px] text-clip">{error}</p>}
          <PeerSections state={state} current={current} onOpen={onOpen} />
        </div>

        <div className="flex shrink-0 items-center gap-1 border-t border-rule px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {!onPhone && (
            <FootButton onClick={() => onSheet("phone")} icon={<Smartphone className="h-4 w-4" />}>
              Phone
            </FootButton>
          )}
          <FootButton onClick={() => onSheet("server")} icon={<Server className="h-4 w-4" />}>
            Server
          </FootButton>
          <FootButton onClick={() => onSheet("settings")} icon={<Settings2 className="h-4 w-4" />}>
            Setup
          </FootButton>
          <span className="ml-auto flex min-w-0 items-center gap-1.5 px-2 text-[11.5px] text-silk-3">
            <Led color="var(--color-go)" />
            <span className="truncate">{state?.machine ?? (onPhone ? "your computer" : "this computer")}</span>
          </span>
        </div>
      </div>
    </>
  );
}

function LedgerRow({ row, on, busy, disabled }: { row: Row; on: boolean; busy: boolean; disabled: boolean }) {
  return (
    <button
      type="button"
      data-ledger-item
      disabled={disabled}
      onClick={() => void row.open()}
      aria-current={on ? "page" : undefined}
      title={row.note}
      className={cx("group flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left transition-colors duration-150 outline-none focus-visible:bg-white/[0.08] disabled:opacity-45", on ? "bg-white/[0.08] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" : "hover:bg-white/[0.05]")}
    >
      <ChatTile title={row.title} seed={row.seed} dir={row.dir} color={CAP[row.agent]} mark={18} sigil={34} className="relative h-10 w-10 rounded-[12px] bg-black/30 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
        {row.running && <span className="ember-dot absolute -top-0.5 -right-0.5" aria-label="Working" role="img" />}
      </ChatTile>
      <span className="min-w-0 flex-1">
        <span className={cx("block truncate text-[14px]", on ? "text-silk" : "text-silk-2 group-hover:text-silk")}>{row.title}</span>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-silk-3">
          <span className="truncate">{row.where}</span>
          <span aria-hidden>·</span>
          <span className="flex shrink-0 items-center gap-1" style={{ color: CAP[row.agent] }}>
            <AgentLogo agent={row.agent} className="h-3 w-3 text-silk-2" />
            {AGENT_SHORT[row.agent]}
          </span>
          {row.source === "terminal" && <SquareTerminal className="h-3 w-3 shrink-0" aria-label="From your terminal" />}
        </span>
      </span>
      {busy ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-silk-3" aria-label="Opening" /> : <span className="shrink-0 font-mono text-[10.5px] text-silk-3">{ago(row.at).replace(" ago", "")}</span>}
    </button>
  );
}

function FootButton({ onClick, icon, children }: { onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-9 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-silk-2 transition-colors hover:bg-white/[0.06] hover:text-silk">
      {icon}
      {children}
    </button>
  );
}

// Each connected computer: its live chats while it's on (opened through this one); while it's off, the
// copies this machine keeps of them, ready to continue here.
function PeerSections({ state, current, onOpen }: { state: AppState | null; current: string | null; onOpen: (id: string) => void }) {
  const [peers, setPeers] = useState<Peer[]>([]);
  useEffect(() => {
    api<{ peers: Peer[] }>("/api/peers")
      .then((r) => setPeers(r.peers))
      .catch(() => {});
  }, []);
  return (
    <>
      {peers.map((p) => (
        <PeerSection key={p.id} peer={p} state={state} current={current} onOpen={onOpen} />
      ))}
    </>
  );
}

function PeerSection({ peer, state, current, onOpen }: { peer: Peer; state: AppState | null; current: string | null; onOpen: (id: string) => void }) {
  const [live, setLive] = useState<{ sessions: SessionSummary[]; machine: string } | "down" | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () =>
      api<{ sessions: SessionSummary[]; machine: string }>(`/api/peers/${peer.id}/state`)
        .then((r) => !stop && setLive(r))
        .catch(() => !stop && setLive("down"));
    load();
    const t = setInterval(load, 15_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [peer.id]);
  const me = state?.machine;
  // Online: its chats, minus the copies it keeps of this machine's own chats.
  const online = live && live !== "down" ? live.sessions.filter((s) => !(s.mirrorOf && s.mirrorOf.name === me && !s.mirrorOf.takenAt) && s.sentTo?.name !== me) : [];
  // Offline: the copies kept here.
  const copies = (state?.sessions ?? []).filter((s) => s.mirrorOf && !s.mirrorOf.takenAt && s.mirrorOf.name === peer.name);
  const items: { key: string; s: SessionSummary; note: string }[] = live === "down" ? copies.map((s) => ({ key: s.id, s, note: "copy, continue here" })) : online.map((s) => ({ key: `${peer.id}:${s.id}`, s, note: s.mirrorOf?.takenAt ? `taken over from ${s.mirrorOf.name}` : "" }));
  if (live === null && copies.length === 0) return null;
  return (
    <section aria-labelledby={`nav-${peer.id}`} className="mt-2 mb-3">
      <h2 id={`nav-${peer.id}`} className="silk flex items-center gap-1.5 px-3 pt-1 pb-1.5">
        <Led color={live === "down" ? "var(--color-silk-3)" : "var(--color-go)"} on={live !== "down"} label={live === "down" ? "Off" : "On"} />
        On {peer.name}
        {live === "down" && <span className="text-silk-3">, off right now</span>}
      </h2>
      {items.length === 0 ? (
        <p className="px-3 py-1 text-[12.5px] text-silk-3">{live === "down" ? "No copies of its chats here yet." : "No chats there yet."}</p>
      ) : (
        <ul className="flex flex-col gap-px">
          {items.slice(0, 30).map(({ key, s, note }) => (
            <li key={key}>
              <LedgerRow row={{ key, title: s.title, seed: folder(s.project), where: note || folder(s.project), agent: s.agent, at: s.updatedAt, running: s.running, source: "kuvend", open: () => onOpen(key) }} on={key === current} busy={false} disabled={false} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
