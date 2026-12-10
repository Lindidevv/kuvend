import { ChevronRight, Gavel, LoaderCircle } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { AGENT_NAME, type AgentId, type Crew, type CrewStep, type Room, type Seat, type Voice } from "./api";
import { renderMarkdown } from "./md";
import { ProviderLogo, providerOf } from "./marks";
import { shortModel } from "./ModelMenu";
import { Button, CAP, cx } from "./ui";

// Several agents on one turn, drawn while they work: a crew's board, and a council's argument.

// Redraws once a second while something runs, for the clocks.
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return on ? Math.max(now, Date.now()) : now;
}
const span = (from: string | undefined, to: string | undefined, now: number) => {
  const s = from ? Math.max(0, Math.round(((to ? Date.parse(to) : now) - Date.parse(from)) / 1000)) : 0;
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

const seatModel = (s: Seat | undefined) => (s?.model ? shortModel(s.model).replace(/[-:]free$/i, "") : "");
function SeatTile({ seat, live, className }: { seat: Seat | undefined; live?: boolean; className?: string }) {
  const agent = seat?.agent ?? "claude";
  return (
    <span className={cx("seat grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-panel-2", live && "is-live", className)} style={{ "--c": CAP[agent] } as CSSProperties}>
      <ProviderLogo provider={providerOf(seat?.model, agent)} className="h-[18px] w-[18px] text-silk" />
    </span>
  );
}

// ---------- crew ----------

const STATUS: Record<CrewStep["status"], string> = { waiting: "Waiting", running: "Working", done: "Done", failed: "Failed", skipped: "Skipped" };

export function CrewBoard({ crew, running, startedAt, endedAt }: { crew: Crew; running: boolean; startedAt: string; endedAt?: string }) {
  const steps = crew.steps ?? [];
  const now = useNow(running);
  if (!steps.length) return null;
  const t0 = Date.parse(steps.find((s) => s.startedAt)?.startedAt ?? startedAt);
  const t1 = Math.max(t0 + 1000, running ? now : Math.max(...steps.map((s) => (s.endedAt ? Date.parse(s.endedAt) : t0)), endedAt && !steps.some((s) => s.endedAt) ? Date.parse(endedAt) : t0));
  const done = steps.filter((s) => s.status === "done").length;
  const rounds = [...new Set(steps.map((s) => s.id.split(".")[0]))];
  return (
    <section aria-label="The crew's work" className="plate flex flex-col rounded-[18px] p-1.5">
      <p className="flex items-baseline gap-2 px-3 pt-2 pb-1.5 text-[13px] text-silk-2">
        <span className="font-medium text-silk">
          {done} of {steps.length} done
        </span>
        {running && crew.phase === "checking" && <span className="text-dawn">{AGENT_NAME[crew.seats?.[0]?.agent ?? "claude"]} is checking the work</span>}
      </p>
      {rounds.map((r, i) => (
        <div key={r}>
          {i > 0 && <p className="silk border-t border-rule px-3 pt-2.5 pb-1">After checking, the lead asked for more</p>}
          <ul>
            {steps
              .filter((s) => s.id.split(".")[0] === r)
              .map((s) => (
                <StepRow key={s.id} step={s} steps={steps} seat={crew.seats?.[s.seat]} now={now} t0={t0} t1={t1} />
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function StepRow({ step: s, steps, seat, now, t0, t1 }: { step: CrewStep; steps: CrewStep[]; seat?: Seat; now: number; t0: number; t1: number }) {
  const [open, setOpen] = useState(false);
  const items = s.items ?? [];
  const tool = [...items].reverse().find((i) => i.kind === "tool");
  const waits = s.status === "waiting" ? steps.filter((x) => s.after?.includes(x.id) && x.status !== "done").map((x) => x.title) : [];
  const doing = s.status === "running" ? (tool?.kind === "tool" ? `${tool.name} ${tool.detail}` : "Reading its task") : waits.length ? `Waits for ${waits.join(", ")}` : s.status === "waiting" ? "Next in line" : (s.error ?? "");
  const at = (iso?: string) => (iso ? ((Date.parse(iso) - t0) / (t1 - t0)) * 100 : 0);
  const left = Math.min(98, Math.max(0, at(s.startedAt)));
  const width = s.startedAt ? Math.max(2, (s.endedAt ? at(s.endedAt) : 100) - left) : 0;
  const tools = items.filter((i) => i.kind === "tool").length;
  return (
    <li className={cx("rounded-[13px] transition-colors", open && "bg-white/[0.03]", (s.status === "waiting" || s.status === "skipped") && "opacity-65")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 rounded-[13px] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]">
        <SeatTile seat={seat} live={s.status === "running"} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate text-[14.5px]">{s.title}</span>
            <span className={cx("ml-auto shrink-0 text-[12px]", s.status === "done" ? "text-go" : s.status === "failed" ? "text-clip" : s.status === "running" ? "text-dawn" : "text-silk-3")}>
              {s.status === "running" ? span(s.startedAt, undefined, now) : s.status === "done" ? span(s.startedAt, s.endedAt, now) : STATUS[s.status]}
              <span className="sr-only">, {STATUS[s.status]}</span>
            </span>
          </span>
          <span className="flex min-w-0 gap-1.5 text-[12px] text-silk-3">
            <span className="shrink-0" style={{ color: CAP[seat?.agent ?? "claude"] }}>
              {seatModel(seat) || AGENT_NAME[seat?.agent ?? "claude"]}
            </span>
            <span className={cx("min-w-0 truncate", s.status === "running" && "font-mono text-[11.5px]", s.status === "failed" && "text-clip")}>{doing}</span>
          </span>
          {/* When it worked, on the crew's shared clock: side by side bars ran at the same time. */}
          <span aria-hidden className="mt-1.5 block h-[3px] overflow-hidden rounded-full bg-white/[0.05]">
            <span className={cx("block h-full origin-left rounded-full", s.status === "running" && "animate-pulse motion-reduce:animate-none")} style={{ marginLeft: `${left}%`, width: `${width}%`, background: s.status === "failed" ? "var(--color-clip)" : CAP[seat?.agent ?? "claude"] }} />
          </span>
        </span>
        <ChevronRight className={cx("h-4 w-4 shrink-0 text-silk-3 transition-transform duration-150", open && "rotate-90")} aria-hidden />
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-3 pt-1 pb-3.5 sm:pl-[58px]">
          {s.error && s.status !== "waiting" && <p className="text-[13.5px] text-clip">{s.error}</p>}
          {s.report && <div className="prose-take text-[14px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(s.report) }} />}
          <details className="text-[13px] text-silk-2">
            <summary className="cursor-pointer text-silk-3 hover:text-silk">What the lead asked for</summary>
            <p className="pt-2 leading-relaxed whitespace-pre-wrap" style={{ overflowWrap: "anywhere" }}>
              {s.brief}
            </p>
            {s.files?.length > 0 && <p className="pt-2 font-mono text-[12px] text-silk-3">{s.files.join(", ")}</p>}
          </details>
          {tools > 0 && (
            <details className="text-[13px] text-silk-2" open={s.status === "running" || undefined}>
              <summary className="cursor-pointer text-silk-3 hover:text-silk">
                {tools} {tools === 1 ? "thing" : "things"} it did
              </summary>
              <ul className="max-h-64 overflow-y-auto pt-2 font-mono text-[12px]">
                {items.map((i, n) =>
                  i.kind === "tool" ? (
                    <li key={n} className="flex min-w-0 gap-2 py-0.5">
                      <span className={cx("shrink-0", i.ok === false ? "text-clip" : "text-silk-2")}>{i.name}</span>
                      <span className="min-w-0 truncate text-silk-3">{i.detail}</span>
                    </li>
                  ) : null,
                )}
              </ul>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- council ----------

// Where each voice stands between the two ends of the disagreement. As they argue, the logos move; when
// they agree, they've met. Going back to an earlier round moves them back.
function StanceLine({ seats, poles, stances, answers }: { seats: Seat[]; poles: [string, string]; stances: number[]; answers: Voice[] }) {
  // Voices that stand in the same place are drawn one above the other.
  const rows: number[] = [];
  const order = seats.map((_, i) => i).sort((a, b) => (stances[a] ?? 50) - (stances[b] ?? 50));
  const ends: number[] = [];
  for (const i of order) {
    const at = stances[i] ?? 50;
    let row = ends.findIndex((e) => at - e >= 12);
    if (row < 0) row = ends.length;
    ends[row] = at;
    rows[i] = row;
  }
  const height = Math.max(1, ends.length) * 34;
  return (
    <div role="img" aria-label={`${seats.map((s, i) => `${seatModel(s) || AGENT_NAME[s.agent]} at ${stances[i] ?? 50}`).join(", ")}, from 0, ${poles[0]}, to 100, ${poles[1]}`}>
      <div className="stance relative mx-4" style={{ height: height + 8 }}>
        <span aria-hidden className="absolute inset-x-[-16px] bottom-0 h-px bg-[linear-gradient(90deg,rgb(255_255_255/0.28),rgb(255_255_255/0.08)_50%,rgb(255_255_255/0.28))]" />
        {seats.map((s, i) => (
          <span key={i} aria-hidden className={cx("stance-seat absolute bottom-0 left-0", answers[i]?.status === "failed" && "opacity-40")} style={{ "--x": stances[i] ?? 50, "--y": `${-(rows[i] ?? 0) * 34 - 6}px` } as CSSProperties}>
            <SeatTile seat={s} className="h-[30px] w-[30px] rounded-[9px]" />
          </span>
        ))}
      </div>
      <div aria-hidden className="flex justify-between gap-4 pt-2 text-[12.5px] text-silk-2">
        <span>{poles[0]}</span>
        <span className="text-right">{poles[1]}</span>
      </div>
    </div>
  );
}

export function CouncilRoom({ room, running, agent, busy, onCarryOut }: { room: Room; running: boolean; agent: AgentId; busy: boolean; onCarryOut?: () => void }) {
  const rounds = room.rounds ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  const now = useNow(running);
  const voices = (room.seats ?? []).slice(1);
  const at = Math.min(picked ?? rounds.length - 1, rounds.length - 1);
  const round = rounds[at];
  const v = room.verdict;
  if (!round) return null;
  // Until this round is judged, they stand where the last one left them.
  const ruling = round.ruling ?? rounds[at - 1]?.ruling;
  const latest = [...rounds].reverse().find((r) => r.ruling)?.ruling;
  const name = (seat: number) => seatModel(voices[seat - 1]) || AGENT_NAME[voices[seat - 1]?.agent ?? "claude"];
  const chair = AGENT_NAME[room.seats?.[0]?.agent ?? "claude"];
  const thinking = round.answers.filter((a) => a.status === "running").length;
  const stage = !running ? "" : room.phase === "judging" ? `${chair} is weighing round ${rounds.length}` : room.phase === "verdict" ? `${chair} is writing the decision` : thinking ? `${thinking} still ${rounds.length === 1 ? "thinking" : "answering"}` : "";
  return (
    <section aria-label="The council" className="flex flex-col gap-5">
      <div className="plate flex flex-col gap-4 rounded-[18px] p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="tablist" aria-label="Rounds" className="flex gap-1">
            {rounds.map((r, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === at} onClick={() => setPicked(i === rounds.length - 1 ? null : i)} className={cx("min-h-8 rounded-full px-3 text-[12.5px] transition-colors", i === at ? "bg-white/[0.12] text-silk" : "text-silk-3 hover:text-silk")}>
                Round {i + 1}
              </button>
            ))}
          </div>
          {ruling && (
            <span className="ml-auto text-[13px] text-silk-2">
              <span className={cx("text-[17px] font-medium", (round.ruling ?? latest)!.agreement >= 80 ? "text-go" : "text-silk")}>{(round.ruling ?? ruling).agreement}%</span> agree
            </span>
          )}
        </div>
        {ruling ? <StanceLine seats={voices} poles={ruling.poles} stances={ruling.stances ?? []} answers={round.answers} /> : null}
        {stage && (
          <p role="status" className="flex items-center gap-2 text-[13.5px] text-dawn">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> {stage}
          </p>
        )}
        {round.ruling?.note && <p className="text-[14px] text-silk-2">{round.ruling.note}</p>}
        {round.ruling && round.ruling.open?.length > 0 && (
          <ul className="flex flex-col gap-1 text-[13px] text-silk-3">
            {round.ruling.open.map((o, i) => (
              <li key={i}>
                <span className={o.blocking ? "text-warn" : undefined}>{o.blocking ? "Must settle" : "Small difference"}</span>: {o.topic}
              </li>
            ))}
          </ul>
        )}
        <ul className="flex flex-col border-t border-rule pt-4">
        {round.answers.map((a, i) => (
          <li key={`${at}-${i}`} className="take-in flex gap-3.5 border-t border-rule py-4 first:border-0 first:pt-0" style={{ animationDelay: `${i * 40}ms` }}>
            <SeatTile seat={voices[i]} live={a.status === "running"} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] text-silk-3">
                <span style={{ color: CAP[voices[i]?.agent ?? "claude"] }}>{name(i + 1)}</span>
                {voices[i]?.role && <span>{voices[i].role}</span>}
                {a.status === "running" ? <span>{span(a.startedAt, undefined, now)}</span> : null}
                {typeof a.confidence === "number" && <span>{Math.round(a.confidence * 100)}% sure</span>}
                {a.changed && at > 0 && <span className="text-dawn">changed its mind</span>}
              </p>
              {a.status === "running" && <p className="shimmer pt-1 text-[14.5px]">{at === 0 ? "Making up its mind…" : "Reading the others…"}</p>}
              {a.status === "failed" && <p className="pt-1 text-[13.5px] text-clip">Sat this round out. {a.error}</p>}
              {a.position && <p className="pt-1 text-[15.5px] leading-relaxed">{a.position}</p>}
              {a.text && <p className="pt-1.5 text-[14px] leading-relaxed whitespace-pre-wrap text-silk-2">{a.text}</p>}
              {(a.challenges ?? []).map((c, n) => (
                <p key={n} className="mt-2 text-[13.5px] leading-relaxed text-silk-2">
                  <span className="text-silk-3">To </span>
                  <span style={{ color: CAP[voices[c.seat - 1]?.agent ?? "claude"] }}>{name(c.seat)}</span>
                  <span className="text-silk-3">, on "{c.claim}": </span>
                  {c.why}
                </p>
              ))}
            </div>
          </li>
        ))}
        </ul>
      </div>

      {/* The decision comes last: it's where the argument, and the chat, has got to. */}
      {v && (
        <div className="verdict glass-quiet flex flex-col gap-3.5 rounded-[22px] p-5 sm:p-6">
          <p className="flex items-center gap-2 text-[13px] text-dawn">
            <Gavel className="h-4 w-4" aria-hidden />
            {v.agreed ? `They agreed in ${rounds.length} ${rounds.length === 1 ? "round" : "rounds"}` : "They didn't fully agree, so the chair decided"}
            {typeof v.confidence === "number" && <span className="text-silk-3">{Math.round(v.confidence * 100)}% sure</span>}
          </p>
          <p className="display text-[clamp(24px,4vw,32px)] text-balance">{v.decision}</p>
          {v.why && <div className="prose-take text-silk-2" dangerouslySetInnerHTML={{ __html: renderMarkdown(v.why) }} />}
          {v.next?.length > 0 && (
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-[14.5px] marker:text-silk-3">
              {v.next.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ol>
          )}
          {v.dissent?.length > 0 && (
            <div className="border-t border-rule pt-3 text-[13.5px] text-silk-2">
              <p className="text-silk-3">Still disputed</p>
              {v.dissent.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
          )}
          {onCarryOut && (
            <Button size="sm" tone="primary" className="self-start" disabled={busy} onClick={onCarryOut}>
              Have {AGENT_NAME[agent]} do it
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
