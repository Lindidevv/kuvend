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
