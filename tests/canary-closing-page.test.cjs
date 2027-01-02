"use strict";
// closing-page: `pages.cjs` puts the closing page together in the hub folder from a small template of its own (pages/) and the parts of
// the same copy's dashboard, so that the two cannot drift. Each case runs the script of a copy as a hub does, over a hub folder in a temp
// folder; a case that needs another dashboard runs a copy of the few files the script reads. What the page shows is in canary-closing-view.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");
const { DASHBOARD } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), PARTS = [DASHBOARD, "skills/hub/scripts", "skills/hub/pages"];
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const count = (text, part) => text.split(part).length - 1;
// The least a finished report.json holds, and what a hub folder of these cases holds beside the page.
const REPORT = JSON.stringify({ feature: "F", lead: "L", span: { began: "", merged: null }, ...Object.fromEntries(["items", "other", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"].map(k => [k, []])) }), KEPT = ["report.json", "state.js"];
const LEFT = { of: [], title: "a", text: "b", group: "bug", when: "c", leave: "d", size: "e", evidence: "f", mark: "seen", undo: false, recommend: "Leave it", why: "g", options: [["Fix it", "work"], ["Leave it", "later"]].map(([name, does]) => ({ name, text: name, does })) };
const sheets = html => html.match(/<style>[\s\S]*?<\/style>/g);

function temp(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-pages-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
// A hub folder, and the run of the page's script over it: of the copy at `from`, or of one whose dashboard change() wrote anew.
function closing(t, from, change) {
  const dir = temp(t), hub = path.join(dir, "_hub", "a feature"), file = path.join(hub, "closing.html");
  let copy = path.join(ROOT, from);
  if (change) {
    for (const part of PARTS) if (fs.existsSync(path.join(copy, part))) fs.cpSync(path.join(copy, part), path.join(dir, part), { recursive: true });
    copy = dir;
    fs.writeFileSync(path.join(copy, DASHBOARD), change(fs.readFileSync(path.join(copy, DASHBOARD), "utf8")));
  }
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(path.join(hub, "state.js"), "window.HUB_STATE = {};\n");
  fs.writeFileSync(path.join(hub, "report.json"), REPORT);
  return { hub, dashboard: fs.readFileSync(path.join(copy, DASHBOARD), "utf8"), page: () => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "",
    run: (...args) => spawnSync(process.execPath, [path.join(copy, "skills/hub/scripts/pages.cjs"), ...(args.length ? args : [hub, "closing"])], { encoding: "utf8", cwd: os.tmpdir(), timeout: 20000 }) };
}
// <html> of the page once the scripts of its head ran, over what the browser keeps and what the system asks for.
function opened(html, kept, calm = false) {
  const root = { dataset: {} }, ctx = vm.createContext({ document: { documentElement: root }, location: { pathname: "/closing.html", hash: "" }, matchMedia: () => ({ matches: calm }), localStorage: { getItem: k => k === "vera-view" ? kept : null } });
  for (const [, code] of html.slice(0, html.indexOf("<body>")).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) vm.runInContext(code, ctx);
  return [root.dataset.motion, root.dataset.view];
}

test("the script and the template are in the preview, and in Stable only after a promotion", () => {
  for (const file of ["skills/hub/pages", "skills/hub/scripts/pages.cjs"]) assert.deepEqual(["canary/", ""].map(root => fs.existsSync(path.join(ROOT, root, file))), [true, stableHas(NAME)], file);
  assert.deepEqual(["canary/", ""].map(root => read(`${root}skills/hub/scripts/prune.cjs`).includes('"closing.html"')), [true, stableHas(NAME)], "the name in prune.cjs");
});

whileExperiment(NAME, "the experiment adds its seven files, changes what a hub reads, writes and checks at its close beside them, and stands on view-settings", () => {
  assert.deepEqual([...read(`tools/canary/${NAME}.patch`).matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(m => m[2]), [...["closing.html", "icons.txt", "ticket.css", "ticket.js"].map(name => `pages/${name}`), ...["claude-app", "cleanup", "dashboard", "doctor", "staging", "walkthrough"].map(name => `references/${name}.md`), ...["asked", "doctor", "pages", "handover", "prune", "report", "statecheck"].map(name => `scripts/${name}.cjs`), "templates/dashboard.html", "templates/state.js", "templates/sync.cjs"].map(file => `skills/hub/${file}`));
  assert.match(read("canary/README.md"), /^`closing-page` /m, "the preview's guide says what it does");
  const { features } = require("../tools/canary/profile.json");
  if (features.includes("view-settings")) assert.ok(features.indexOf("view-settings") < features.indexOf(NAME), "vw-first, which it takes, is a part of view-settings");
});

for (const { name, root } of copies(NAME)) {
  test(`${name}: the page holds every sheet of the dashboard in its order, the display settings once and the icons once`, t => {
    const c = closing(t, root), r = c.run(), page = c.page(), all = sheets(c.dashboard);
    assert.ok(page, "closing.html is written");
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "ok: closing.html\n", ""]);
    assert.ok(all.length > 5, "the dashboard's sheets were found");
    assert.deepEqual(sheets(page), all);
    for (const part of [/<script id="vw-first">[\s\S]*?<\/script>/, /<svg id="si-set"[\s\S]*?<\/svg>/]) assert.equal(count(page, c.dashboard.match(part)[0]), 1, String(part));
    assert.match(page, /^<!doctype html>\n<html lang="\w+" data-phase="close">\n<head>\n<meta charset="utf-8">[\s\S]*<title>[^<]+<\/title>[\s\S]*<\/head>\n<body>[\s\S]*<main id="app"><\/main>\n<script>[\s\S]*<\/script>\n<\/body>\n<\/html>\n$/);
    assert.deepEqual(fs.readdirSync(c.hub).sort(), ["closing.html", ...KEPT], "and nothing else");
  });

  test(`${name}: where a decision is left and state.js has no closing, the run says in one more line what to write there, and nothing in any other case`, t => {
    const c = closing(t, root), put = (state, ...more) => { fs.writeFileSync(path.join(c.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify(state)};\n`); fs.writeFileSync(path.join(c.hub, "report.json"), JSON.stringify({ ...JSON.parse(REPORT), followUps: more.map(m => ({ ...LEFT, ...m })) })); };
    const says = (...of) => { put(...of); const { status, stdout, stderr } = c.run(); assert.deepEqual([status, stderr, stdout.split("\n")[0]], [0, "", "ok: closing.html"]); return stdout.split("\n").slice(1, -1); }, line = n => [`write closing: { left: ${n} } into state.js: without it the dashboard does not lead to this page`];
    const filed = { issue: "https://x.test/1" }, given = { answer: { option: "Leave it", by: "self", note: "" } };
    assert.deepEqual(says({}, {}, filed, {}, given), line(2), "what has an issue or an answer waits for nobody"); assert.deepEqual(says({ lang: "ko" }, {}), line(1), "a hub that talks Korean reads the same");
    for (const [what, state, ...more] of [["closing is there", { closing: { left: 1 } }, {}], ["the developer answered", { closing: { left: 0, then: "close" } }, {}], ["every one has an issue or an answer", {}, filed, given], ["nothing was left", {}], ["the hub is closed", { closed: true }, {}]]) assert.deepEqual(says(state, ...more), [], what);
    put({}, {}); const before = KEPT.map(n => fs.readFileSync(path.join(c.hub, n), "utf8")); c.run(); assert.deepEqual(KEPT.map(n => fs.readFileSync(path.join(c.hub, n), "utf8")), before, "it only says it");
    fs.writeFileSync(path.join(c.hub, "report.json"), "{"); assert.match(c.run().stdout, /^cannot build: [^\n]*\n$/, "no page, so no line");
  });

  test(`${name}: the page carries the licence notice of the icons, and the mark of its channel as the dashboard shows it`, t => {
    const c = closing(t, root), mark = c.dashboard.match(/<div id="v[cs]">[\s\S]*?<\/div>/)[0], flat = text => text.replace(/\s*(?:\n(?:\/\/ ?)?)\s*/g, " ");
    c.run();
    assert.equal(count(c.page(), mark), 1);
    if (root) for (const said of ["VERA CANARY", `PREVIEW ${require("../tools/canary/profile.json").version}<`]) assert.ok(mark.includes(said), said);
    const notice = flat(c.dashboard).match(/MIT License\. (Copyright \(c\) 2023 Phosphor Icons\. Permission is hereby granted.*?OTHER DEALINGS IN THE SOFTWARE\.)/)[1];
    assert.ok(flat(c.page()).includes(notice), "the whole notice, as the dashboard has it");
  });

  for (const [what, text, said] of [["no report.json", null, /report\.json is not there: run report\.cjs first/], ["a report.json that is cut off", '{"feature": "F", "items": [', /report\.json cannot be read \(.+\)/], ["a report.json that is no object", "[]", /report\.json is not finished \(lead, span, items, .+\): run report\.cjs until it prints ok:/],
    ["a report.json that waits for the hub's words", REPORT.replace('"checks":[]', '"checks":null'), /report\.json is not finished \(checks\): .+/], ["a follow-up without all its cells", REPORT.replace('"followUps":[]', '"followUps":[{"n":3,"title":"T","text":"x","when":"w","size":"s","evidence":"e","why":"y","recommend":"R"}]'), /report\.json is not finished \(group, leave, mark, undo, options, recommend of followUps 1\): .+/],
  ]) test(`${name}: with ${what} the script says so, and the page that is there stays`, t => {
    const c = closing(t, root), file = path.join(c.hub, "report.json"), before = "the page of an earlier run\n";
    fs.writeFileSync(path.join(c.hub, "closing.html"), before);
    if (text === null) fs.rmSync(file); else fs.writeFileSync(file, text);
    const r = c.run();
    assert.match(r.stdout, new RegExp(`^cannot build: ${said.source}\n$`));
    assert.deepEqual([r.status, r.stderr, c.page()], [2, "", before]);
  });

  test(`${name}: the close builds the page after each report, gives its link, and goes on without it`, () => {
    const steps = read(`${root}skills/hub/references/cleanup.md`).split("\n4. **The final report.**")[1], [report, rest] = steps.split("\n5. "), line = report.split("\n").find(l => l.includes("pages.cjs")) || "";
    assert.match(line, /each time it printed `ok:`.*`node <skill folder>\/scripts\/pages\.cjs <hub> closing`/);
    assert.match(line, /file:\/\/<hub>\/closing\.html/, "the link");
    assert.match(line, /On `cannot build:`.*go on/, "it never holds up the close");
    assert.equal((rest.match(/run `report\.cjs` again[^.]*\bthen build the page again\b/g) || []).length, 2, "after a link of an issue and after a deleted entry");
  });

  test(`${name}: the kept view and motion stand on <html> before the page is drawn, and who asked their system for less motion gets none`, t => {
    const c = closing(t, root);
    c.run();
    const page = c.page();
    assert.ok(page.includes('<script id="vw-first">'), "the page has the display settings");
    assert.ok(page.indexOf('<script id="vw-first">') < page.indexOf("<style"), "before the first sheet");
    assert.deepEqual(opened(page, null), ["high", "m"]);
    for (const view of ["s", "m", "r", "l"]) for (const motion of ["high", "mid", "off"]) {
      assert.deepEqual(opened(page, JSON.stringify({ motion, view })), [motion, view]);
      assert.deepEqual(opened(page, JSON.stringify({ motion, view }), true), ["off", view]);
    }
  });

  test(`${name}: a new run takes a sheet that the dashboard got since, and leaves out what only looks like one`, t => {
    const added = '<style id="new">main { color: $& $1 red; }</style>', c = closing(t, root, html => html.replace("</head>", () => `<!-- <style>/* taken out */</style> -->\n${added}\n</head>`).replace("</body>", () => '<script>const s = "<style>/* in a script */</style>";</script>\n</body>'));
    fs.writeFileSync(path.join(c.hub, "closing.html"), "the page of an older version");
    c.run();
    assert.equal(count(c.page(), added), 1, "the added sheet is in the page");
    assert.doesNotMatch(c.page(), /taken out|in a script|older version/);
  });

  const SETTINGS = /<script id="vw-first">[\s\S]*?<\/script>/, ICONS = /<svg id="si-set"[\s\S]*?<\/svg>/, twice = part => html => html.replace(part, m => m + "\n" + m);
  for (const [what, change, said] of [
    ["no display settings", html => html.replace(SETTINGS, ""), "templates/dashboard.html holds the script vw-first 0 times"],
    ["the display settings twice", twice(SETTINGS), "templates/dashboard.html holds the script vw-first 2 times"],
    ["no icons", html => html.replace(ICONS, ""), "templates/dashboard.html holds the svg si-set 0 times"],
    ["the icons twice", twice(ICONS), "templates/dashboard.html holds the svg si-set 2 times"],
    ["no sheet and no icons", html => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(ICONS, ""), "templates/dashboard.html holds a <style> sheet 0 times; templates/dashboard.html holds the svg si-set 0 times"],
  ]) test(`${name}: a dashboard with ${what} is refused by the part's name, and the page that is there stays`, t => {
    const c = closing(t, root, change), before = "the page of an older version\n";
    fs.writeFileSync(path.join(c.hub, "closing.html"), before);
    const r = c.run();
    assert.deepEqual([r.status, r.stdout, r.stderr], [2, `cannot build: ${said}\n`, ""]);
    assert.equal(c.page(), before);
    assert.deepEqual(fs.readdirSync(c.hub).sort(), ["closing.html", ...KEPT], "and no other file");
  });

  test(`${name}: a template without a part's place, or with one twice, is refused by its name`, t => {
    const c = closing(t, root, html => html), file = path.join(c.hub, "..", "..", "skills/hub/pages/closing.html");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("<!--ICONS-->\n", "").replace("<!--SHEETS-->", "<!--SHEETS-->\n<!--SHEETS-->"));
    const r = c.run();
    assert.deepEqual([r.status, r.stdout], [2, "cannot build: pages/closing.html holds the place SHEETS 2 times; pages/closing.html holds the place ICONS 0 times\n"]);
    assert.equal(c.page(), "");
  });

  test(`${name}: a folder that is no hub folder, a page that has no template and a call of another form are refused`, t => {
    const c = closing(t, root), empty = temp(t), before = fs.readdirSync(c.hub);
    for (const [args, said] of [
      [[empty, "closing"], `${empty} holds no state.js: give the folder of one hub`],
      [[path.join(empty, "none"), "closing"], `${path.join(empty, "none")} holds no state.js: give the folder of one hub`],
      [[c.hub, "../templates/doc"], `there is no page ../templates/doc: pages/ holds ${fs.readdirSync(path.join(ROOT, root, "skills/hub/pages")).filter(n => n.endsWith(".html")).map(n => n.slice(0, -5)).join(", ")}`],
      [[c.hub], "usage: pages.cjs <hub folder> <page>"], [[c.hub, "closing", "more"], "usage: pages.cjs <hub folder> <page>"], [["--help", "closing"], "usage: pages.cjs <hub folder> <page>"],
    ]) {
      const r = c.run(...args);
      assert.deepEqual([r.status, r.stdout, r.stderr], [2, `cannot build: ${said}\n`, ""], args.join(" "));
    }
    assert.deepEqual([fs.readdirSync(empty), fs.readdirSync(c.hub)], [[], before], "nothing is written");
  });

  test(`${name}: the page is put in place whole, and a write that fails leaves nothing behind`, t => {
    const c = closing(t, root), file = path.join(c.hub, "closing.html"), other = path.join(c.hub, "other name.html");
    fs.writeFileSync(file, "old");
    fs.linkSync(file, other);
    assert.equal(c.run().status, 0);
    assert.ok(fs.readFileSync(other, "utf8") === "old", "the old file is replaced, never written into");
    fs.rmSync(file);
    fs.mkdirSync(file);
    const r = c.run();
    assert.equal(r.status, 2);
    assert.match(r.stdout, /^cannot build: closing\.html cannot be written \(\w+\)\n$/);
    assert.deepEqual(fs.readdirSync(c.hub).sort(), ["closing.html", "other name.html", ...KEPT]);
  });

  test(`${name}: prune.cjs never offers the closing page of a closed hub for deletion`, t => {
    const hub = temp(t);
    fs.writeFileSync(path.join(hub, "state.js"), "window.HUB_STATE = {\n  closed: true\n};\n");
    for (const file of ["closing.html", "other.html"]) fs.writeFileSync(path.join(hub, file), Buffer.alloc(2 * 1024 * 1024, 1));
    const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/prune.cjs"), hub], { encoding: "utf8", timeout: 20000 });
    assert.deepEqual(r.stdout.split("\n").filter(l => l.startsWith("candidate:")), ["candidate: other.html: 2 MB in 1 file"]);
  });
}
