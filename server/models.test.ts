import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.KUVEND_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "kuvend-home-"));
process.env.CODEX_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "kuvend-codex-"));
const { readSettings, saveSettings } = await import("./store.js");
const { modelSuggestions, opencodeModels } = await import("./agents.js");
const { hourOf, holdUntil, greetingAt } = await import("../web/src/clock.js");

test("the model you pick is remembered for every agent, whoever makes it", () => {
  saveSettings({ models: { opencode: "opencode/deepseek-v4.1-flash-free" } });
  assert.equal(readSettings().models.opencode, "opencode/deepseek-v4.1-flash-free");
  saveSettings({ models: { opencode: "openrouter/~openai/gpt-sol-latest", claude: "claude-opus-5-5[1m]" } });
  assert.deepEqual(readSettings().models, { opencode: "openrouter/~openai/gpt-sol-latest", claude: "claude-opus-5-5[1m]" });
  saveSettings({ models: { claude: "" } });
  assert.equal(readSettings().models.claude, undefined, "an empty choice goes back to the CLI's default");
  saveSettings({ models: { claude: "--dangerous" } });
  assert.equal(readSettings().models.claude, undefined, "a model can't be a command-line flag");
});

test("every model the Codex account can use is offered, not just the first few", async () => {
  const models = Array.from({ length: 20 }, (_, i) => ({ slug: `gpt-${i}`, visibility: i === 3 ? "hide" : "list" }));
  fs.writeFileSync(path.join(process.env.CODEX_HOME!, "models_cache.json"), JSON.stringify({ models }));
  const { codex } = await modelSuggestions();
  assert.equal(codex.length, 19);
  assert.ok(!codex.includes("gpt-3"));
  assert.deepEqual(opencodeModels("openrouter/~openai/gpt-sol-latest\nopencode/x-free\n"), ["opencode/x-free", "openrouter/~openai/gpt-sol-latest"]);
});

// 0 morning, 1 afternoon, 2 evening, 3 night. Times are local: the sun sets about 16:30 in December and
// about 19:30 (20:30 on summer time) in June at Kuvend's latitude.
test("the painting follows the real day, so a winter 17:30 is dusk and a summer one is still afternoon", () => {
  const winter = (h: number, m = 0) => hourOf(new Date(2026, 11, 10, h, m));
  const summer = (h: number, m = 0) => hourOf(new Date(2026, 5, 21, h, m));
  assert.ok(winter(10) < 0.5, "morning");
  assert.ok(winter(14) >= 0.7 && winter(14) <= 1.4, "afternoon");
  assert.ok(winter(17, 30) >= 2, "dark already");
  assert.ok(summer(17, 30) <= 1.4, "still light");
  for (const at of [winter, summer]) assert.equal(at(1), 3, "night");
  assert.equal(winter(23, 30), 3);
});

test("an hour you pick by hand holds for a few hours, then the sky follows the clock again", () => {
  const now = new Date(2026, 11, 10, 14, 0).getTime();
  const until = holdUntil(now);
  assert.ok(until > now + 60 * 60_000 && until <= now + 6 * 60 * 60_000);
});

test("the greeting goes by the clock", () => {
  const g = (h: number) => greetingAt(new Date(2026, 11, 10, h));
  assert.deepEqual([g(2), g(6), g(13), g(18), g(23)], ["night", "morning", "afternoon", "evening", "night"]);
});
