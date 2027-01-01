"use strict";
// doc-page, a part of Stable and of the preview: a link to a Markdown file of the hub folder (the task spec of a card, spec.md,
// protocol.md, a file in `refs`) opens doc.html?f=<path>, which draws the file in the pages' design. A file:// page cannot
// read a .md file, so sync.cjs copies each of them to md/<path>.js. The sync runs here over a hub folder with
// an `orca` and a `gh` that only answer, and the page's own script in a stand-in window over the copies the test gives it.
// How the page looks (the ticket, the strips, a narrow window) is checked in a real browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs");
const { noViews, unwrapped } = require("./page.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const read = (hub, ...p) => fs.readFileSync(path.join(hub, ...p), "utf8");
const PAGE = read(CANARY, "templates/doc.html"), DASH = read(CANARY, "templates/dashboard.html");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

// ---- the sync
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-27 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: [] }], workers: [], decisions: [], needs: [], log: [], ...o });
// A hub folder with the preview's sync.cjs in loop mode. `files` are written before it starts.
async function hub(t, files, s = state()) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-doc-page-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin");
  const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  fs.copyFileSync(path.join(CANARY, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  put("state.js", `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  for (const [name, text] of Object.entries(files)) put(name, text);
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0" }, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  // What the page would read from a copy: the object its script assigns.
  const copy = name => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "md", `${name}.js`), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_DOC)); } catch { return null; } };
  return { top, dir, put, copy, cycles: async (n = 3) => { for (let k = 0; k < n; k++) { const was = fs.statSync(path.join(dir, "live.js")).mtimeMs; await until("the sync's next cycle", () => fs.statSync(path.join(dir, "live.js")).mtimeMs !== was); } } };
}

test("the sync copies the Markdown files the pages link, each as the text the page reads", async t => {
  const spec = "# Saved searches\n\nA line with \"quotes\", a </script> and a \u2028 separator.\n";
  const h = await hub(t, { "spec.md": spec, "protocol.md": "## Hub protocol\n\n1. ONE PR.\n", "specs/N1.md": "# Task: N1\n", "specs/N-2_b.md": "# Task: N-2_b\n", "notes/plan.md": "# Plan\n", "specs/draft.txt": "no Markdown" },
    state({ refs: [{ label: "Plan", href: "notes/plan.md" }, { label: "Site", href: "https://example.com/a.md" }, { label: "Gone", href: "notes/gone.md" }] }));
  await until("the copies", () => ["spec.md", "protocol.md", "specs/N1.md", "specs/N-2_b.md", "notes/plan.md"].every(n => h.copy(n)));
  const got = h.copy("spec.md");
  assert.equal(got.text, spec, "the file's text, whatever it holds");
  assert.equal(got.path, "spec.md");
  assert.equal(new Date(got.at).getTime(), Math.floor(fs.statSync(path.join(h.dir, "spec.md")).mtimeMs), "when the file was written");
  assert.equal(h.copy("specs/N1.md").text, "# Task: N1\n");
  assert.equal(h.copy("notes/plan.md").text, "# Plan\n", "a file that refs names");
  const all = [];
  (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name), `${rel}${e.name}/`) : all.push(rel + e.name); })(path.join(h.dir, "md"), "");
  assert.deepEqual(all.sort(), ["notes/plan.md.js", "protocol.md.js", "spec.md.js", "specs/N-2_b.md.js", "specs/N1.md.js"], "no copy of what is no Markdown file, of a link to the web, or of a file that is not there");
});

test("the sync copies nothing from outside the hub folder", async t => {
  const h = await hub(t, { "spec.md": "# In\n" }, state({ refs: [{ label: "Up", href: "../secret.md" }, { label: "Root", href: "/etc/secret.md" }, { label: "Own", href: "md/spec.md" }, { label: "Link", href: "notes/link.md" }] }));
  fs.writeFileSync(path.join(h.top, "secret.md"), "# Out\n");
  fs.mkdirSync(path.join(h.dir, "notes"));
  fs.symlinkSync(path.join(h.top, "secret.md"), path.join(h.dir, "notes/link.md"));
  fs.symlinkSync(path.join(h.top, "secret.md"), path.join(h.dir, "specs-link.md"));
  fs.mkdirSync(path.join(h.dir, "specs"));
  fs.symlinkSync(path.join(h.top, "secret.md"), path.join(h.dir, "specs/L1.md"));
  await until("the copy of spec.md", () => h.copy("spec.md"));
  await h.cycles();
  const all = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : all.push(fs.readFileSync(path.join(d, e.name), "utf8")); })(path.join(h.dir, "md"));
  assert.equal(all.length, 1, "only spec.md has a copy");
  assert.ok(!all.join("").includes("# Out"), "the text of a file outside the folder is in no copy, also behind a link inside it");
});

test("a copy is written again when its file changed, not before, and stays when the file is gone", async t => {
  const h = await hub(t, { "spec.md": "# One\n", "specs/N1.md": "# Task\n" });
  await until("the copies", () => h.copy("spec.md") && h.copy("specs/N1.md"));
  const out = path.join(h.dir, "md/spec.md.js"), was = fs.statSync(out).mtimeMs;
  await h.cycles();
  assert.equal(fs.statSync(out).mtimeMs, was, "an unchanged file is not copied again");
  h.put("spec.md", "# Two, and longer\n");
  await until("the new text", () => h.copy("spec.md")?.text === "# Two, and longer\n");
  // A copy that was removed (a folder cleaned by hand) comes back although its file did not change.
  fs.rmSync(path.join(h.dir, "md/specs/N1.md.js"));
  await until("the copy again", () => h.copy("specs/N1.md"));
  fs.rmSync(path.join(h.dir, "spec.md"));
  await h.cycles();
  assert.equal(h.copy("spec.md").text, "# Two, and longer\n", "the last text of a file that is gone");
  assert.deepEqual(fs.readdirSync(path.join(h.dir, "md")).filter(n => n.endsWith(".tmp")), [], "no half-written file is left");
});

// ---- the page
// The page's own script with a document that only holds what it writes. `docs` are the sync's copies by path, `web` the files a
// server would give (the Claude app). `again` runs the page's next cycle.
async function open(f, { docs = {}, state: s = { lang: "en", lanes: [] }, archive, page = PAGE, web = null, library } = {}) {
  const app = { innerHTML: "", classList: { add() {}, remove() {} }, querySelector: () => null }, ticks = [], asked = [], files = {};
  const ctx = { console, queueMicrotask, URLSearchParams, setTimeout() {}, setInterval: fn => ticks.push(fn), addEventListener() {},
    location: { search: f == null ? "" : `?f=${encodeURIComponent(f)}`, protocol: web ? "http:" : "file:" },
    fetch: async url => { const name = String(url).split("?")[0]; asked.push(name); return { ok: name in web, text: async () => web[name] }; } };
  ctx.window = ctx;
  ctx.document = {
    title: "", documentElement: {}, addEventListener() {}, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null,
    head: { appendChild(el) {
      const file = el.src.split("?")[0], v = file === "state.js" ? s : file === "archive.js" ? archive : file.startsWith("md/") ? docs[file.slice(3, -3)] : undefined, name = { "state.js": "HUB_STATE", "archive.js": "HUB_ARCHIVE" }[file] || "HUB_DOC";
      queueMicrotask(() => { if (v === undefined || files.gone) return el.onerror(); ctx[name] = typeof v === "string" ? { path: file.slice(3, -3), at: "2026-12-27T01:02:00.000Z", text: v } : JSON.parse(JSON.stringify(v)); el.onload(); });
    } },
  };
  vm.createContext(ctx);
  if (library) vm.runInContext(library, ctx);
  // Up to the page's own scrollbars, which need a real window.
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1].split("// The page's own scrollbars")[0], ctx);
  const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  return { app, asked, files, lang: () => ctx.document.documentElement.lang, title: () => ctx.document.title, get html() { return unwrapped(app.innerHTML); }, again: async () => { ticks[0](); await settle(); } };
}
const draw = async (md, o = {}) => (await open("notes/a.md", { docs: { "notes/a.md": md }, ...o })).html;
const PROTOCOL = "## Hub protocol (from the hub)\n\n1. ONE PR.\n2. HANDOFF.\n\n## Walkthrough template\n\n```js\nwindow.HUB_WALK = {};\n```\n";
const TASK = "# Task: acme/app — N1: A saved search keeps its filters\n\nOwner: Alex.\n\n## Base\nBranch: `n1`.\n\n## Spec\n- C1: It stores its filters.\n\n";
const ITEMS = { lanes: [{ name: "l", items: [{ id: "N1", title: "Saved search", status: "active", pr: 12, prUrl: "https://example.com/pr/12", walkthrough: "N1-w2" }] }] };

test("a task spec is drawn as a ticket and one strip per section, with the ways on from it, in both languages", async () => {
  for (const [lang, says] of [["en", { kind: "Task spec", home: "Dashboard", card: "Card on the dashboard", walk: "Walkthrough", feature: "Feature spec", protocol: "Worker protocol", figs: ["Sections", "Lines", "Updated"] }],
    ["ko", { kind: "작업명세", home: "대시보드", card: "대시보드 카드", walk: "워크스루", feature: "기능 명세", protocol: "작업자 규약", figs: ["구획", "줄", "수정"] }]]) {
    const p = await open("specs/N1.md", { docs: { "specs/N1.md": TASK }, state: { lang, ...ITEMS } }), html = p.html;
    assert.equal(p.lang(), lang);
    assert.equal(p.title(), `N1 · ${says.kind}`);
    const ticket = html.slice(0, html.indexOf("</header>"));
    assert.match(ticket, new RegExp(`<div class="figs"><a class="home" href="dashboard.html"><i>←</i>${says.home}</a><b style="">N1</b><span>${says.figs[0]}<b>2</b></span><span>${says.figs[1]}<b>9</b></span><span>${says.figs[2]}<b>\\d\\d-\\d\\d \\d\\d:\\d\\d</b></span></div>`), "the stub: the way home, the item, and the file's figures");
    assert.ok(ticket.includes(`<p class="kind">${says.kind}</p><h1>Task: acme/app — N1: A saved search keeps its filters</h1>`), "the kind and the file's own title");
    assert.ok(ticket.includes('<span class="mono">specs/N1.md</span>'));
    assert.ok(ticket.includes(`<div class="act"><a href="dashboard.html#i-N1">${says.card}</a><a href="walkthrough.html?w=N1-w2">${says.walk}</a><a href="https://example.com/pr/12" target="_blank" rel="noopener">PR #12</a><a href="doc.html?f=spec.md">${says.feature}</a><a href="doc.html?f=protocol.md">${says.protocol}</a></div>`), "the card, the walkthrough, the PR and the hub's two documents");
    // What stands before the first section has a strip of its own, with no number.
    assert.match(html, /<section class="sec" style="--k:0" aria-label="[^"]+"><div class="rail-h"><i><\/i><i><\/i><div><svg [^>]*>.*?<\/svg><\/div><\/div><div class="sec-b md"><p>Owner: Alex\.<\/p><\/div><\/section>/);
    assert.match(html, /<section class="sec" style="--k:1" id="s1"><div class="rail-h"><i><\/i><i><\/i><div><b>1<\/b><\/div><\/div><div class="sec-b md"><h2>Base<\/h2><p>Branch: <code>n1<\/code>\.<\/p><\/div><\/section>/);
    assert.match(html, /id="s2">.*?<h2>Spec<\/h2><ul class="ls by-b"><li><i>•<\/i><div><p>C1: It stores its filters\.<\/p><\/div><\/li><\/ul>/);
    assert.ok(html.includes('<div class="mini" id="mini"><div><b>N1</b>') && html.includes('<nav class="toc"><a href="#s1">Base</a><a href="#s2">Spec</a></nav>'), "the bar that stays names the item and leads to each section");
    if (lang === "en") assert.doesNotMatch(html, HANGUL);
  }
});

