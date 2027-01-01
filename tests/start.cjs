"use strict";
// Not a test: what a hub writes into start-page.json, for the tests of start-page. FACTS is what `startfacts.cjs` prints when it read everything. `form(more)` is the whole file,
// with a question in each group; `question(id, group, more)` is one of them, and `level(lang, more)` the one of the level, whose options are the same in every start. Each text ends in a word of its own, so that a page is searched for each.
const FACTS = { form: 1, at: "2026-12-31T08:05:00.000Z",
  account: { ok: true, login: "alex", right: "write" },
  agents: { ok: true, claude: { installed: true, signedIn: true }, codex: { installed: true, signedIn: false } },
  startBranch: { ok: true, name: "main", exists: true },
  head: { ok: true, sha: "a1b2c3d4e5", short: "a1b2c3d", subject: "Send mail later (#38)", pr: 38, at: "2026-12-31T07:53:00.000Z" },
  folder: { ok: true, branch: "feat/night", tracked: 2, untracked: 1, unpushed: 4 },
  ci: { ok: true, required: ["test", "lint"], workflows: ["ci.yml"], lastRun: { name: "ci", conclusion: "success", at: "2026-12-31T07:55:00Z" } },
  pullRequests: { ok: true, count: 2, cut: false, limit: 50, list: [{ number: 41, title: "One", author: "sam", branch: "one", files: [], filesCut: false }] },
  vera: { ok: true, version: "0.1.22", channel: "canary", newer: null } };
const question = (id, group, more) => ({ id, group, name: `name-${id}`, ask: `ask-${id}?`, text: `text-${id}`, cells: [{ name: `cell-${id}`, text: `fact-${id}`, mark: "none" }, { name: "Later", text: `later-${id}` }],
  options: ["This", "That"].map(name => ({ name: `${name} ${id}`, text: `${name.toLowerCase()}-${id}` })), recommend: `That ${id}`, why: `why-${id}`, words: true, bulk: true, ...more });
const LEVELS = { en: ["Very low", "Low", "Medium", "High"], ko: ["매우 낮음", "낮음", "중간", "높음"] };
const level = (lang, more, names = LEVELS[lang] || LEVELS.en) => question("level", "settings", { options: names.map((name, i) => ({ level: ["very-low", "low", "medium", "high"][i], name })), recommend: names[1], words: false, bulk: false, ...more });
const form = more => ({ lang: "en", runtime: "orca", repo: "acme/app", title: "Night mode", lead: "lead1", facts: FACTS, made: [{ title: "made1", text: "made2" }], notMade: [{ title: "not1", text: "not2" }], touches: [{ title: "touch1", text: "touch2" }],
  questions: [level(more?.lang), question("merge", "settings", { bulk: false }), question("built", "made"), question("default", "yours"), question("days", "rest", { cells: [] })], ...more });
module.exports = { FACTS, LEVELS, question, level, form };
