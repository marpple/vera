"use strict";
// Not a test: what a hub writes into start-page.json, for the tests of start-page. FACTS is what `startfacts.cjs` prints when it read everything. `form(more)` is the whole file,
// with a question in each group; `question(id, group, more)` is one of them, and `level(lang, more)` the one of the level, whose options are the same in every start. Each text ends in a word of its own, so that a page is searched for each.
// `hub(t, root, data)` is a hub folder with that file and the copy's real server, and `open(h)` its page, to press and to read.
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm"), { spawnSync } = require("node:child_process");
const { draw } = require("./page.cjs"), { until, atEnd, wholeFetch } = require("./helpers.cjs"), ROOT = path.join(__dirname, "..");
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
const text = x => x.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").trim(), one = (html, re) => text((html.match(re) || ["", ""])[1]);

// The level's question as it is drawn: the level shown, what is said of it, of a change and by the button, [level, pieces of each colour, lit] of the ring, the cards with whose side is up and which tilt, and the names with what the keyboard and a screen reader get.
const dial = li => ({ at: one(li, /class="lg-n"><b>(.*?)<\/b>/), count: [...(li.match(/class="lg-n">([\s\S]*?)<\/div>/) || ["", ""])[1].matchAll(/<b>(\d)<\/b>/g)].map(m => Number(m[1])), says: one(li, /class="lg-s"><span>(.*?)<\/span>/), moves: one(li, /class="lg-h[^"]*"><span[^>]*>(.*?)<\/span>/), go: one(li, /class="lg-ok"[^>]*>(.*?)<\/button>/), stays: one(li, /class="lg-x">(.*?)<\/p>/),
  ring: [...li.matchAll(/<g class="lz([^"]*)"(?: data-lv="(\d)")?>([\s\S]*?)<\/g>/g)].map(([, look, k, inside]) => ({ k, look: look.trim(), pieces: (inside.match(/class="pc \w"/g) || []).map(c => c.at(-2)).join(""), field: inside.match(/points="(.*?)"/)?.[1].split(" ").map(p => p.split(",").map(Number)) })),
  cards: li.split(/(?=<div class="gc)/).slice(1).map(c => ({ up: / ag\b/.test(c.match(/class="([^"]*)"/)[1]) ? 1 : 0, tilts: / peek\b/.test(c.match(/class="([^"]*)"/)[1]), label: c.match(/aria-label="(.*?)"/)?.[1], sides: ["m", "a"].map(x => [...(c.match(new RegExp(`<span class="gc-f ${x}"[^>]*>([\\s\\S]*?)</small>`)) || ["", ""])[1].matchAll(/<(?:span class="gc-w"|b|small)>([^<]*)/g)].map(m => m[1])) })),
  names: [...li.matchAll(/<(button|span)( [^>]*class="lg-b[^>]*)>(.*?)<\/\1>/g)].map(([, tag, a, name]) => ({ tag, name: text(name), ...Object.fromEntries([...a.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => m.slice(1))) })) });

// The computer every start of these tests runs on: 20 GB of free memory and a home without another hub, since the page says what sets the number of workers. Two pages then differ by what was asked alone.
const COMPUTER = fs.mkdtempSync(path.join(os.tmpdir(), "start-computer-")); process.on("exit", () => fs.rmSync(COMPUTER, { recursive: true, force: true }));
fs.writeFileSync(path.join(COMPUTER, "vm_stat"), '#!/bin/sh\necho "(page size of 16384 bytes)\nPages free: 1310720.\nFile-backed pages: 0.\nPages purgeable: 0."\n', { mode: 0o755 });

// A hub folder at its start with those questions, and its server unless `serve` is false. env: what its scripts run with.
function hub(t, root, { serve = true, env: more, ...data } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-answer-"))), at = (...p) => path.join(dir, ...p), env = { ...process.env, HOME: COMPUTER, VERA_CYCLE_MS: "40", VERA_START_NOBODY_MS: "60000", ...more, PATH: COMPUTER + path.delimiter + (more?.PATH ?? process.env.PATH) };
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const run = (file, ...args) => spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", file), dir, ...args], { encoding: "utf8", env, timeout: 30000 }).stdout.trim();
  const write = now => { fs.writeFileSync(at("new"), JSON.stringify(form({ ...data, ...now }))); fs.renameSync(at("new"), at("start-page.json")); };
  const live = () => { try { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(at("start-page.js"), "utf8"), c); return JSON.parse(JSON.stringify(c.window.START_PAGE)); } catch { return null; } };
  write();
  if (serve) { atEnd(t, () => run("startserve.cjs", "--stop")); assert.match(run("startserve.cjs", "--start"), /^started/); }
  return { at, env, run, write, live, saved: () => fs.existsSync(at("answers")) ? fs.readdirSync(at("answers")) : [], list: () => JSON.parse(run("startserve.cjs", "--feedback")), ends: () => until("the server to end", () => live()?.ended) };
}

// The row of the tabs as a browser has it, for a page that writes it whole or one tab of it. writes: what was drawn anew, "all" or the place of a tab. stages(html): of each tab where it leads, its name and what stands small in it. rooms(html): what each tab keeps room for, in the order of its texts.
function strip() {
  return { writes: [], children: [], get innerHTML() { return this.children.map(c => `${c.open}${c.html}</li>`).join(""); },
    set innerHTML(all) { const { writes } = this; writes.push("all"); this.children = all.split("</li>").slice(0, -1).map((x, i) => { const [, open, html] = x.match(/^(<li[^>]*>)([\s\S]*)$/); return { open, html, get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; writes.push(i); } }; }); } };
}
const seen = x => x.replace(/<(a|span) class="was"[\s\S]*?<\/\1>/g, ""), rooms = html => html.split("</li>").slice(0, -1).map(x => [...new Set([...x.matchAll(/<(a|span)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(m => text(m[2])))].sort());
const stages = html => html.split("</li>").slice(0, -1).map(seen).map(x => [(x.match(/href="(.*?)"/) || ["", ""])[1], one(x, /<(?:a|span)[^>]*>([^<]*)/), one(x, /<small>(.*?)<\/small>/)]);

// The page as a browser has it, over the files of the folder as they are at each reading. live: changes what start-page.js says; wire(send): stands between the page and the server; of: the hub's state.js and live.js once it runs, as `draw` of page.cjs takes them, and neither before the folder holds a state.js. A press is refused by the helper where the page draws no such control.
async function open(h, { stored = {}, calm = true, live = v => v, wire = send => send(), protocol, of = fs.existsSync(h.at("state.js")) ? {} : { state: null, live: null }, before = "" } = {}) {
  assert.equal(h.run("pages.cjs", "start-page"), "ok: start-page.html");
  const textContent = fs.readFileSync(h.at("start-page.html"), "utf8").match(/id="start">([\s\S]*?)<\/script>/)[1], app = JSON.parse(textContent).start.runtime === "claude-app";
  const dlg = { innerHTML: "", open: false, opened: 0, showModal() { dlg.open = true; dlg.opened++; }, close() { dlg.open = false; p.tell("close"); }, querySelector: () => ({ focus() {} }) }, focus = [], tabs = strip();
  const p = await draw(path.relative(ROOT, h.at("start-page.html")), { ...of, calm, stored, protocol, parts: { start: { textContent }, tabs, end: dlg }, more: { "start-page.js": ["START_PAGE", () => live(h.live())] }, early: html => before + html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1],
    fetch: (url, o) => wire(() => wholeFetch(url, { ...o, headers: { origin: app ? new URL(url).origin : "null" } })) });
  Object.assign(p.ctx, { scrollY: 0, scrollTo() {}, css: fs.readFileSync(h.at("start-page.html"), "utf8").match(/<style id="start-page">([\s\S]*?)<\/style>/)[1] }); p.app.querySelector = s => ({ focus: () => focus.push(s), getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });
  const li = n => p.html().split(/(?=<li class="tn-ask)/).slice(1).find(x => x.includes(`data-n="${n}"`)) || "", foot = () => (p.html().match(/<footer class="dock">[\s\S]*/) || [""])[0];
  const near = (n, what, k) => ({ "button, a": {}, "[data-do]": { dataset: { do: what, k }, classList: { add() {} } }, ".dz": n && { dataset: { n: String(n) } } }), idle = async () => { await p.settle(); await until("the page to be calm", () => !p.run("busy")); await p.settle(); };
  // The dial: a press on a level, the pointer over one or, with null, over none, and a key while the name of one has the focus.
  const on = k => { const e = { dataset: { lv: String(k) } }; return { closest: s => s === ".dz" ? { dataset: { n: "1" } } : s === "[data-lv]" && k !== null ? e : null }; }, fire = (type, e) => { for (const l of p.listeners.filter(l => l.type === type)) l.fn(e); };
  const level = { press: k => p.press(on(k)), point: (k, pointerType = "mouse") => fire("pointermove", { pointerType, target: on(k) }), leave: () => fire("pointerout", { pointerType: "mouse", relatedTarget: null }), key: (k, key, more) => { let no = false; fire("keydown", { key, target: on(k), preventDefault() { no = true; }, ...more }); return no; } };
  const press = async (n, what, k) => { if (what === "pick" && li(n).includes('class="lg"')) level.press(k); assert.match(n ? li(n) : p.html() + (dlg.open ? dlg.innerHTML : ""), new RegExp(`data-do="${what}"${k === undefined ? "" : ` data-k="${k}"`}(?! disabled)`), `the page draws ${what} ${k ?? ""} ${n || ""}`); p.press(near(n, what, k)); return idle(); };
  return { p, tabs, press, level, dial: () => dial(li(1)), near, idle, li, foot, dlg, focus, type: (n, value) => { for (const l of p.listeners.filter(l => l.type === "input")) l.fn({ target: { value, closest: q => q === ".dz" ? { dataset: { n: String(n) } } : q === "[data-own]" ? {} : null } }); },
    // Of each question: "open", what was decided with the words, or "". The line over the first, what the page says went wrong, what its foot names as left, the last button for several, the page's own, and every control that answers.
    now: () => [...p.html().matchAll(/<li class="tn-ask/g)].map((_, i) => one(li(i + 1), /<div class="got"><span>([\s\S]*?)<\/span>/) || (/^<li class="[^"]*\bopen\b/.test(li(i + 1)) ? "open" : "")), line: () => one(p.html(), /<p class="none how"[^>]*>([\s\S]*?)<\/p>/), alert: () => one(p.html(), /role="alert">([\s\S]*?)<\/p>/), alone: () => [...foot().matchAll(/<small>(.*?)<\/small>/g)].map(m => text(m[1])),
    several: () => one(foot(), /<span class="rec-w">([\s\S]*?)<\/span>/), button: () => one(foot(), /class="big[^"]*"[^>]*>([\s\S]*?)<\/button>/), takes: () => /data-do=|<textarea|class="dock"/.test(p.html()) };
}
// Makes #app of an open page a tree of elements, each one line of 20px under the one before it, and the window stand y px down: a drawing then shows which elements it kept and where the page stands.
function tree({ p: { app, ctx } }, y) {
  class El {
    constructor(nodeName, attrs = [], data) { Object.assign(this, { nodeName, a: new Map(attrs), data, nodeType: data === undefined ? 1 : 3, childNodes: [], classList: { add() {}, remove() {} } }); }
    focus() { ctx.document.activeElement = this; } get attributes() { return [...this.a].map(([name, value]) => ({ name, value })); } hasAttribute(k) { return this.a.has(k); } getAttribute(k) { return this.a.get(k) ?? null; } setAttribute(k, v) { this.a.set(k, v); } removeAttribute(k) { this.a.delete(k); }
    get dataset() { return Object.fromEntries([...this.a].filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5), v])); } get firstChild() { return this.childNodes[0]; } get all() { return this.childNodes.flatMap(n => n.data === undefined ? [n, ...n.all] : []); }
    append(n) { n.remove(); n.up = this; this.childNodes.push(n); } remove() { this.up?.childNodes.splice(this.up.childNodes.indexOf(this), 1); this.up = null; } replaceWith(n) { const { up } = this, i = up.childNodes.indexOf(this); n.remove(); up.childNodes[i] = n; n.up = up; this.up = null; }
    get html() { return this.data ?? `<${this.nodeName}${[...this.a].map(([k, v]) => v === undefined ? ` ${k}` : ` ${k}="${v}"`).join("")}${this.void || ""}>${this.innerHTML}${this.void !== undefined ? "" : `</${this.nodeName}>`}`; } isEqualNode(n) { return this.html === n.html; } get innerHTML() { return this.childNodes.map(n => n.html).join(""); }
    set innerHTML(html) { this.childNodes = []; let to = this; for (const [, end, name, attrs, shut, data] of html.matchAll(/<(?:(\/)[\w-]+|([\w-]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?))>|([^<]+)/g)) { if (end) { to = to.up; continue; } const n = new El(name, [...(attrs || "").matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(m => m.slice(1)), data); to.append(n); if (shut || /^(br|img|input|hr|wbr)$/.test(name)) n.void = shut; else if (name) to = n; } assert.equal(this.innerHTML, html, "the tree holds the page as it was written"); }
    matches(s) { const [, k, c] = s.match(/^(?:\.([\w-]+)|\[([\w-]+)\])$/); return k ? (this.a.get("class") || "").split(" ").includes(k) : this.a.has(c); } closest(s) { return this.a.size && this.matches(s) ? this : this.up?.closest(s) ?? null; } contains(n) { return n === this || this.all.includes(n); } querySelectorAll(s) { return this.all.filter(n => n.matches(s)); } querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
    getBoundingClientRect() { const top = app.all.indexOf(this) * 20 - ctx.scrollY, height = this.all.length * 20 + 20; return { top, height, bottom: top + height }; }
  }
  const html = app.innerHTML, make = ctx.document.createElement; for (const k of Object.keys(app)) delete app[k];
  Object.setPrototypeOf(app, El.prototype); Object.assign(app, new El("main")); app.innerHTML = html; Object.assign(ctx, { scrollY: y, scrollTo({ top }) { ctx.scrollY = top; } });
  ctx.document.createElement = name => { if (name !== "template") return make(name); const content = new El("template"); return { content, set innerHTML(v) { content.innerHTML = v; } }; };
  return app;
}
module.exports = { tree, FACTS, LEVELS, question, level, form, text, one, strip, stages, rooms, seen, hub, open };