test("the page names the other documents by their kind, and an item it does not know by its file alone", async () => {
  const feature = await open("spec.md", { docs: { "spec.md": "# Saved searches\n\n## Goal\nA list.\n" } });
  assert.ok(feature.html.includes('<b style="">SPEC</b>') && feature.html.includes('<p class="kind">Feature spec</p><h1>Saved searches</h1>'));
  assert.ok(feature.html.includes('<div class="act"><a href="doc.html?f=protocol.md">Worker protocol</a></div>'), "no link to itself, and none to an item");
  assert.ok(feature.html.includes('<span class="nm">Saved searches</span>'), "one section: the bar names the document, with no list of sections");
  const protocol = await open("protocol.md", { docs: { "protocol.md": PROTOCOL }, state: { lang: "ko", lanes: [] } });
  assert.ok(protocol.html.includes('<b style="">규약</b>') && protocol.html.includes('<p class="kind">작업자 규약</p><h1>protocol.md</h1>'), "a file without a title is named by its path");
  const other = await open("notes/plan.md", { docs: { "notes/plan.md": "" } });
  assert.ok(other.html.includes('<b style="">DOC</b>') && other.html.includes('<p class="calm">This document is empty.</p>'));
  const gone = await open("specs/OLD-1234567.md", { docs: { "specs/OLD-1234567.md": "## A\nx\n" } });
  assert.ok(gone.html.includes('<b style="font-size:1.6875rem">OLD-1234567</b>'), "a long id is written smaller, as on the walkthrough page");
  assert.ok(gone.html.includes('<div class="act"><a href="doc.html?f=spec.md">Feature spec</a><a href="doc.html?f=protocol.md">Worker protocol</a></div>'), "no card, walkthrough or PR of an item state.js does not hold");
});

