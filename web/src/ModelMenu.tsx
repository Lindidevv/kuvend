import { Check, ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AGENT_NAME, type AgentId } from "./api";
import { PROVIDER_NAME, ProviderLogo, providerOf } from "./marks";
import { cx } from "./ui";

const FREE = /[-:]free$/i; // OpenCode's free models
const short = (m: string) => m.replace(/^opencode\//, "");

// Which model an agent uses, each with its maker's logo. The list floats above the composer (in a portal,
// so the sideways-scrolling control row on a phone can't clip it).
export function ModelMenu({ agent, value, suggestions, onPick }: { agent: AgentId; value: string; suggestions: string[]; onPick: (model: string) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const models = [...new Set([...(value ? [value] : []), ...suggestions])];
  const current = providerOf(value, agent);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      const width = Math.min(320, innerWidth - 16);
      setAt({ left: Math.max(8, Math.min(r.left, innerWidth - width - 8)), bottom: innerHeight - r.top + 8 });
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

  const pick = (m: string) => {
    if (m !== value) onPick(m);
    setOpen(false);
    setTyped("");
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model for ${AGENT_NAME[agent]}: ${value || "default"}`}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-8 max-w-[44vw] shrink-0 items-center gap-1.5 rounded-full bg-black/25 pr-2 pl-2.5 text-[12px] text-silk-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] transition-colors hover:text-silk sm:max-w-[200px]"
      >
        <ProviderLogo provider={current} className="h-3.5 w-3.5 text-silk" />
        <span className="truncate font-mono">{value ? short(value) : "default"}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-silk-3" aria-hidden />
      </button>
      {open &&
        at &&
        createPortal(
          <div ref={panel} className="glass take-in fixed z-50 w-[min(320px,calc(100vw-16px))] origin-bottom-left rounded-[18px] bg-[rgb(12_14_20/0.82)] p-1.5" style={{ left: at.left, bottom: at.bottom }}>
            <p className="silk px-2.5 pt-1.5 pb-1">{AGENT_NAME[agent]} model</p>
            <ul role="listbox" aria-label={`Model for ${AGENT_NAME[agent]}`} className="max-h-[min(320px,50dvh)] overflow-y-auto">
              {["", ...models].map((m) => {
                const p = providerOf(m, agent);
                return (
                  <li key={m || "default"} role="option" aria-selected={m === value}>
                    <button type="button" onClick={() => pick(m)} className="flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07]">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-white/[0.06] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
                        <ProviderLogo provider={p} className="h-4 w-4 text-silk" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[12.5px] text-silk">{m ? short(m).replace(FREE, "") : "Default"}</span>
                        <span className="block truncate text-[11.5px] text-silk-3">{m ? PROVIDER_NAME[p] : `Whatever ${AGENT_NAME[agent]} picks`}</span>
                      </span>
                      {FREE.test(m) && <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] text-silk-2">free</span>}
                      {m === value && <Check className="h-4 w-4 shrink-0 text-dawn" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <form
              className="mt-1 flex gap-1.5 border-t border-rule p-1 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed.trim()) pick(typed.trim());
              }}
            >
              <label htmlFor={`model-${agent}`} className="sr-only">
                Another model
              </label>
              <input id={`model-${agent}`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="another model id" className="min-h-9 min-w-0 flex-1 rounded-[10px] bg-black/25 px-2.5 font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-silk-3 focus:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]" />
              <button type="submit" disabled={!typed.trim()} className={cx("rounded-[10px] px-3 text-[12.5px] transition-colors", typed.trim() ? "bg-white/[0.12] text-silk hover:bg-white/[0.18]" : "text-silk-3")}>
                Use
              </button>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
