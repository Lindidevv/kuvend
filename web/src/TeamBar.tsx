import { Minus, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { AGENT_NAME, AGENTS, type AgentId, type AppState, type Seat, type TeamKind } from "./api";
import { ModelMenu, shortModel, type ModelLists } from "./ModelMenu";
import { ProviderLogo, providerOf } from "./marks";
import { cx } from "./ui";

// Who a message goes to: one agent, a crew (a lead that splits the work between the others) or a council
// (agents that argue until they agree). Teams are remembered in this browser, and any mix of makers works.

export type Who = "solo" | TeamKind;
type Teams = { crew: Seat[]; council: Seat[]; rounds: number };
const KEY = "kuvend.teams";
const MAX = 7;
const LEAST: Record<TeamKind, number> = { crew: 2, council: 3 };
const FLASH = "opencode/deepseek-v4.1-flash-free";

const seatsFrom = (v: unknown, kind: TeamKind): Seat[] | null => {
  if (!Array.isArray(v)) return null;
  const seats = v
    .filter((s) => AGENTS.includes(s?.agent))
    .map((s): Seat => ({ agent: s.agent, model: typeof s.model === "string" && s.model ? s.model.slice(0, 100) : undefined, role: typeof s.role === "string" && s.role ? s.role.slice(0, 200) : undefined }))
    .slice(0, MAX);
  return seats.length >= LEAST[kind] ? seats : null;
};

function starting(): Teams {
  let saved: Record<string, unknown> = {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (v && typeof v === "object") saved = v;
  } catch {
    /* nothing saved, or a private window */
  }
  const rounds = Number(saved.rounds);
  return {
    crew: seatsFrom(saved.crew, "crew") ?? [{ agent: "claude" }, { agent: "codex", role: "coding" }, { agent: "opencode", model: FLASH, role: "tests and small fixes" }],
    council: seatsFrom(saved.council, "council") ?? [{ agent: "claude" }, { agent: "claude" }, { agent: "codex" }, { agent: "opencode", model: FLASH }],
    rounds: rounds >= 1 && rounds <= 5 ? Math.round(rounds) : 4,
  };
}

export function useTeam(state: AppState | null) {
  const [who, setWho] = useState<Who>("solo");
  const [teams, setTeams] = useState<Teams>(starting);
  // Agents that can't run on this computer give their seat to one that can.
  const ready = useMemo(() => AGENTS.filter((a) => !state?.agents || (state.agents[a]?.installed && state.agents[a]?.signedIn !== false)), [state]);
  const seats = who === "solo" ? [] : teams[who].map((s): Seat => (ready.length && !ready.includes(s.agent) ? { agent: ready[0], role: s.role } : s));
  const change = (patch: Partial<Teams>) =>
    setTeams((t) => {
      const next = { ...t, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* kept for this visit only */
      }
      return next;
    });
  return {
    who,
    setWho,
    seats,
    ready,
    rounds: teams.rounds,
    setSeats: (s: Seat[]) => who !== "solo" && change({ [who]: s }),
    setRounds: (n: number) => change({ rounds: Math.min(5, Math.max(1, n)) }),
    // What the send route takes; nothing for one agent.
    body: who === "solo" ? undefined : { kind: who, seats, ...(who === "council" ? { rounds: teams.rounds } : {}) },
  };
}
export type Team = ReturnType<typeof useTeam>;

const KINDS: { id: Who; label: string; hint: string }[] = [
  { id: "solo", label: "Solo", hint: "One agent" },
  { id: "crew", label: "Crew", hint: "A lead splits the work between other agents, and checks it" },
  { id: "council", label: "Council", hint: "Agents argue until they agree, then one writes the decision" },
];

export function WhoSwitch({ team }: { team: Team }) {
  return (
    <div role="radiogroup" aria-label="Who works on it" className="inline-flex shrink-0 rounded-full bg-black/25 p-[3px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]">
      {KINDS.map((k) => (
        <button key={k.id} type="button" role="radio" aria-checked={team.who === k.id} title={k.hint} onClick={() => team.setWho(k.id)} className={cx("min-h-8 rounded-full px-2.5 text-[12.5px] font-medium transition-colors", team.who === k.id ? "bg-white/[0.12] text-silk" : "text-silk-3 hover:text-silk")}>
          {k.label}
        </button>
      ))}
    </div>
  );
}

const seatTitle = (kind: TeamKind, i: number) => (i === 0 ? (kind === "crew" ? "Lead" : "Chair") : kind === "crew" ? "Worker" : "Voice");

// The seats, in a row above the message: tap one to change its model, its job, or to let it go.
export function TeamBar({ team, chosen, lists }: { team: Team; chosen: Partial<Record<AgentId, string>>; lists: ModelLists }) {
  if (team.who === "solo") return null;
  const kind = team.who;
  const { seats } = team;
  const set = (i: number, patch: Partial<Seat>) => team.setSeats(seats.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const next = () => team.ready.find((a) => !seats.slice(1).some((s) => s.agent === a)) ?? team.ready[0] ?? "claude";
  return (
    <div className="take-in flex flex-col gap-2 border-b border-rule px-3 pt-3 pb-2.5">
      <ul className="-mx-1 flex items-stretch gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {seats.map((s, i) => {
          const model = s.model ?? chosen[s.agent] ?? "";
          const title = seatTitle(kind, i);
          return (
            <li key={i} className="flex shrink-0">
              <ModelMenu
                agent={s.agent}
                agents={team.ready.length ? team.ready : AGENTS}
                value={model}
                lists={lists}
                label={`${title}: ${AGENT_NAME[s.agent]}, ${model || "default model"}${s.role ? `, ${s.role}` : ""}. Change`}
                onPick={(agent, m) => set(i, { agent, model: m || undefined })}
                trigger={
                  <span className={cx("flex h-full min-h-11 max-w-[190px] items-center gap-2 rounded-[14px] py-1.5 pr-3 pl-1.5 transition-colors", i === 0 ? "bg-white/[0.09] shadow-[inset_0_0_0_1px_rgb(246_211_168/0.35)]" : "bg-white/[0.04] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)] hover:bg-white/[0.08]")}>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-black/30">
                      <ProviderLogo provider={providerOf(model, s.agent)} className="h-4 w-4 text-silk" />
                    </span>
                    <span className="min-w-0">
                      <span className={cx("block truncate text-[11.5px] leading-tight", i === 0 ? "text-dawn" : "text-silk-3")}>{s.role && i > 0 ? s.role : title}</span>
                      <span className="block truncate font-mono text-[12px] leading-tight text-silk">{model ? shortModel(model).replace(/[-:]free$/i, "") : AGENT_NAME[s.agent]}</span>
                    </span>
                  </span>
                }
                header={(close) => (
                  <div className="mb-1.5 flex shrink-0 items-center gap-1.5">
                    {i === 0 ? (
                      <p className="flex-1 px-2.5 py-1.5 text-[12.5px] leading-snug text-silk-2">{kind === "crew" ? "The lead splits the work, hands it out and checks it." : "The chair judges the argument and writes the decision."}</p>
                    ) : (
                      <input value={s.role ?? ""} onChange={(e) => set(i, { role: e.target.value || undefined })} maxLength={200} aria-label={kind === "crew" ? "What this agent is for" : "The angle it argues from"} placeholder={kind === "crew" ? "Its job: coding, tests, design…" : "Its angle: cost, security, the skeptic…"} className="min-h-9 min-w-0 flex-1 rounded-[12px] bg-black/25 px-2.5 text-[13px] outline-none shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] placeholder:text-silk-3 focus:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]" />
                    )}
                    {i > 0 && seats.length > LEAST[kind] && (
                      <button type="button" aria-label={`Remove this ${title.toLowerCase()}`} onClick={() => (close(), team.setSeats(seats.filter((_, n) => n !== i)))} className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-silk-3 transition-colors hover:bg-clip/15 hover:text-clip">
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </div>
                )}
              />
            </li>
          );
        })}
        {seats.length < MAX && (
          <li className="flex shrink-0">
            <button type="button" aria-label={kind === "crew" ? "Add a worker" : "Add a voice"} onClick={() => team.setSeats([...seats, { agent: next() }])} className="grid min-h-11 w-11 place-items-center rounded-[14px] text-silk-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)] transition-[color,background-color,transform] hover:bg-white/[0.06] hover:text-silk active:scale-95">
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </li>
        )}
      </ul>
      <p className="px-1 text-[12px] leading-snug text-silk-3">
        {kind === "crew" ? "They work in your project at the same time, each on its own files. One undo takes it all back." : "They read your project but change nothing. Each answer counts against that agent's plan."}
      </p>
    </div>
  );
}

// How long a council may argue before the chair decides anyway.
export function Rounds({ team }: { team: Team }) {
  const key = "grid h-8 w-8 place-items-center rounded-full text-silk-3 transition-colors hover:text-silk disabled:opacity-35";
  return (
    <div role="group" aria-label="Most rounds" className="inline-flex shrink-0 items-center rounded-full bg-black/25 p-[3px] text-[12.5px] text-silk-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]">
      <button type="button" aria-label="Fewer rounds" disabled={team.rounds <= 1} onClick={() => team.setRounds(team.rounds - 1)} className={key}>
        <Minus className="h-3.5 w-3.5" aria-hidden />
      </button>
      <span aria-live="polite" className="whitespace-nowrap">
        up to {team.rounds} {team.rounds === 1 ? "round" : "rounds"}
      </span>
      <button type="button" aria-label="More rounds" disabled={team.rounds >= 5} onClick={() => team.setRounds(team.rounds + 1)} className={key}>
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}