test("the protocol at the end of a task spec is one line that links it, and only when it is the hub's own text", async () => {
  const both = { "specs/N1.md": TASK + PROTOCOL, "protocol.md": PROTOCOL };
  const en = (await open("specs/N1.md", { docs: both })).html;
  assert.ok(!en.includes("ONE PR") && !en.includes("Walkthrough template"), "the protocol's text is not drawn again");
  assert.match(en, /<div class="sec-b"><p class="calm">The worker protocol follows here in the file: 10 lines, the same for every worker of this hub\.<a href="doc\.html\?f=protocol\.md">Read the worker protocol<\/a><\/p><\/div><\/section>$/);
  assert.match(en, /<span>Sections<b>2<\/b><\/span><span>Lines<b>9<\/b><\/span>/, "the figures count the task's own part");
  const ko = (await open("specs/N1.md", { docs: both, state: { lang: "ko", lanes: [] } })).html;
  assert.ok(ko.includes('파일에는 이 뒤에 작업자 규약 10줄이 이어집니다. 이 허브의 모든 작업자에게 같은 내용입니다.<a href="doc.html?f=protocol.md">작업자 규약 읽기</a>'));
  // A spec written under an older protocol, and one whose copy of the protocol the sync has not written: the whole file.
  for (const docs of [{ "specs/N1.md": TASK + PROTOCOL.replace("ONE PR", "ONE PULL REQUEST"), "protocol.md": PROTOCOL }, { "specs/N1.md": TASK + PROTOCOL }]) {
    const html = (await open("specs/N1.md", { docs })).html;
    assert.ok(html.includes("<h2>Hub protocol (from the hub)</h2>") && html.includes("<h2>Walkthrough template</h2>") && !html.includes('class="calm"'));
  }
  assert.ok((await open("protocol.md", { docs: { "protocol.md": PROTOCOL } })).html.includes("ONE PR"), "the protocol's own page draws it");
});

