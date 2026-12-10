import { Check, ChevronDown, Search } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AGENT_NAME, api, onPhone, type AgentId } from "./api";
import { PROVIDER_NAME, ProviderLogo, providerOf } from "./marks";
import { cx } from "./ui";

const FREE = /[-:]free$/i; // OpenCode's free models
export const shortModel = (m: string) => m.replace(/^opencode\//, "");

export type ModelLists = Partial<Record<AgentId, string[]>>;
type Settings = { models?: Partial<Record<AgentId, string>>; council?: string | null; suggestions?: ModelLists };

// Every model each agent can run here, and the one each uses when nothing else is said.
export function useModels(onError?: (message: string) => void) {
  const [chosen, setChosen] = useState<Partial<Record<AgentId, string>>>({});
  const [lists, setLists] = useState<ModelLists>({});
  const [council, setCouncil] = useState<string | null>(null);
  const fail = useRef(onError);
  fail.current = onError;
  useEffect(() => {
    api<Settings>("/api/settings")
      .then((s) => {
        setChosen(s?.models ?? {});
        setLists(s?.suggestions ?? {});
        setCouncil(s?.council ?? null);
      })
      .catch(() => {});
  }, []);
  const save = useCallback((agent: AgentId, model: string) => {
    api<Settings>("/api/settings", { body: { models: { [agent]: model.trim() } } })
      .then((s) => setChosen(s?.models ?? {}))
      .catch((e) => fail.current?.(e instanceof Error ? e.message : String(e)));
  }, []);
  return { chosen, lists, council, save };
}

type Props = {
  agent: AgentId;
  value: string;
  lists: ModelLists;
  agents?: AgentId[]; // whose models to offer; more than one shows a heading for each
  onPick: (agent: AgentId, model: string) => void;
  label?: string;
  trigger?: ReactNode; // what the button shows, instead of the model's name
  header?: (close: () => void) => ReactNode;
};

// Any model of any agent, each with its maker's logo, found by typing a name or a maker. The list floats
// by the composer (in a portal, so the sideways-scrolling control row on a phone can't clip it).
export function ModelMenu({ agent, value, lists, agents = [agent], onPick, label, trigger, header }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; max: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const typed = q.trim();
  const needles = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = !open
    ? []
    : agents.map((a) => {
        const all = [...new Set([...(a === agent && value ? [value] : []), ...(lists[a] ?? [])])];
        const hit = (m: string) => {
          const text = `${m} ${PROVIDER_NAME[providerOf(m, a)]} ${AGENT_NAME[a]}`.toLowerCase();
          return needles.every((w) => text.includes(w));
        };
        return { agent: a, models: [...(needles.length ? [] : [""]), ...all.filter(hit)] };
      });
  const none = groups.every((g) => !g.models.length);
  const known = groups.some((g) => g.models.some((m) => m === typed || shortModel(m) === typed));

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      const width = Math.min(340, innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, innerWidth - width - 8));
      const above = r.top - 16;
      const below = innerHeight - r.bottom - 16;
      setAt(above >= 300 || above >= below ? { left, bottom: innerHeight - r.top + 8, max: Math.min(460, above) } : { left, top: r.bottom + 8, max: Math.min(460, below) });
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), button.current?.focus());
    addEventListener("pointerdown", off);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("pointerdown", off);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setQ("");
  };
  const pick = (a: AgentId, m: string) => {
    if (a !== agent || m !== value) onPick(a, m);
    close();
    button.current?.focus();
  };
  // Up and down walk the list, from the search box too.
  const walk = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(panel.current?.querySelectorAll<HTMLButtonElement>("[data-model]") ?? [])];
    if (!rows.length) return;
    e.preventDefault();
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[e.key === "ArrowDown" ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1)]?.focus();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label ?? `Model for ${AGENT_NAME[agent]}: ${value || "default"}`}
        onClick={() => (open ? close() : setOpen(true))}
        className={trigger ? "shrink-0 rounded-[14px] text-left transition-transform active:scale-[0.98]" : "flex min-h-8 max-w-[44vw] shrink-0 items-center gap-1.5 rounded-full bg-black/25 pr-2 pl-2.5 text-[12px] text-silk-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] transition-colors hover:text-silk sm:max-w-[200px]"}
      >
        {trigger ?? (
          <>
            <ProviderLogo provider={providerOf(value, agent)} className="h-3.5 w-3.5 text-silk" />
            <span className="truncate font-mono">{value ? shortModel(value) : "default"}</span>
            <ChevronDown className="h-3 w-3 shrink-0 text-silk-3" aria-hidden />
          </>
        )}
      </button>
      {open &&
        at &&
        createPortal(
          <div ref={panel} role="dialog" aria-label={label ?? `Model for ${AGENT_NAME[agent]}`} onKeyDown={walk} className={cx("glass take-in fixed z-50 flex w-[min(340px,calc(100vw-16px))] flex-col rounded-[18px] bg-[rgb(12_14_20/0.88)] p-1.5", at.top === undefined ? "origin-bottom-left" : "origin-top-left")} style={{ left: at.left, top: at.top, bottom: at.bottom, maxHeight: at.max }}>
            {header?.(close)}
            <form
              className="flex shrink-0 items-center gap-2 rounded-[12px] bg-black/25 px-2.5 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] focus-within:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]"
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation(); // the portal still bubbles to the composer's form in React
                const first = groups.find((g) => g.models.length);
                if (typed && first) pick(first.agent, first.models[0]);
                else if (typed && !/\s/.test(typed)) pick(agent, typed);
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-silk-3" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!onPhone} aria-label="Find a model" placeholder="Find a model or its maker" spellCheck={false} autoCapitalize="off" className="min-h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-silk-3" />
            </form>
            <div className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {groups.map((g) =>
                g.models.length === 0 ? null : (
                  <section key={g.agent} aria-label={AGENT_NAME[g.agent]}>
                    {agents.length > 1 && <h3 className="silk px-2.5 pt-2 pb-1">{AGENT_NAME[g.agent]}</h3>}
                    <ul>
                      {g.models.map((m) => {
                        const p = providerOf(m, g.agent);
                        const on = g.agent === agent && m === value;
                        return (
                          <li key={m || "default"} className="[contain-intrinsic-size:auto_52px] [content-visibility:auto]">
                            <button type="button" data-model aria-pressed={on} onClick={() => pick(g.agent, m)} className="flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07] focus-visible:bg-white/[0.07] focus-visible:outline-offset-[-2px]">
                              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-white/[0.06] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
                                <ProviderLogo provider={p} className="h-4 w-4 text-silk" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-mono text-[12.5px] text-silk">{m ? shortModel(m).replace(FREE, "") : "Default"}</span>
                                <span className="block truncate text-[11.5px] text-silk-3">{m ? PROVIDER_NAME[p] : `Whatever ${AGENT_NAME[g.agent]} picks`}</span>
                              </span>
                              {FREE.test(m) && <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] text-silk-2">free</span>}
                              {on && <Check className="h-4 w-4 shrink-0 text-dawn" aria-hidden />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ),
              )}
              {/* A model too new for the list still works by its id. */}
              {typed && !known && !/\s/.test(typed) && (
                <button type="button" data-model onClick={() => pick(agent, typed)} className="flex w-full items-center gap-2 rounded-[12px] px-2.5 py-2.5 text-left text-[13px] text-silk-2 hover:bg-white/[0.07]">
                  Use <span className="truncate font-mono text-[12.5px] text-silk">{typed}</span>
                  <span className="shrink-0">with {AGENT_NAME[agent]}</span>
                </button>
              )}
              {none && /\s/.test(typed) && <p className="px-2.5 py-3 text-[13px] text-silk-3">No model matches "{typed}".</p>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
