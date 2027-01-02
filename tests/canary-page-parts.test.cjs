"use strict";
// closing-page: the parts in pages/ that are no page of their own, the question ticket and what answers it, and how `pages.cjs` puts them into a page. A page of this test's own, with two
// questions and nothing of a hub's close, takes them, so that they are shown to work without the closing page. What the closing page does with them is in the tests of that page.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { draw, cssRules, DASHBOARD } = require("./page.cjs"), { copies } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), PAGES = "skills/hub/pages";
const PARTS = { TICKET_SHEET: "ticket.css", TICKET_SCRIPT: "ticket.js", NOTICE: "icons.txt" };
const count = (text, part) => text.split(part).length - 1, text = html => html.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const REPORT = JSON.stringify({ feature: "F", lead: "L", span: { began: "", merged: null }, ...Object.fromEntries(["items", "other", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"].map(k => [k, []])) });

const early = html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1]; // the display settings, as the head of a page sets them
const question = (n, more) => ({ n, title: `Question <${n}>`, text: `text${n}`, why: `why${n}`, recommend: "This", options: [{ name: "This", text: `this${n}` }, { name: "That", text: `that${n}` }], ...more });
// The small page: what it gives in PAGE is all that the shared script may know of it. `log` holds the presses that reached it. more: what a case gives in place of these.
const small = ({ questions = [question(1, { ask: true }), question(2)], data = "", more = "" } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Small</title>
<!--SETTINGS-->
<!--SHEETS-->
<style id="small">
<!--TICKET_SHEET-->
:root { --ph: #ff8674; --ph-rail: #f2ddd1; }
</style>
</head>
<body>
<!--NOTICE-->
<!--ICONS-->
<nav class="ph"><ol id="tabs"></ol><!--MARK--></nav>
<script type="application/json" id="data"><!--DATA${data}--></script>
<dialog id="end" aria-labelledby="end-t"></dialog>
<main id="app"></main>
<script>
const log = [], all = ${JSON.stringify(questions)};
const PAGE = {
  lang: "en", stage: 0, leads: [], secs: { ask: "Questions" }, art: { ask: "M3 3h18v18H3z" }, groups: [all], asks: all, bulk: e => !e.alone,
  kind: e => e.ask ? "Mine" : "Theirs", cells: e => [["When", e.text, "calc", "a place"]], filed: () => "",
  draft: { key: "small", of: "1" }, takes: () => true, given: e => e.answer, ready: () => true, sees: () => 0, alert: () => fail, line: ".how", go: "Begin",
  draw: () => sec("ask", left().length, list(0, ["Group", "small"])) + (PAGE.takes() ? dock(left().length) : ""),
  end: () => log.push("end"), acts: { other: k => log.push("other " + k) }, ${more}
};
<!--TICKET_SCRIPT-->
begin();
</script>
</body>
</html>
`;

function temp(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-parts-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
// The pages of this copy and the small one, as the script names them.
const named = (root, ...more) => [...fs.readdirSync(path.join(ROOT, root, PAGES)).filter(n => n.endsWith(".html")).map(n => n.slice(0, -5)), ...more].sort().join(", ");
// A copy of what the script reads, which a case may spoil, and a folder to build into, which holds the named files alone.
function skill(t, root, { page, files = {} } = {}) {
  const dir = temp(t), hub = path.join(dir, "hub"), at = name => path.join(dir, PAGES, name);
  for (const part of [DASHBOARD, ...["pages", "statefile", "asked"].map(name => `skills/hub/scripts/${name}.cjs`), PAGES]) fs.cpSync(path.join(ROOT, root, part), path.join(dir, part), { recursive: true });
  fs.mkdirSync(hub);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(hub, name), text);
  if (page) fs.writeFileSync(at("small.html"), page);
  return { at, hub, built: name => { const file = path.join(hub, `${name}.html`); return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""; }, file: name => path.relative(ROOT, path.join(hub, `${name}.html`)), change: (name, by) => fs.writeFileSync(at(name), by(fs.existsSync(at(name)) ? fs.readFileSync(at(name), "utf8") : "")),
    run: (name, folder = hub) => { const r = spawnSync(process.execPath, [path.join(dir, "skills/hub/scripts/pages.cjs"), folder, name], { encoding: "utf8", timeout: 20000 }); return [r.status, r.stdout, r.stderr]; } };
}
const HUB = { "state.js": 'window.HUB_STATE = { lang: "en", repo: "acme/app" };\n', "report.json": REPORT };

// The small page as a browser has it, with nothing moving.
async function open(t, root, o, { stored = {} } = {}) {
  const s = skill(t, root, { page: small(o) }), tabs = { innerHTML: "" };
  assert.deepEqual(s.run("small"), [0, "ok: small.html\n", ""]);
  const p = await draw(s.file("small"), { calm: true, stored, parts: { tabs }, early });
  Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
  const li = n => p.html().split(/(?=<li class="tn-ask)/).find(x => x.includes(`data-n="${n}"`)), one = (html, re) => text((html.match(re) || ["", ""])[1]);
  return { p, li, tabs: () => tabs.innerHTML, log: () => p.run("log.join()"), gave: (...of) => of.map(n => one(li(n), /<div class="got">([\s\S]*?)<\/div>/).replace(/ Change the answer$/, "")), opened: () => [...p.html().matchAll(/<li class="[^"]*\bopen\b[^"]*" data-n="(\d+)"/g)].map(m => Number(m[1])),
    button: () => { const m = p.html().match(/<button [^>]*class="big"([^>]*)>(.*?)<\/button>/); return m && [text(m[2]), !m[1].includes("disabled")]; }, dock: () => one(p.html(), /<footer class="dock"><div><p[^>]*>(.*?)<\/p>/), rest: () => one(p.html(), /<span class="rec-w">(.*?)<\/span>/),
    press: (n, what, k) => { p.press({ "button, a": {}, "[data-do]": { dataset: { do: what, k }, classList: { add() {} } }, ".dz": n && { dataset: { n: String(n) } } }); return p.settle(); },
    type: (n, value) => { for (const l of p.listeners.filter(l => l.type === "input")) l.fn({ target: { value, closest: q => q === ".dz" ? { dataset: { n: String(n) } } : q === "[data-own]" ? {} : null } }); } };
}

// The names a script uses: no comment, no string, no text of a template, no property and no key. What it gives a value itself is its own.
function names(js) {
  const used = new Set(), deep = [];
  let last = "";
  for (let k = 0; k < js.length;) {
    const rest = js.slice(k), skip = rest.match(/^(?:\/\/.*|\/\*[\s\S]*?\*\/|\s+|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\d[\w.]*)/) || (/[(,=:?&|!{;]/.test(last) && rest.match(/^\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\]|\\.)*\])+\/\w*/)), word = rest.match(/^[A-Za-z_$][\w$]*/);
    if (rest[0] === "`" || rest[0] === "}" && deep.at(-1) === "`") { if (rest[0] === "}") deep.pop(); k++; while (js[k] !== "`" && !(js[k] === "$" && js[k + 1] === "{")) k += js[k] === "\\" ? 2 : 1; if (js[k] === "$") { deep.push("`"); k += 2; last = "{"; } else { k++; last = '"'; } continue; }
    if (skip) { k += skip[0].length; continue; }
    if (word) { if (last !== "." && !(/^\w+\s*:(?!:)/.test(rest) && /[{,]/.test(last))) used.add(word[0]); k += word[0].length; last = word[0]; continue; }
    if (rest.startsWith("...")) { k += 3; last = "("; continue; }
    if (rest[0] === "{") deep.push("{"); else if (rest[0] === "}") deep.pop();
    last = rest[0]; k++;
  }
  return [...used].filter(name => !new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")} = `).test(js));
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: a built page holds each part of pages/ once, as it stands there, and every part has its place in it`, t => {
    const s = skill(t, root, { page: small(), files: HUB }), parts = fs.readdirSync(path.join(ROOT, root, PAGES)).filter(n => !n.endsWith(".html"));
    assert.deepEqual(parts.sort(), Object.values(PARTS).sort(), "the files that are no page");
    for (const page of ["closing", "small"]) {
      assert.deepEqual(s.run(page), [0, `ok: ${page}.html\n`, ""]);
      for (const part of parts) assert.equal(count(s.built(page), fs.readFileSync(s.at(part), "utf8").trimEnd()), 1, `${part} in ${page}.html`);
      assert.doesNotMatch(s.built(page), /<!--[A-Z_]+\b/, "no place is left");
    }
  });

  test(`${name}: a part of pages/ that is missing, and a place that is missing or there twice, is named, and nothing is written`, t => {
    const s = skill(t, root, { files: HUB }), whole = Object.fromEntries(["closing.html", ...Object.values(PARTS)].map(file => [file, fs.existsSync(s.at(file)) ? fs.readFileSync(s.at(file), "utf8") : ""]));
    for (const [place, file] of Object.entries(PARTS)) for (const [what, spoil, said] of [["no file", () => fs.rmSync(s.at(file), { force: true }), `pages/${file} is not there`],
      ["no place", () => s.change("closing.html", html => html.replace(`<!--${place}-->`, "")), `pages/closing.html holds the place ${place} 0 times`], ["the place twice", () => s.change("closing.html", html => html.replace(`<!--${place}-->`, m => `${m}\n${m}`)), `pages/closing.html holds the place ${place} 2 times`]]) {
      spoil();
      assert.deepEqual(s.run("closing"), [2, `cannot build: ${said}\n`, ""], `${place}: ${what}`);
      assert.deepEqual(fs.readdirSync(s.hub).sort(), Object.keys(HUB).sort(), `${place}: ${what}`);
      for (const [name, text] of Object.entries(whole)) fs.writeFileSync(s.at(name), text);
    }
    for (const file of Object.values(PARTS)) fs.rmSync(s.at(file), { force: true });
    assert.deepEqual(s.run("closing"), [2, "cannot build: pages/ticket.css is not there; pages/icons.txt is not there; pages/ticket.js is not there\n", ""], "all of them at once");
  });

  test(`${name}: a file of pages/ that is no page is refused as one, and is not among the pages`, t => {
    const s = skill(t, root, { page: small(), files: HUB });
    for (const file of Object.values(PARTS)) for (const asked of [file, file.split(".")[0]]) assert.deepEqual(s.run(asked), [2, `cannot build: ${asked} is a part that pages take, and no page: pages/ holds ${named(root, "small")}\n`, ""]);
    assert.deepEqual(s.run("none"), [2, `cannot build: there is no page none: pages/ holds ${named(root, "small")}\n`, ""]);
    assert.deepEqual(fs.readdirSync(s.hub).sort(), Object.keys(HUB).sort());
  });

  test(`${name}: a page names what it needs of the folder: it is built without the rest, gets what it named and no more, and the script says what is missing`, t => {
    const s = skill(t, root), put = (needs, files) => { s.change("small.html", () => small({ data: needs })); fs.rmSync(s.hub, { recursive: true }); fs.mkdirSync(s.hub); for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(s.hub, file), text); };
    const data = () => JSON.parse(s.built("small").match(/id="data">([\s\S]*?)<\/script>/)[1]), report = JSON.parse(REPORT);
    for (const [needs, gets] of [["", {}], [" state.js", { lang: "en", repo: "acme/app" }], [" report.json", { asked: "", report }], [" state.js report.json", { lang: "en", repo: "acme/app", asked: "", report }]]) {
      const files = Object.fromEntries(Object.entries(HUB).filter(([file]) => needs.includes(file)));
      put(needs, files);
      assert.deepEqual(s.run("small"), [0, "ok: small.html\n", ""], `it needs${needs || " nothing"}`);
      assert.deepEqual({ ...data(), ...("asked" in gets && { asked: "" }) }, gets, `it needs${needs || " nothing"}`);
      for (const [file, said] of [["state.js", `${s.hub} holds no state.js: give the folder of one hub`], ["report.json", "report.json is not there: run report.cjs first"]]) if (needs.includes(file)) {
        put(needs, Object.fromEntries(Object.entries(files).filter(([f]) => f !== file)));
        assert.deepEqual([s.run("small"), s.built("small")], [[2, `cannot build: ${said}\n`, ""], ""], `it needs${needs}, without ${file}`);
      }
    }
    put(" state.js other.json", { ...HUB, "other.json": "{}" });
    assert.deepEqual(s.run("small"), [2, "cannot build: pages/small.html needs other.json, and this script reads only state.js, report.json, start-page.json\n", ""]);
  });

  test(`${name}: on a page that is not the closing page a question is answered, taken as recommended and taken back, and only its own button goes on`, async t => {
    const at = await open(t, root);
    assert.deepEqual([at.opened(), at.gave(1, 2), at.button(), at.rest()], [[1], ["", ""], ["2 decisions are left", false], "All 2 left as recommended"]);
    assert.match(at.li(1), /<button type="button" class="ask-q" aria-expanded="true">Question &lt;1&gt;<\/button>[\s\S]*<dt>When <span class="cf w">Calculated<\/span><\/dt><dd>text1 <small>a place<\/small><\/dd>[\s\S]*<span class="on-l">This<i class="tag">Recommended<\/i><\/span>/, "what the page gives stands on the ticket, and the mark right after the name");
    assert.deepEqual([/class="tn-ask dz open"/.test(at.li(1)), /class="tn-ask dz t2"/.test(at.li(2)), [1, 2].map(n => text(at.li(n).match(/class="kd">(.*?)<\/small>/)[1]))], [true, true, ["Mine", "Theirs"]]);
    await at.press(1, "pick", 1); await at.press(0, "end");
    assert.deepEqual([at.gave(1, 2), at.opened(), at.log()], [["That recommended: This", ""], [2], ""], "the next one opens, and the button waits for it");
    await at.press(1, "redo"); await at.press(2, "rec");
    assert.deepEqual([at.gave(1, 2), at.opened()], [["", "This as recommended"], [1]]);
    await at.press(1, "pick", 0); await at.press(2, "redo"); await at.press(0, "all");
    assert.deepEqual([at.gave(1, 2), at.button(), at.rest(), at.log()], [["This same as recommended", "This as recommended"], ["Begin", true], "Take back the answers as recommended", ""], "no such press goes on");
    await at.press(0, "back");
    assert.deepEqual([at.gave(1, 2), at.button()], [["This same as recommended", ""], ["1 decision is left", false]], "the last press on several is taken back, and no other answer");
    await at.press(0, "group", 0); await at.press(0, "end"); await at.press(0, "other", "x");
    assert.deepEqual([at.gave(2), at.log(), at.p.posts], [["This as recommended"], "end,other x", []], "the page says what its own buttons do, and the shared script sends nothing");
  });

  test(`${name}: a press on several leaves open what the page keeps out of it and what has words of the developer's own, and the foot names the first and says of the second that it has some`, async t => {
    const at = await open(t, root, { questions: [question(1, { ask: true, alone: true }), question(2)] });
    at.type(2, "Mind"); await at.press(0, "all");
    assert.deepEqual([at.gave(1, 2), at.rest(), at.dock()], [["", ""], "", "Decided 0 / 2 1 with your own words is yours to decide To decide one by one: 1 Mine"]);
    at.type(2, "");
    assert.equal(at.rest(), "The other one as recommended");
    await at.press(0, "all");
    assert.deepEqual([at.gave(1, 2), at.opened(), at.button(), at.rest(), at.dock()], [["", "This as recommended"], [1], ["1 decision is left", false], "Take back the answers as recommended", "Decided 1 / 2 To decide one by one: 1 Mine"]);
    at.type(1, "Why");
    assert.equal(at.dock(), "Decided 1 / 2 To decide one by one: 1 Mine", "named once, also with words of its own");
    await at.press(1, "pick", 0);
    assert.deepEqual([at.gave(1), at.button()], [["This same as recommended Why"], ["Begin", true]]);
  });

  // WebKit measures a field that is sized by its content one line too low where its hint wraps. A copy of the hint that nobody sees or hears lies in the same place, and the two are as high as the higher one.
  test(`${name}: the field for own words is as high as its hint in every browser: a copy of the hint, set as the field is, stands behind it on each page`, async t => {
    const first = await open(t, root), pages = path.join(ROOT, root, PAGES), rule = selector => cssRules(fs.readFileSync(path.join(pages, "ticket.css"), "utf8")).filter(r => !r.at.length && r.selector === selector).map(r => r.body).join(" "), has = (selector, ...of) => { for (const text of of) assert.ok(rule(selector).includes(text), `${selector} { ${text} }`); };
    const [, copy, attrs] = first.li(1).match(/<span class="own-w" data-hint="([^"]+)"><textarea ([^>]*)>[^<]*<\/textarea><\/span>/) || [];
    assert.ok(copy, "the field stands in a place of its own, with its hint"); assert.ok(attrs.includes(`placeholder="${copy}"`) && attrs.includes('rows="1"'));
    assert.deepEqual(fs.readdirSync(pages).filter(n => n !== "ticket.js" && fs.readFileSync(path.join(pages, n), "utf8").includes("<textarea")), [], "no page writes a field without it"); assert.equal(count(fs.readFileSync(path.join(pages, "ticket.js"), "utf8"), "<textarea"), 1);
    has(".own-w", "display: grid;", "grid-template-columns: minmax(0, 1fr);"); has(".own-w::after", "content: attr(data-hint);", "visibility: hidden;", "white-space: pre-wrap;", "overflow-wrap: break-word;"); for (const one of [".own-w > *", ".own-w::after"]) has(one, "grid-area: 1 / 1;");
    for (const prop of ["padding", "border", "font"]) { const of = selector => rule(selector).match(new RegExp(`(?:^|[;\\s])${prop}: ([^;]+);`))?.[1]; assert.ok(of("textarea.own")); assert.equal(of(".own-w::after"), of("textarea.own"), prop); }
  });

  test(`${name}: the draft is kept where the page says and for the questions it says, and a page that takes no answer shows what was given`, async t => {
    const stored = {}, first = await open(t, root, {}, { stored });
    first.type(2, "Why"); await first.press(1, "pick", 1);
    assert.deepEqual(Object.keys(stored), ["small"]);
    assert.deepEqual([(await open(t, root, {}, { stored })).gave(1, 2), (await open(t, root, { more: 'draft: { key: "small", of: "2" }' }, { stored })).gave(1, 2), (await open(t, root, { more: 'draft: { key: "other", of: "1" }' }, { stored })).gave(1, 2)], [["That recommended: This", ""], ["", ""], ["", ""]]);
    const shut = await open(t, root, { more: 'takes: () => false, given: e => e.n === 1 ? { option: "This", by: "recommended" } : null' }, { stored });
    assert.deepEqual([shut.gave(1, 2), shut.p.html().includes("data-do")], [["This as recommended", ""], false]);
  });

  test(`${name}: what another tab decided is shown at once by a page that has read what it shows, as the closing page has once it read state.js, and else at its next reading`, async t => {
    const q = question(1), entry = { ...q, options: q.options.map((o, k) => ({ ...o, does: ["work", "later"][k] })), of: [], group: "bug", when: "w", leave: "l", size: "s", evidence: "e", mark: "seen", undo: false }, s = skill(t, root, { files: { "state.js": 'window.HUB_STATE = { lang: "en", repo: "acme/app", closing: { left: 1 } };\n', "report.json": JSON.stringify({ ...JSON.parse(REPORT), followUps: [entry] }) } });
    assert.deepEqual(s.run("closing"), [0, "ok: closing.html\n", ""]);
    const textContent = s.built("closing").match(/id="report">([\s\S]*?)<\/script>/)[1], { asked } = JSON.parse(textContent);
    for (const state of [null, { closing: { left: 1 } }]) {
      const kept = {}, p = await draw(s.file("closing"), { state, live: { asked }, calm: true, stored: kept, parts: { tabs: {}, report: { textContent } }, early }), shows = () => p.html().includes('class="got"');
      Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
      kept["vera-close-/closing.html"] = JSON.stringify({ asked, said: { 1: { option: "That", by: "self" } } }); p.tell("storage");
      assert.equal(shows(), !!state, `state.js was read: ${!!state}`);
      await p.tick();
      assert.equal(shows(), true, "its next reading shows it in any case");
    }
  });

  test(`${name}: the tabs of the three stages mark the page's own and lead where the page says, in both languages`, async t => {
    for (const [lang, said] of [["en", ["Start", "Development a walkthrough for each PR", "Close"]], ["ko", ["시작", "개발 PR마다 워크스루", "마무리"]]]) for (const [stage, leads] of [[0, []], [1, ["start.html"]], [2, ["", "dashboard.html"]]]) {
      const at = await open(t, root, { more: `lang: "${lang}", stage: ${stage}, leads: ${JSON.stringify(leads)}` }), tabs = at.tabs().split("</li>").slice(0, -1);
      assert.deepEqual([tabs.map(text), tabs.map(x => (x.match(/href="(.*?)"/) || ["", ""])[1]), tabs.map(x => x.includes('<li class="on" aria-current="step"><span>'))], [said, [0, 1, 2].map(i => leads[i] || ""), [0, 1, 2].map(i => i === stage)]);
      await at.press(1, "pick", 1); await at.press(0, "all");
      assert.doesNotMatch(text(at.p.html() + at.tabs()), /undefined|null|NaN|\[object/);
      assert.equal(at.p.ctx.document.documentElement.lang, lang);
    }
  });

  test(`${name}: a question shows a short name of its own, and a tab that leads nowhere when its stage opens, each only where the page gives one`, async t => {
    const at = await open(t, root, { questions: [question(1, { name: "Level <1>" }), question(2)], more: 'leads: ["", "dashboard.html"], soon: ["", "never", "after the merges"]' }), none = await open(t, root), nm = [1, 2].map(n => text((at.li(n).match(/<b class="nm">(.*?)<\/b>/) || ["", ""])[1]));
    assert.deepEqual([nm, /class="ask-q"[^>]*><b class="nm">/.test(at.li(1)), none.p.html().includes('class="nm"')], [["Level <1>", ""], true, false]);
    assert.deepEqual([at, none].map(x => x.tabs().split("</li>").slice(0, -1).map(text)), [["Start", "Development a walkthrough for each PR", "Close after the merges"], ["Start", "Development a walkthrough for each PR", "Close"]]);
  });

  test(`${name}: the shared script names nothing that only the closing page has`, async t => {
    const s = skill(t, root, { page: small(), files: HUB }), page = async (name, parts = {}) => { assert.equal(s.run(name)[0], 0); const p = await draw(s.file(name), { calm: true, parts: { tabs: { innerHTML: "" }, ...parts }, early }); return word => { try { return p.run(`typeof ${word}`) !== "undefined"; } catch { return false; } }; }; // a keyword is no name
    s.run("closing");
    const inSmall = await page("small"), inClosing = await page("closing", { report: { textContent: s.built("closing").match(/id="report">([\s\S]*?)<\/script>/)[1] } }), used = names(fs.readFileSync(s.at("ticket.js"), "utf8"));
    assert.ok(used.length > 40 && ["PAGE", "turn", "VIEW"].every(w => used.includes(w) || inSmall(w)), `its names were found: ${used.length}`);
    assert.ok(["S", "L", "R", "asked", "handed", "mode"].every(w => inClosing(w) && !inSmall(w)), "and what is the closing page's own");
    assert.deepEqual(used.filter(w => inClosing(w) && !inSmall(w)), []);
  });
}