test("Markdown as the hub writes it: a rule's lettered parts, a command broken in two, a table, a quote, boxes", async () => {
  const rules = await draw("## Hub protocol\n\n1. ONE PR. This worktree carries one.\n6. REVIEW, THEN PUSH.\n   a. Commit locally.\n   b. Ask and wait:\n      `REVIEW: <findings>` → fix each.\n      `APPROVED` → go to d.\n   `PARKED` means stop.\n   d. Push.\n7. STATUS:\n   `orca send --body \"SUMMARY: <one>\n<2-4 lines>\"`\n   Keep `--thread-id`.\n8. DECISIONS.\n");
  assert.ok(rules.includes('<ul class="ls by-n"><li><i>1.</i><div><p>ONE PR. This worktree carries one.</p></div></li><li><i>6.</i><div><p>REVIEW, THEN PUSH.</p>'), "a rule keeps its own number");
  assert.ok(rules.includes('<ul class="ls by-a"><li><i>a.</i><div><p>Commit locally.</p></div></li><li><i>b.</i><div><p>Ask and wait:<br><code>REVIEW: &lt;findings&gt;</code> → fix each.<br><code>APPROVED</code> → go to d.<br><code>PARKED</code> means stop.</p></div></li><li><i>d.</i><div><p>Push.</p></div></li></ul>'), "the lettered parts of a rule, each line of a part on its own line");
  const apart = await draw("1. One.\n   a. First.\n\n   Between the parts.\n   d. Fourth.\n");
  assert.ok(apart.includes('<ul class="ls by-a"><li><i>a.</i><div><p>First.</p></div></li></ul><p>Between the parts.</p><ul class="ls by-a"><li><i>d.</i><div><p>Fourth.</p></div></li></ul>'), "a paragraph between two parts, and the part after it under its own letter");
  assert.ok(rules.includes('<li><i>7.</i><div><p>STATUS:<br><code>orca send --body &quot;SUMMARY: &lt;one&gt;<br>&lt;2-4 lines&gt;&quot;</code><br>Keep <code>--thread-id</code>.</p></div></li><li><i>8.</i><div><p>DECISIONS.</p></div></li></ul>'), "a command whose second line is not indented stays one command in its rule");
  assert.ok((await draw("a. not a list at the start of a line\n")).includes("<p>a. not a list at the start of a line</p>"), "a letter makes a list only under an item");
  const loose = await draw("- one\n\n- two\n\n  More of two.\n\nAfter.\n");
  assert.ok(loose.includes('<ul class="ls by-b"><li><i>•</i><div><p>one</p></div></li><li><i>•</i><div><p>two</p><p>More of two.</p></div></li></ul><p>After.</p>'), "an empty line between items does not end the list");
  const table = await draw("| Check | Command |\n| --- | :-: |\n| Unit | `pnpm test` |\n| A \\| B | |\n| short |\n");
  assert.ok(table.includes('<div class="tw"><table><thead><tr><th>Check</th><th>Command</th></tr></thead><tbody><tr><td>Unit</td><td><code>pnpm test</code></td></tr><tr><td>A | B</td><td></td></tr><tr><td>short</td><td></td></tr></tbody></table></div>'));
  const rest = await draw("> Decided with **Alex**.\n> - yes\n\n- [x] Base recorded\n- [ ] Walkthrough written\n\n---\n\n### Smaller\n#### Smallest\nOutcome: one.\nSize: two.\n");
  assert.ok(rest.includes('<blockquote><p>Decided with <b>Alex</b>.</p><ul class="ls by-b"><li><i>•</i><div><p>yes</p></div></li></ul></blockquote>'));
  assert.ok(rest.includes('<li class="done"><i></i><div><p>Base recorded</p></div></li><li class="todo"><i></i><div><p>Walkthrough written</p></div></li>'));
  assert.ok(rest.includes("<hr><h3>Smaller</h3><h4>Smallest</h4><p>Outcome: one.<br>Size: two.</p>"), "the lines of a paragraph stay lines: a spec lists one fact on each");
});

