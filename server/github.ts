import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git } from "./git.js";
import { killTree, run, start } from "./proc.js";
import { recentProjects, rememberProject } from "./store.js";

// Work in a GitHub repo instead of a folder: list your repos through the GitHub CLI (its own login, never
// Kuvend's), and open one by reusing a clone this computer already has or cloning it once.

export type Repo = { slug: string; description: string; private: boolean; fork: boolean; archived: boolean; language: string | null; pushedAt: string; local: string | null };

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

// "owner/name", a github.com web address or an ssh remote, as owner/name; anything else is null.
export function parseRepo(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().replace(/\/+$/, "").replace(/\.git$/i, "");
  const m = s.match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com[/:]|git@github\.com:|ssh:\/\/git@github\.com\/)?([^/\s:]+)\/([^/\s]+)$/i);
  if (!m) return null;
  const [, owner, name] = m;
  if (!OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") return null;
  return `${owner}/${name}`;
}

export const reposRoot = () => process.env.KUVEND_REPOS ?? path.join(os.homedir(), "projects", "github");
// Tests point this at a folder of bare repos; real use clones from github.com.
const cloneBase = () => process.env.KUVEND_GITHUB_URL ?? "https://github.com";
// "none" means no GitHub CLI; a script path stands in for it.
const ghOff = () => process.env.KUVEND_GH === "none";
const ghCmd = (args: string[]): [string, string[]] => (process.env.KUVEND_GH ? [process.execPath, [process.env.KUVEND_GH, ...args]] : ["gh", args]);
const gh = (args: string[], opts: Parameters<typeof run>[2] = {}) => run(...ghCmd(args), opts);

// The GitHub repo a folder's origin points at, if any.
export async function remoteSlug(dir: string): Promise<string | null> {
  const r = await git(dir, ["remote", "get-url", "origin"]);
  return r.ok ? parseRepo(r.out.trim()) : null;
}

// Folders on this computer that are already clones, by repo (lowercase, GitHub names ignore case).
async function localClones(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const root = reposRoot();
  const candidates: [string, string | null][] = recentProjects().map((d) => [d, null]);
  try {
    // Kuvend's own clones live at <root>/<owner>/<name>, so the folder names the repo.
    for (const owner of fs.readdirSync(root)) for (const name of fs.readdirSync(path.join(root, owner))) candidates.push([path.join(root, owner, name), parseRepo(`${owner}/${name}`)]);
  } catch {
    /* nothing cloned yet */
  }
  await Promise.all(
    candidates.map(async ([dir, named]) => {
      const slug = (await remoteSlug(dir).catch(() => null)) ?? named;
      if (slug && !found.has(slug.toLowerCase())) found.set(slug.toLowerCase(), dir);
    }),
  );
  return found;
}

// A clone of this repo, by exact owner/name, else by name alone when exactly one clone has it (an account
// renamed on GitHub leaves old clones pointing at the old owner).
function findLocal(local: Map<string, string>, slug: string): string | null {
  const exact = local.get(slug.toLowerCase());
  if (exact) return exact;
  const name = slug.split("/")[1].toLowerCase();
  const byName = [...local.entries()].filter(([k]) => k.split("/")[1] === name);
  return byName.length === 1 ? byName[0][1] : null;
}

let cache: { at: number; value: { signedIn: boolean; why?: string; repos: Repo[] } } | null = null;

export async function listRepos(fresh = false) {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.value;
  const local = await localClones();
  let value: { signedIn: boolean; why?: string; repos: Repo[] };
  if (ghOff()) value = { signedIn: false, why: "missing", repos: [] };
  else {
    // Every repo you own, collaborate on or reach through an org, most recently pushed first.
    const r = await gh(["api", "user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member"], { timeoutMs: 30_000 });
    if (!r.ok) value = { signedIn: false, why: /not found|ENOENT|not recognized/i.test(r.err) ? "missing" : "signed-out", repos: [] };
    else {
      let rows: Record<string, unknown>[] = [];
      try {
        const v = JSON.parse(r.out);
        rows = Array.isArray(v) ? v : [];
      } catch {
        /* empty list */
      }
      const repos = rows
        .map((x): Repo | null => {
          const slug = parseRepo(x?.full_name);
          if (!slug) return null;
          return {
            slug,
            description: typeof x?.description === "string" ? x.description : "",
            private: x?.private === true,
            fork: x?.fork === true,
            archived: x?.archived === true,
            language: typeof x?.language === "string" ? x.language : null,
            pushedAt: typeof x?.pushed_at === "string" ? x.pushed_at : "",
            local: findLocal(local, slug),
          };
        })
        .filter((x): x is Repo => !!x);
      value = { signedIn: true, repos };
    }
  }
  cache = { at: Date.now(), value };
  return value;
}

