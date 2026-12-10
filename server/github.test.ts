import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
process.env.KUVEND_HOME = tmp("kuvend-home-gh-");
process.env.KUVEND_REPOS = tmp("kuvend-repos-");
process.env.KUVEND_GH = "none"; // no GitHub CLI: clone over plain git
const base = tmp("kuvend-github-");
process.env.KUVEND_GITHUB_URL = "file://" + base.replace(/\\/g, "/");
const github = await import("./github.js");
const { recentProjects } = await import("./store.js");

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString();

test("repo addresses read as owner/name, anything else is refused", () => {
  for (const ok of ["Lind-hack/kuvend", "https://github.com/Lind-hack/kuvend", "https://github.com/Lind-hack/kuvend.git", "git@github.com:Lind-hack/kuvend.git", "github.com/Lind-hack/kuvend/"]) assert.equal(github.parseRepo(ok), "Lind-hack/kuvend", ok);
  for (const bad of ["", "kuvend", "a/b/c", "../etc", "owner/..", "https://gitlab.com/a/b", "-bad/x", "owner/na me", 42]) assert.equal(github.parseRepo(bad), null, String(bad));
});

test("opening a repo clones it once, then reuses the clone", async () => {
  // A "GitHub" repo with one commit, served from a bare repo on disk.
  const work = tmp("kuvend-gh-work-");
  sh(work, "init", "-q");
  fs.writeFileSync(path.join(work, "README.md"), "hello");
  sh(work, "add", "-A");
  sh(work, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "first");
  fs.mkdirSync(path.join(base, "acme"), { recursive: true });
  sh(base, "clone", "-q", "--bare", work, path.join(base, "acme", "site.git"));

  const first = await github.openRepo("https://github.com/acme/site");
  assert.equal(first.cloned, true);
  assert.equal(first.dir, path.join(process.env.KUVEND_REPOS!, "acme", "site"));
  assert.equal(fs.readFileSync(path.join(first.dir, "README.md"), "utf8"), "hello");
  assert.equal(recentProjects()[0], first.dir, "shows up in recent projects");

  const again = await github.openRepo("acme/site");
  assert.deepEqual(again, { dir: first.dir, cloned: false }, "the clone is reused, not cloned twice");

  await assert.rejects(github.openRepo("acme/missing"), /Couldn't reach acme\/missing|failed/);
  assert.equal(fs.existsSync(path.join(process.env.KUVEND_REPOS!, "acme", "missing")), false, "a failed clone leaves nothing behind");
});

test("a clone left on an old owner's address still counts as this repo", async () => {
  const old = tmp("kuvend-gh-old-");
  sh(old, "init", "-q");
  sh(old, "remote", "add", "origin", "git@github.com:old-name/tool.git");
  const { rememberProject } = await import("./store.js");
  rememberProject(old);
  assert.deepEqual(await github.openRepo("new-name/tool"), { dir: old, cloned: false });
});

test("signing in to GitHub shows the one-time code, and your repos once GitHub says yes", async () => {
  const dir = tmp("kuvend-fake-gh-");
  const approved = path.join(dir, "approved");
  const setup = path.join(dir, "setup");
  fs.writeFileSync(
    path.join(dir, "gh.mjs"),
    `import fs from "node:fs"; const a = process.argv.slice(2).join(" ");
    const ok = () => fs.existsSync(${JSON.stringify(approved)});
    if (a.startsWith("auth login")) {
      console.error("! First copy your one-time code: AB12-CD34\\nOpen this URL to continue in your web browser: https://github.com/login/device");
      const t = setInterval(() => ok() && (clearInterval(t), process.exit(0)), 30);
    } else if (a === "auth setup-git") fs.writeFileSync(${JSON.stringify(setup)}, "");
    else if (a.startsWith("api user/repos")) { if (!ok()) { console.error("not logged in"); process.exit(1); } console.log(JSON.stringify([{ full_name: "acme/secret", private: true }])); }`,
  );
  process.env.KUVEND_GH = path.join(dir, "gh.mjs");
  try {
    assert.deepEqual(await github.listRepos(true), { signedIn: false, why: "signed-out", repos: [] });
    const first = await github.login();
    assert.deepEqual(first, { state: "waiting", code: "AB12-CD34", url: "https://github.com/login/device" });
    assert.deepEqual(await github.login(), first, "pressing it twice keeps the same code");
    fs.writeFileSync(approved, "");
    for (let i = 0; i < 100 && github.loginState().state === "waiting"; i++) await new Promise((r) => setTimeout(r, 30));
    assert.equal(github.loginState().state, "done");
    assert.ok(fs.existsSync(setup), "git can clone and push with it too");
    assert.deepEqual((await github.listRepos()).repos.map((r) => r.slug), ["acme/secret"], "the old signed-out list isn't kept");
  } finally {
    process.env.KUVEND_GH = "none";
  }
});