test("code keeps its lines, takes its colours from the library, and a heading inside it starts no section", async () => {
  const md = "## One\n\n```js\nconst a = \"<b>\"; // ## not a heading\n```\n\n~~~\n## nor this\n  kept as it is\n~~~\n\n   ```sh\n   indented with its item\n   ```\n";
  const plain = await draw(md);
  assert.equal(plain.match(/<section /g).length, 1, "one section");
  assert.ok(plain.includes('<div class="cb"><i>js</i><pre><code>const a = &quot;&lt;b&gt;&quot;; // ## not a heading</code></pre></div>'), "without the library the code is text");
  assert.ok(plain.includes('<div class="cb"><pre><code>## nor this\n  kept as it is</code></pre></div>') && plain.includes("<pre><code>indented with its item</code></pre>"));
  const coloured = await draw(md, { library: read(CANARY, "templates/highlight.min.js") });
  assert.match(coloured, /<span class="k">const<\/span> a = <span class="s">&quot;&lt;b&gt;&quot;<\/span>; <span class="c">\/\/ ## not a heading<\/span>/, "the page's own classes, and the text still escaped");
  assert.doesNotMatch(coloured, /hljs/);
  assert.ok(PAGE.includes('<script src="highlight.min.js"></script>'), "the library is the hub folder's own copy: the page asks the network for nothing");
});

test("a merged item's task spec keeps its walkthrough and PR once archive.cjs moved their fields out of state.js", async () => {
  const { id, title, ...moved } = ITEMS.lanes[0].items[0], docs = { "specs/N1.md": TASK }, ways = html => html.match(/<div class="act">(.*?)<\/div>/)[1];
  const stub = { lang: "en", lanes: [{ name: "l", items: [{ id, title, status: "merged", pr: 12 }] }] };
  for (const page of [PAGE, read(STABLE, "templates/doc.html")]) {
    const whole = ways((await open("specs/N1.md", { page, docs, state: { lang: "en", ...ITEMS } })).html);
    const p = await open("specs/N1.md", { page, docs, state: stub, archive: { items: { N1: { ...moved, status: "active" } }, workers: [], decisions: [] } });
    assert.equal(ways(p.html), whole);
    // A server that is gone (the Claude app's page, once the hub closed) gives neither file: the page stays as it was.
    const { again, files } = p; files.gone = true; await again(); assert.equal(ways(p.html), whole);
    // Without the file, or with one that holds nothing usable, the page is as state.js alone gives it.
    for (const archive of [undefined, { items: null }]) assert.doesNotMatch(ways((await open("specs/N1.md", { page, docs, state: stub, archive })).html), /walkthrough\.html|PR #12/);
  }
});

test("a bare address ends where a Korean particle begins", async () => {
  for (const [md, href, rest] of [["PR은 https://example.com/pull/7에서 봅니다", "https://example.com/pull/7", "에서 봅니다"], ["(https://example.com/pull/8)을 봅니다", "https://example.com/pull/8", ")을 봅니다"], ["https://example.com/wiki/한국어 문서", "https://example.com/wiki/한국어", " 문서"], ["https://example.com/wiki/파이썬_(언어) 문서", "https://example.com/wiki/파이썬_(언어)", " 문서"], ["(https://example.com/wiki/Python_(language))을 봅니다", "https://example.com/wiki/Python_(language)", ")을 봅니다"], ["https://example.com/?q=검색#가 참고", "https://example.com/?q=검색#", "가 참고"]])
    for (const page of [PAGE, read(STABLE, "templates/doc.html")]) assert.ok((await draw(md, { page })).includes(`<a href="${href}" target="_blank" rel="noopener">${href}</a>${rest}`), md);
});

test("a link leaves the page only for https, and one to another Markdown file of the hub opens it in this page", async () => {
  const from = async (f, md) => (await open(f, { docs: { [f]: md } })).html;
  const html = await from("specs/N1.md", "See [the spec](../spec.md), [a note](notes/a.md#part), [the site](https://example.com/a?b=1&c=2), <https://example.com/x> and https://example.com/y.\n\n[up](../../etc/passwd.md) [script](javascript:alert(1)) [http](http://example.com) [abs](/etc/x.md) [file](../state.js) [specs/N2.md](specs/N2.md)\n");
  assert.ok(html.includes('<a href="doc.html?f=spec.md">the spec</a>'), "a path is read from the file's own folder");
  assert.ok(html.includes('<a href="doc.html?f=specs/notes/a.md">a note</a>'));
  assert.ok(html.includes('<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener">the site</a>'));
  assert.ok(html.includes('<a href="https://example.com/x" target="_blank" rel="noopener">https://example.com/x</a> and <a href="https://example.com/y" target="_blank" rel="noopener">https://example.com/y</a>.'), "the full stop after an address is not part of it");
  assert.equal(html.match(/<a /g).length, 3 + 3 + 2 + 2, "no other link: three to a file of the hub (the last one below), three to the web, the ticket's and the bar's way home, and the hub's two documents");
  for (const shown of ["up <code>../../etc/passwd.md</code>", "script <code>javascript:alert(1</code>)", "http <code>http://example.com</code>", "abs <code>/etc/x.md</code>", "file <code>../state.js</code>"]) assert.ok(html.includes(shown), `what is no link is shown as text: ${shown}`);
  assert.ok(html.includes("<code>specs/N2.md</code>") === false && html.includes('<a href="doc.html?f=specs/specs/N2.md">specs/N2.md</a>'));
});

test("a mark of emphasis counts only around words", async () => {
  const html = await draw("**bold** and *slanted* and ~~gone~~, but 2 * 3 * 4, *.md and *.js, a*b*c, worker_done and __init__ stay, and `**code**` too.\n");
  assert.ok(html.includes("<p><b>bold</b> and <i>slanted</i> and <s>gone</s>, but 2 * 3 * 4, *.md and *.js, a*b*c, worker_done and __init__ stay, and <code>**code**</code> too.</p>"));
});

test("what the file holds cannot become markup", async () => {
  const x = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const html = (await open("specs/N1.md", { docs: { "specs/N1.md": `# ${x}\n\n${x}\n\n## ${x}\n\n- ${x}\n- [${x}](https://example.com/"onmouseover="a)\n\n| ${x} |\n| --- |\n| ${x} |\n\n\`\`\`${x}\n${x}\n\`\`\`\n\n\`\`\`js\n${x}\n\`\`\`\n> ${x}\n`, "protocol.md": x },
    state: { lang: "en", lanes: [{ items: [{ id: "N1", title: x, pr: x, prUrl: `https://example.com/${x}`, walkthrough: x }] }] }, library: read(CANARY, "templates/highlight.min.js") })).html;
  assert.ok(!/<img|<script/.test(html), "no tag of the file's");
  for (const tag of html.match(/<[^>]+>/g)) assert.doesNotMatch(tag, /\son\w+\s*=|javascript:/i, "no attribute of the file's in a tag of the page");
  for (const f of ["../x.md", "/etc/x.md", "a.txt", "a//b.md", 'a".md', "specs/N1.md?x", ""]) {
    const p = await open(f, { docs: { [f]: "# Text\n" } });
    assert.ok(p.html.startsWith('<div class="warn">This address names no document of this hub. <a href="dashboard.html">Dashboard</a></div>') && !p.html.includes("Text"), `an address that is no file of the hub: ${f}`);
  }
  assert.ok((await open(null)).html.includes("names no document"), "no address at all");
});

test("without a copy the page says so and links the file, and draws it once the sync wrote one", async () => {
  for (const [lang, says] of [["en", ["The sync has not copied this document yet.", "It appears here within a few seconds while the sync runs.", "Open the file as plain text"]], ["ko", ["동기화가 이 문서를 아직 복사하지 않았습니다.", "동기화가 실행 중이면 몇 초 안에 여기에 나타납니다.", "파일을 텍스트로 열기"]]]) {
    const docs = {}, p = await open("specs/N1.md", { docs, state: { lang, ...ITEMS } });
    assert.ok(p.html.includes(`<h1>Saved search</h1>`), "the item's title from state.js");
    assert.ok(p.html.includes(`<p class="say">${says[0]}</p><p class="say">${says[1]} <a href="specs/N1.md">${says[2]}</a></p>`));
    assert.ok(p.html.includes('<a href="dashboard.html#i-N1">'), "the ways on are there all the same");
    docs["specs/N1.md"] = TASK;
    await p.again();
    assert.ok(p.html.includes("<h2>Base</h2>") && !p.html.includes(says[0]), "the next cycle draws it");
  }
});

test("the page redraws only what changed, and a served page reads the file itself", async () => {
  const docs = { "notes/a.md": "## A\none\n" }, p = await open("notes/a.md", { docs });
  p.app.innerHTML = "kept";
  await p.again();
  assert.equal(p.html, "kept", "the same file: nothing is drawn again, so the reader keeps their place and their selection");
  docs["notes/a.md"] = "## A\ntwo\n";
  await p.again();
  assert.ok(p.html.includes("<p>two</p>"));
  // On the Claude app the sync serves the hub folder: a file whose copy is not written yet is read from there.
  const served = await open("specs/N1.md", { web: { "specs/N1.md": TASK + PROTOCOL, "protocol.md": PROTOCOL } });
  assert.deepEqual(served.asked, ["specs/N1.md", "protocol.md"]);
  assert.ok(served.html.includes("<h2>Base</h2>") && served.html.includes('class="calm"') && !served.html.includes("Updated"), "drawn as from a copy, without the time only a copy has");
  assert.deepEqual((await open("specs/N1.md", {})).asked, [], "a file:// page asks for nothing it cannot read");
});

// ---- the dashboard, and what the channels hold
test("the dashboard's links to a Markdown file of the hub open the page", () => {
  const ctx = {};
  vm.runInNewContext(["esc", "safeRef", "docHref", "refLink"].map(name => DASH.match(new RegExp(`^const ${name} = .*$`, "m"))[0].replace("const ", "this.")).join("\n"), ctx);
  assert.equal(ctx.refLink("specs/N1.md", "Task spec"), '<a href="doc.html?f=specs/N1.md" target="_blank" rel="noopener">Task spec</a>');
  assert.equal(ctx.refLink("spec.md", "Feature spec"), '<a href="doc.html?f=spec.md" target="_blank" rel="noopener">Feature spec</a>');
  assert.equal(ctx.refLink("https://example.com/README.md", "Rules"), '<a href="https://example.com/README.md" target="_blank" rel="noopener">Rules</a>', "a link to the web is as it was");
  assert.equal(ctx.refLink("walkthroughs/N1-w1.js", "Data"), '<a href="walkthroughs/N1-w1.js" target="_blank" rel="noopener">Data</a>', "and so is a file that is no Markdown");
  assert.equal(ctx.refLink("../x.md", "Out"), "Out", "what was no link is none");
  // The three places that link one: a card's task spec, and the feature spec and the protocol in the header.
  assert.ok(DASH.includes("refLink(`specs/${i.id}.md`, T.specLink)") && DASH.includes('refLink("spec.md", T.specDoc), refLink("protocol.md", T.protocolDoc)'));
});

for (const [channel, HUB] of [["the preview", CANARY], ["Stable", STABLE]]) test(`${channel} copies the page with its other templates and says what the sync writes`, () => {
  const lists = ["SKILL.md", "references/start.md", "references/upgrade.md"].flatMap(f => [...read(HUB, f).matchAll(/(?:\| |[Cc]opy )((?:`[^`]+`(?:, and |, | and )?){2,}) (?:\| copied )?from (?:this skill's )?`templates\/`|^\| ((?:`[^`]+`(?:, )?){2,}) \| copied from this skill's `templates\/`/gm)].map(m => (m[1] || m[2]).match(/`([^`]+)`/g).map(n => n.slice(1, -1))));
  assert.equal(lists.length, 4, "the hub folder table, the resume, building the folder and the upgrade");
  const templates = fs.readdirSync(path.join(HUB, "templates")).filter(n => !n.startsWith(".")).sort();
  assert.ok(templates.includes("doc.html"));
  for (const names of lists) assert.deepEqual(names.filter(n => n !== "state.js").sort(), templates.filter(n => n !== "state.js"), `a copy list names every template: ${names.join(", ")}`);
  assert.match(read(HUB, "SKILL.md"), /^\| `md\/<path>\.js` \| `sync\.cjs`: a copy of each Markdown file the pages link, which `doc\.html\?f=<path>` draws; never edited by you \|$/m);
  assert.match(read(HUB, "references/dashboard.md"), /^- \*\*A document's page\*\*: a link to a Markdown file of the hub folder .* opens `doc\.html\?f=<path>`/m);
  // The page is one text for both channels but for the display settings (canary-view-pages): the packager adds the preview's strip under the body tag, and nothing else.
  assert.equal(noViews(read(CANARY, "templates/doc.html")).replace(/\n<style>#vc\{.*\n<div id="vc">.*/, ""), read(STABLE, "templates/doc.html"));
});

test("the page holds the other pages' palette, type and room, and carries the channel's mark", () => {
  const walk = read(CANARY, "templates/walkthrough.html"), token = (page, name) => page.match(new RegExp(`${name}: ([^;]+);`))?.[1];
  for (const name of ["--bg", "--card", "--soft", "--code-bg", "--text", "--text-2", "--text-3", "--line", "--band", "--clay", "--good", "--bad", "--sans", "--mono", "--display", "--perf"]) assert.equal(token(PAGE, name), token(walk, name), name);
  assert.match(PAGE, /#vc\{[^}]*height:36px[\s\S]*<div id="vc">/, "the strip with the channel's mark");
  const rules = [...PAGE.matchAll(/<style>([\s\S]*?)<\/style>/g)].flatMap(style => [...style[1].matchAll(/(?<=^|[}\n])body *\{([^}]*)\}/g)]).flatMap(rule => [...rule[1].matchAll(/(?:^|;) *padding(?:-top)?: *([^ ;]+)/g)]).map(said => said[1]);
  assert.deepEqual(rules, ["20px", "0"], "its own room over the header, which the strip takes on the preview");
  assert.ok(PAGE.includes("color-scheme: dark") && PAGE.includes("scrollbar-width: none") && PAGE.includes('id="toTop"'), "dark in both themes, its own scrollbar, and the way back to the top");
  // No motion for who asked for less: every animation and every smooth scroll stands in the block for the others.
  const calm = noViews(PAGE).replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/, "");
  assert.doesNotMatch(calm, /animation|scroll-behavior/);
});