// Signing in happens on github.com: gh gives a one-time code, you type it there, and gh keeps the login.
// Kuvend only passes the code to your screen, so it never sees a password or a token.
export type Login = { state: "idle" | "done" } | { state: "waiting"; code: string; url: string } | { state: "failed"; error: string };
let signIn: Login = { state: "idle" };
let starting: Promise<Login> | null = null;
export const loginState = () => signIn;

export function login(): Promise<Login> {
  if (signIn.state === "waiting") return Promise.resolve(signIn);
  return (starting ??= beginLogin().finally(() => (starting = null)));
}

function beginLogin(): Promise<Login> {
  return new Promise((resolve) => {
    const settle = (v: Login) => {
      signIn = v;
      resolve(v);
    };
    if (ghOff()) return settle({ state: "failed", error: "The GitHub CLI isn't installed on this computer." });
    // GH_BROWSER: the page shows the link itself, so nothing pops up on a computer you may not be sitting at.
    const child = start(...ghCmd(["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"]), { env: { ...process.env, GH_BROWSER: "echo" }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => killTree(child), 15 * 60_000); // GitHub's codes last 15 minutes
    const read = (d: Buffer) => {
      out += d.toString("utf8");
      const code = out.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0];
      const url = out.match(/https:\/\/github\.com\/login\/device\b/)?.[0];
      if (code && url && signIn.state !== "waiting") settle({ state: "waiting", code, url });
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.on("error", (e) => (clearTimeout(timer), settle({ state: "failed", error: /ENOENT/.test(String(e)) ? "The GitHub CLI isn't installed on this computer." : String(e) })));
    child.on("close", async (code) => {
      clearTimeout(timer);
      if (code !== 0) return settle({ state: "failed", error: signIn.state === "waiting" ? "The code ran out or was refused. Get a new one and try again." : out.trim().split("\n").pop()?.slice(0, 300) || "GitHub sign-in didn't start." });
      await gh(["auth", "setup-git"], { timeoutMs: 15_000 }); // so git itself can clone and push private repos
      cache = null;
      settle({ state: "done" });
    });
  });
}

// The folder to work in for a repo: a clone this computer already has, or a fresh one under reposRoot().
export async function openRepo(input: unknown): Promise<{ dir: string; cloned: boolean }> {
  const slug = parseRepo(input);
  if (!slug) throw new Error("That isn't a GitHub repo. Use owner/name or its github.com address.");
  const have = findLocal(await localClones(), slug);
  if (have) {
    rememberProject(have);
    return { dir: have, cloned: false };
  }
  const [owner, name] = slug.split("/");
  let dir = path.join(reposRoot(), owner, name);
  for (let n = 2; fs.existsSync(dir); n++) dir = path.join(reposRoot(), owner, `${name}-${n}`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  // Blobless: the whole history, file contents fetched as they're needed. Small and quick, and git works as usual.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  let r = ghOff() ? { ok: false, out: "", err: "" } : await gh(["repo", "clone", slug, dir, "--", "--filter=blob:none"], { env, timeoutMs: 600_000 });
  if (!r.ok) {
    fs.rmSync(dir, { recursive: true, force: true });
    r = await run("git", ["clone", "--filter=blob:none", `${cloneBase()}/${slug}.git`, dir], { env, timeoutMs: 600_000 });
  }
  if (!r.ok) {
    fs.rmSync(dir, { recursive: true, force: true });
    const why = r.err.trim().split("\n").pop() ?? "";
    throw new Error(/not found|could not read|authentication|denied/i.test(why) ? `Couldn't reach ${slug}. If it's private, sign in to GitHub first (the repo list has a button for it).` : `Cloning ${slug} failed. ${why}`.trim());
  }
  cache = null;
  rememberProject(dir);
  return { dir, cloned: true };
}
