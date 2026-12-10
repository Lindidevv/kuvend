import { Check, Copy, ExternalLink, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Button } from "./ui";

type Login = { state: "idle" | "done" } | { state: "waiting"; code: string; url: string } | { state: "failed"; error: string };

// GitHub shows a page where you type a one-time code; this gets the code, waits, and says when it's done.
// The login stays with the GitHub CLI on the computer Kuvend runs on. Nothing secret passes through here.
export function GithubSignIn({ machine, onDone }: { machine?: string; onDone: () => void }) {
  const [login, setLogin] = useState<Login>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const waiting = login.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const look = () =>
      api<Login>("/api/github/login")
        .then((l) => {
          setLogin(l);
          if (l.state === "done") done.current();
        })
        .catch(() => {});
    const t = setInterval(() => void look(), 2500);
    // Coming back from GitHub's page: look right away.
    const back = () => document.visibilityState === "visible" && void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [waiting]);

  async function begin() {
    setBusy(true);
    try {
      setLogin(await api<Login>("/api/github/login", { body: {} }));
    } catch (e) {
      setLogin({ state: "failed", error: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  }

  if (login.state === "waiting")
    return (
      <div className="flex flex-col gap-3 rounded-[14px] bg-black/25 p-3.5 text-[13px] text-silk-2">
        <p>Type this code on GitHub's page, and approve it there:</p>
        <button
          type="button"
          aria-label={`Copy the code ${login.code}`}
          onClick={() =>
            void navigator.clipboard
              ?.writeText(login.code)
              .then(() => setCopied(true))
              .catch(() => {})
          }
          className="flex items-center justify-between gap-3 rounded-[12px] bg-white/[0.06] px-4 py-2.5 text-silk transition-colors hover:bg-white/[0.1]"
        >
          <span className="font-mono text-[22px] tracking-[0.08em] select-all">{login.code}</span>
          {copied ? <Check className="h-4 w-4 text-go" aria-hidden /> : <Copy className="h-4 w-4 text-silk-3" aria-hidden />}
        </button>
        <a href={login.url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(180deg,#fff,#e9e4dc)] px-4 font-medium text-desk transition-transform active:scale-[0.98]">
          Open GitHub <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
        <p role="status" className="flex items-center gap-2 text-silk-3">
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> Waiting for GitHub. The code lasts 15 minutes.
        </p>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-2.5 p-2.5 text-[13px] text-silk-2">
      <p>Sign in to GitHub{machine ? ` on ${machine}` : ""} to see all your repos, private ones too.</p>
      <Button size="sm" tone="primary" disabled={busy} onClick={() => void begin()} icon={busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : undefined}>
        Sign in to GitHub
      </Button>
      {login.state === "failed" && <p className="text-clip">{login.error}</p>}
    </div>
  );
}
