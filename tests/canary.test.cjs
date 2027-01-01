require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");
const { ROLLUPS, livePrs } = require("./helpers.cjs");
const { stableHas } = require("./channel.cjs");
const root = path.resolve(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const CANARY = "canary/skills/hub";
let folder = CANARY; // the skill that hub() reads: a case of `both` sets it, and every other case reads Canary
const hub = f => read(folder + "/" + f);
// What the two channels share. Canary is built from Stable, so each of these cases runs on both.
const both = (name, fn) => {
  for (const [channel, dir] of [["Stable", "skills/hub"], ["Canary", CANARY]]) test(`${channel}: ${name}`, async t => {
    folder = dir;
    try { await fn(t); } finally { folder = CANARY; }
  });
};

test("Canary is a separate opt-in marketplace package and updates only itself", () => {
  const plugins = JSON.parse(read(".claude-plugin/marketplace.json")).plugins;
  assert.deepEqual(plugins.map(p => [p.name, p.source]), [["vera", "./"], ["vera-canary", "./canary"]]);
  assert.equal(JSON.parse(read("canary/.claude-plugin/plugin.json")).version, hub("VERSION").trim());
  assert.match(hub("scripts/latest.cjs"), /main\/canary\/\.claude-plugin\/plugin\.json/);
  assert.doesNotMatch(hub("scripts/latest.cjs"), /vera@mco/);
  assert.match(hub("SKILL.md"), /vera-canary:hub/);
  assert.doesNotMatch(hub("SKILL.md"), /\/_hub\//);
  assert.match(hub("SKILL.md"), /\/_hub-canary\//);
  assert.match(read("skills/hub/SKILL.md"), /scripts\/findhub\.cjs <root>\/_hub\/`/);
  for (const file of ["SKILL.md", "references/cleanup.md", "references/staging.md"]) {
    assert.match(hub(file), /scripts\/findhub\.cjs <root>\/_hub-canary\/`/);
    assert.doesNotMatch(hub(file), /findhub\.cjs <root>\/_hub\b(?!-canary\/)/);
  }
  assert.match(hub("templates/sync.cjs"), /"vera-canary-hubs"/);
  for (const file of ["dashboard.html", "walkthrough.html"]) assert.match(hub("templates/" + file), /VERA CANARY/);
});

// The marketplace and the plugin list show this sentence. It named the tickets and the interactive walkthroughs after both had moved to Stable (#315).
test("the preview's manifest and its marketplace entry describe what the preview tests now, not what Stable has since", () => {
  const said = "Opt-in Vera preview with a hub that shows what it is doing and is woken when it falls behind, and with pages that are easier to read and answer";
  assert.equal(JSON.parse(read("canary/.claude-plugin/plugin.json")).description, said);
  assert.equal(JSON.parse(read(".claude-plugin/marketplace.json")).plugins.find(p => p.name === "vera-canary").description, said, "the marketplace entry");
});

// Stable takes a feature over from Canary as a patch. A name of Canary in it would send a stable hub to Canary's folders,
// or its user to the wrong plugin.
test("nothing that Stable ships names Canary", () => {
  const files = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(dir + "/" + e.name) : [dir + "/" + e.name]), found = [];
  // One comment gives a name with a hyphen as an example, and means no channel.
  const example = ["skills/hub/templates/dashboard.html", '"Vera-canary" and "auth/login" are names of their own.'];
  for (const file of [...files("skills"), ...files("hooks")]) read(file).split("\n").forEach((line, i) => {
    if ((/canary/i.test(line) || line.includes("PREVIEW")) && !(file === example[0] && line.endsWith(example[1]))) found.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  assert.deepEqual(found, []);
});

// And the other way: a sentence of Canary that names Stable's folder beside its own sends the hub to a place that is not there.
test("nothing that Canary ships names the hub folder of Stable", () => {
  const files = ["canary/skills/hub", "canary/hooks"].flatMap(dir => fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => path.relative(root, path.join(e.parentPath, e.name)));
  assert.ok(files.includes("canary/skills/hub/references/staging.md") && files.includes("canary/hooks/hooks.json"), "it reads both trees");
  assert.deepEqual(files.flatMap(file => [...read(file).matchAll(/.{0,40}_hub(?!-canary).{0,40}/g)].map(m => `${file}: ${m[0]}`)), []);
});

const quiet = (o = {}) => ({ v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy: "low", updatedAt: "2026-12-23 10:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], log: [], decisions: [], workers: [], ask: "",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "A", title: "Title A", status: "merged", phases: 8, pr: 1 }, { id: "B", title: "Title B", status: "active", phases: 2 }] }], ...o });

// The pages came from Canary, where the strip with the channel's mark holds the header off the top of the window. Stable
// has no strip, so its header stood flush against the edge, with the ticket's upper notch cut in half (2026-12-24).
// The room over a page's content is the last word its rules for body say about the top padding.
const headRoom = page => [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].flatMap(style => [...style[1].matchAll(/(?<=^|[}\n])body *\{([^}]*)\}/g)])
  .flatMap(rule => [...rule[1].matchAll(/(?:^|;) *padding(?:-top)?: *([^ ;]+)/g)]).map(said => said[1]).pop() || "0";
test("Stable's pages keep room over their header, and on Canary the channel's mark is that room", () => {
  for (const file of ["dashboard.html", "walkthrough.html"]) {
    const [stable, canary] = ["skills/hub", CANARY].map(dir => read(`${dir}/templates/${file}`));
    assert.doesNotMatch(stable, /id="vc"/);
    assert.equal(headRoom(stable), "20px", `Stable's ${file}: room over the header`);
    assert.match(canary, /#vc\{[^}]*height:36px[\s\S]*<div id="vc">/);
    assert.equal(headRoom(canary), "0", `Canary's ${file}: the strip and no room of the page's own`);
  }
});

// The facts under the title stood on one line at every width: in a narrow window the repository, the start and the branch were cut inside a letter, since an ellipsis does nothing on a flex box (#473).
both("the facts under the title break into two lines, and only a long name ends in an ellipsis", async () => {
  const page = hub("templates/dashboard.html"), at = new Date().toISOString(), two = n => String(n).padStart(2, "0"), began = new Date(2026, 11, 27, 10, 24);
  const facts = async (state, live = {}) => (await drawPage(quiet(state), { at, workers: {}, prs: {}, ...live })).match(/<div class="facts">(.*?)<\/div>/)[1].replace(/<svg.*?<\/svg>/g, "");
  const items = base => [{ name: "Lane", countsAsPr: true, items: [{ id: "B", title: "Title B", status: "active", phases: 2, base }] }];
  const day = `${two(began.getMonth() + 1)}/${two(began.getDate())}`, runs = `<span class="runs"><span title="Started: ${day} 10:24"><b><span class="day">${day} </span>10:24</b></span><span title="Autonomy">Autonomy <b>low</b></span></span>`;
  // Where the run lives stands in one group, when it began and how it runs in the other. What a narrow page leaves out, a title says.
  const lives = (branch, cls = "") => `<span class="lives"><a class="repo" href="https://github.com/acme/app" target="_blank" rel="noopener" title="acme/app"><span><span class="own">acme/</span>app</span></a><span${cls} title="Base branch: ${branch}"><b>${branch}</b></span></span>`;
  assert.equal(await facts({ repo: "acme/app", lanes: items("main") }, { startedAt: began.toISOString() }), lives("main", ' class="whole"') + runs, "a short branch is never cut");
  assert.equal(await facts({ repo: "acme/app", lanes: items("feat/saved-searches") }, { startedAt: began.toISOString() }), lives("feat/saved-searches") + runs);
  assert.equal(await facts({}), '<span class="runs"><span title="Autonomy">Autonomy <b>low</b></span></span>', "no empty group without a repository and a branch");
  // The groups break where they do not fit, at any length of a name; the ellipsis stands on the box of the text, inside each flex box.
  assert.match(page, /\n\.facts \{ display: flex; flex-wrap: wrap; [^}]*\}/);
  assert.match(page, /\n\.facts > \* \{ display: flex; [^}]*min-width: 0; max-width: 100%; \} \.facts \.runs \{ flex-wrap: wrap; \}/);
  assert.ok(page.includes(".facts .lives > * > :is(span, b) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }"));
  assert.ok(page.includes(".facts .lives > .whole { flex: none; }"));
  assert.doesNotMatch(page, /\.facts[^{}]*\{[^}]*flex-wrap: nowrap|\.facts > [^{}]*\{[^}]*overflow: hidden/, "no rule holds them on one line, or cuts a group: what the level opens hangs out of it");
  // The level's button takes the place of the level alone, not of its group.
  assert.ok(page.includes('plain.closest(".facts span")'));
});

both("the dashboard's header is one ticket, and a bar of one line takes over once it scrolled away", async () => {
  const page = hub("templates/dashboard.html"), at = new Date().toISOString();
  const html = await drawPage(quiet({ project: "Billing", title: "Billing · Refunds", decisions: [{ id: "Q1", status: "open", text: "Now?", options: ["Yes", "No"] }] }), { at, stateAt: at, workers: {}, prs: {} });
  const [ticket, bar] = [html.slice(0, html.indexOf('<div class="mini">')), html.slice(html.indexOf('<div class="mini">'), html.indexOf('id="requests"'))];
  // The run's three figures stand on the stub, and the project is not said twice.
  assert.match(ticket, /<div class="figs"><b class="pct" aria-hidden="true">62%<\/b><div>(?:<div class="bot [^>]*>.*?<b class="bx"><\/b><\/div>)?<span>Steps <b>10<i>\/16<\/i><\/b><\/span><span>Merged <b>1<i>\/2<\/i><\/b><\/span><\/div><\/div>/);
  assert.match(ticket, /<div class="identity"><b>Billing<\/b>Refunds<\/div><div class="facts"><span class="runs"><span title="Autonomy"><svg [^>]*>.*?<\/svg>Autonomy <b>low<\/b><\/span><\/span><\/div><a class="next" href="#requests"><span>Q1 · /);
  assert.match(bar, /<b class="pct">62%<\/b><span class="name" title="Billing · Refunds"><small>Billing<\/small><span>Refunds<\/span><\/span><span class="sync">.*<a class="todo" href="#requests">To do 1 ↘<\/a>/);
  // Only a separator after the project's name makes it a prefix.
  for (const [project, title, want] of [["Notify", "Notify me later", "<b>Notify</b>Notify me later"], ["Notify", "Notify", "Notify"], ["Notify", "Notify: quiet hours", "<b>Notify</b>quiet hours"], ["Notify", "Notify · ", "<b>Notify</b>Notify · "],
    ["Vera", "Vera-canary dashboard", "<b>Vera</b>Vera-canary dashboard"], ["auth", "auth/login flow", "<b>auth</b>auth/login flow"], ["Vera", "Vera - dashboard", "<b>Vera</b>dashboard"]])
    assert.ok((await drawPage(quiet({ project, title }), { at, workers: {}, prs: {} })).includes(`<div class="identity">${want}</div>`), title);
  // With no pull request yet there are no figures, and with nothing to do no link.
  const bare = await drawPage(quiet({ lanes: [] }), { at, workers: {}, prs: {} });
  assert.doesNotMatch(bare, /class="figs"|class="pct"|class="next"|class="todo"|class="prog"/);
  // On the bar, merged work is yellow like the percentage, and work reached but not merged is the text colour.
  assert.match(page, /\.prog-done \{ background: var\(--good\); \}\n\.prog-move \{ background: var\(--clay\); \}/);
  // The bar shows only while the ticket is out of the window, and a jump inside the page lands below it.
  assert.match(page, /mini\.classList\.toggle\("on", BAR = top\.getBoundingClientRect\(\)\.bottom <= 0\)/);
  // A redraw draws it where it was: a bar that slid in again every 30 seconds would pull the eye.
  assert.match(page, /<div class="mini\$\{BAR \? " on" : ""\}">/);
  // A long sync error gives way in the bar, never the to-do link and the documents after it.
  assert.match(page, /\.mini \.sync \{ flex: 0 1 auto; max-width: 45%; flex-wrap: nowrap; overflow: hidden; white-space: nowrap; \}/);
  // The redraw gives the keyboard's focus back, to a button and to a link.
  // (the next test shows it)
  assert.match(page, /html \{ scroll-padding-top: 72px; \}/);
  // Nothing in the ticket is cut with an ellipsis: a narrow side panel wraps it. The hub's mascot shortens the lines beside the stub
  // in place of wrapping them, so that the stub keeps its height: its two rules are its own (tests/canary-hub-bot.test.cjs), and the title still wraps.
  const css = page.split("\n").filter(line => /^\.(top|ticket|identity|pulse|about|pct|figs|next|prog)\b/.test(line) && !/^\.about \.(pulse:not\(:has\(\.pill\)\), \.about|next span)/.test(line)).join("\n");
  assert.doesNotMatch(css, /text-overflow|overflow: hidden/);
});

// What had the focus is found again by what it does and on which row: by its place in the list, Enter could approve the next to-do.
both("a redraw of the dashboard keeps the focus on the same button, and a scroll brings the bar", async () => {
  const at = new Date().toISOString();
  // A few buttons and links as the page would find them: in a section or the bar, on a row, by text, link, or data.
  const el = ({ section = "requests", label, bar, row, first, text = "", href, open, focus, title }) => {
    const e = { dataset: { ...(open && { open }), ...(focus && { focus }) }, textContent: text, focused: 0, focus() { e.focused++; }, getAttribute: () => href,
      matches: sel => sel.startsWith("a[href], button") || (sel === "a[href]" && !!href) || (sel === ".t .sess" && !!title),
      closest: sel => sel === ".mini" ? (bar ? {} : null) : sel === "section" ? (label ? { id: "", getAttribute: () => label } : { id: section }) : row ? { querySelector: q => /\.stub b/.test(q) ? { textContent: row } : first ? { childNodes: [].concat(first).map(textContent => ({ textContent })).concat({ textContent: "2 min ago", matches: sel => sel === ".opts" }) } : null } : null };
    return e;
  };
  const merge = { row: "N1", text: "Merge N1" }, need = { row: "01", first: "Log in", text: "Done" };
  const cases = [
    [merge, [el({ row: "N2", text: "Merge N2" }), el(merge)], 1],
    [need, [el({ row: "01", first: "Rotate the key", text: "Done" })], -1], // another task has its number now
    [{ row: "CODE-N1", first: ["CODE-N1", " Adds the rule."], text: "Approve" }, [el({ row: "CODE-N1", first: ["CODE-N1", " Adds its test."], text: "Approve" })], -1], // the next change waits under the same name
    [{ row: "CODE-N1", first: ["CODE-N1", " Adds the rule."], text: "Approve" }, [el({ row: "CODE-N1", first: ["CODE-N1", " Adds the rule."], text: "Approve" })], 0],
    [{ label: "Steps", href: "#i-N1" }, [el({ label: "Status", href: "#i-N1" }), el({ label: "Steps", href: "#i-N1" })], 1],
    [{ section: "agents", row: "N1", focus: "N1", text: "Open session" }, [el({ section: "agents", row: "N2", focus: "N2", text: "Open session" }), el({ section: "agents", row: "N1", focus: "N1", text: "Open session" })], 1],
    [{ section: "flow", row: "N1", focus: "N1", title: true }, [el({ section: "flow", row: "N1", focus: "N1" }), el({ section: "flow", row: "N1", focus: "N1", title: true })], 1], // a card's id and its title open the same session
    [{ section: "flow", row: "N1", href: "walkthrough.html?w=N1-w1" }, [el({ row: "N1", href: "walkthrough.html?w=N1-w1" }), el({ section: "flow", row: "N1", href: "walkthrough.html?w=N1-w1" })], 1],
    [{ bar: true, open: "docs" }, [el({ open: "docs" }), el({ bar: true, open: "docs" })], 1],
  ];
  for (const [had, after, want] of cases) {
    await drawPage(quiet({}), { at, workers: {}, prs: {} }, [], true, { had: el(had), after });
    assert.deepEqual(after.map(e => e.focused), after.map((_, k) => k === want ? 1 : 0), JSON.stringify(had));
  }
  // The ticket leaves the window: the bar comes, and the next draw has it in place already.
  const seen = { bottom: 40, on: null }, html = await drawPage(quiet({}), { at, workers: {}, prs: {} }, [], true, { scroll: seen });
  assert.deepEqual([seen.first, seen.on], [false, true]);
  assert.match(html, /<div class="mini on">/);
  assert.match(hub("templates/dashboard.html"), /\.mini:not\(\.on\) \.unfold \{ visibility: hidden; \}/, "a list left open in the hidden bar takes no Tab");
});

// "Live · just now" could never say anything else while the sync ran (2026-12-23).
both("the dashboard's signal moves with a new reading, and says how long the readings have stopped", async () => {
  const ago = min => new Date(Date.now() - min * 60000).toISOString(), draw = live => drawPage(quiet(), live);
  const on = await draw({ at: ago(0), stateAt: ago(4), workers: {}, prs: {} });
  assert.match(on, /<span class="sync"><svg class="radar beat"[^>]*aria-label="Live sync on\./);
  assert.match(on, /<\/svg><span>Hub updated 4 min ago<\/span><\/span>/);
  assert.doesNotMatch(on, /Live · /);
  assert.match(await draw({ at: ago(12), stateAt: ago(14), workers: {}, prs: {} }), /<svg class="radar lost".*?<\/svg><b class="lost">Lost for 12 min<\/b>/);
  assert.match(await draw(undefined), /<svg class="radar idle".*?<\/svg><b class="">Live sync off<\/b><span>Hub updated 2026-12-23 10:00<\/span>/);
  assert.match(await drawPage(quiet({ closed: true }), { at: ago(0), workers: {}, prs: {} }), /<svg class="radar idle".*?<\/svg><b class="">Sync ended \(done\)<\/b>/);
  // Who asked for less motion gets none, and the rule stands last, so no rule for the same element comes after it.
  const css = hub("templates/dashboard.html").match(/<style>([\s\S]*?)<\/style>/)[1].trimEnd().split("\n").pop();
  assert.match(css, /^@media \(prefers-reduced-motion: reduce\) \{[^\n]*\.radar path[^{\n]*\{ animation: none !important; \} \.mini, \.mini\.on, \.unfold, \.unfold\.open, \.sb, ol\.todo button\.opt, ol\.todo form\.say textarea \{ transition: none !important; \} \}$/);
  // The same reading drawn twice (a click, a new state.js) is no new signal.
  assert.match(await drawPage(quiet(), { at: ago(0), workers: {}, prs: {} }, [], true), /<svg class="radar " /);
});

both("the dashboard keeps the documents behind a button and folds the lists that grow", async () => {
  const at = new Date().toISOString(), live = { at, workers: {}, prs: {} }, many = n => Array.from({ length: n }, (_, k) => k + 1);
  const dec = (k, o = {}) => ({ id: `D${k}`, status: "answered", text: `Text ${k}?`, answer: `Answer ${k}`, ...o });
  const state = quiet({ refs: many(9).map(k => ({ label: `Doc ${k}`, href: `docs/${k}.md` })), log: many(12).map(k => `10:${String(60 - k)} · Event ${k}.`), decisions: [dec(0, { status: "watching" }), ...many(8).map(k => dec(k))] });
  const shut = await drawPage(state, live);
  assert.match(shut, /<button type="button" class="docs" data-open="docs" aria-expanded="false"[^>]*>.*?Docs 11<\/button>/);
  assert.doesNotMatch(shut, /Documents this work follows/);
  // What is folded is drawn too, in a part that is closed, so a press has something to unfold.
  const folded = /<div class="unfold" id="[\w-]+"><div>.*?<\/div><\/div>(?=<button|<div class="prog"|<\/div>)/gs;
  const ids = html => [...html.replace(folded, "").matchAll(/<span class="did">(D\d)<\/span>/g)].map(m => m[1]).join(" "), events = html => [...html.replace(folded, "").matchAll(/<span>Event (\d+)\./g)].map(m => m[1]).join(" ");
  assert.deepEqual([...shut.matchAll(/class="unfold" id="([\w-]+)"/g)].map(m => m[1]), ["docs", "docs-mini", "dec", "log"]);
  assert.doesNotMatch(shut, /class="unfold open"/);
  // The hub adds a decision at the end and a log line at the start: both lists show their newest five, and what is still open first.
  assert.equal(ids(shut), "D0 D8 D7 D6 D5 D4");
  assert.equal(events(shut), "1 2 3 4 5");
  assert.match(shut, /data-open="dec" data-more="Show 3 earlier" aria-expanded="false" aria-controls="dec">Show 3 earlier<\/button>/);
  assert.match(shut, /data-open="log" data-more="Show 7 earlier" aria-expanded="false" aria-controls="log">Show 7 earlier<\/button>/);
  const open = await drawPage(state, live, ["docs", "dec", "log"]);
  assert.deepEqual([...open.matchAll(/class="unfold open" id="([\w-]+)"/g)].map(m => m[1]), ["docs", "dec", "log"]);
  assert.equal([...open.slice(0, open.indexOf('<div class="mini">')).matchAll(/<a href="[^"]+"[^>]*>Doc \d<\/a>/g)].length, 9);
  assert.equal(ids(open), "D0 D8 D7 D6 D5 D4 D3 D2 D1");
  assert.equal(events(open), many(12).join(" "));
  assert.match(open, /data-open="log" data-more="Show 7 earlier" aria-expanded="true" aria-controls="log">Show fewer<\/button>/);
  // Five or fewer need no button, and what the hub decided alone folds under its own heading.
  assert.doesNotMatch(await drawPage(quiet({ log: ["10:00 · One."], decisions: many(5).map(k => dec(k)) }), live), /class="fold"/);
  const high = await drawPage(quiet({ autonomy: "high", decisions: [...many(7).map(k => dec(k, { by: "hub" })), dec(8)] }), live);
  assert.match(high, /data-open="dec-hub" data-more="Show 2 earlier" aria-expanded="false" aria-controls="dec-hub">Show 2 earlier<\/button>/);
  assert.equal(ids(high), "D7 D6 D5 D4 D3 D8");
});

both("the dashboard's status block says nothing when nothing is asked", () => {
  const page = hub("templates/dashboard.html");
  // The to-do list says what there is to do, and one line in its place that there is nothing: no box or headline repeats either.
  assert.doesNotMatch(page, /calm|headNone|headTodo|has nothing to do|할 일은 없/);
});

both("the walkthrough leads back to the dashboard from its header, and from a bar that stays once the header is gone", () => {
  const page = hub("templates/walkthrough.html").replace('<header class="ticket"${on("1")}>', '<header class="ticket">'); // walk-pages names the page the header is on
  const home = '<a class="home" href="dashboard.html"><i>←</i>${T.home}</a>';
  // The stub's class says whether a row names the kind of the round: the id beside the rows then spans one row more.
  assert.ok(page.includes(`<header class="ticket"><div class="figs\${kind ? " kinded" : ""}">${home}`), "the header has no way back");
  assert.ok(page.includes(`<div class="mini" id="mini"><div>${home}`), "the bar has no way back");
  assert.match(page, /\.mini \{ position: fixed;[^}]*inset: 0 0 auto;/);
});

both("the dashboard names the feature once and lines its reference lists up in columns", () => {
  const page = hub("templates/dashboard.html");
  // The header's first line names the feature, so the headline and the meta line do not repeat it.
  assert.match(page, /const cut = String\(S\.title\) \+ ": ", bare = headline\.startsWith\(cut\) \? headline\.slice\(cut\.length\) : headline;/);
  assert.match(page, /const head = bare\.charAt\(0\)\.toUpperCase\(\) \+ bare\.slice\(1\);/);
  assert.match(page, /\$\{head \? `<h1>\$\{esc\(head\)\}<\/h1>` : ""\}/);
  // No line under the status title repeats the owner and the base: the project's stage stands beside the project, the level in the line of facts under the title.
  assert.doesNotMatch(page, /meta: \(t, o, sha\)|class="meta"/);
  assert.match(page, /<b>\$\{staged \? stageLine\(esc\(identity\)\) : esc\(identity\)\}<\/b>/);
  assert.match(page, /<span title="\$\{esc\(T\.levelTip\[SHOWN\] \|\| T\.levelL\)\}">\$\{GAUGE\}\$\{T\.levelL\} <b>\$\{T\.levelName\[SHOWN\]\}<\/b><\/span>/);
  assert.doesNotMatch(page, /class="lvl"/);
  // The checkpoint table has a row per PR and a column per checkpoint, and no line above it says how to use it.
  assert.doesNotMatch(page, /checkHint|class="hint"/);
  assert.match(page, /<thead><tr><th>\$\{T\.thPr\}<\/th>\$\{T\.phases\.map\(n => `<th scope="col"><span class="ph">\$\{n\}<\/span><\/th>`\)/);
  assert.match(page, /<tr><th scope="row" title="[^"]*"><b class="pid">\$\{jump\(i\.id\)\}<\/b><\/th>\$\{T\.phases\.map\(\(_, k\) => cellOf\(i, k\)\)/);
  // Decisions and log: the answer on a line of its own, the time apart from the event.
  for (const row of ['<li class="dec">', '<div class="da">', '<li class="logrow"><time>'])
    assert.ok(page.includes(row), row);
  assert.match(page, /li\.logrow \{ display: grid; grid-template-columns: (3\.4em|var\(--col\)) minmax\(0, 1fr\);/);
});

test("each compaction hook sees only its own open hubs in the same repository", t => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "vera-channels-"));
  t.after(() => fs.rmSync(work, {recursive:true, force:true}));
  execFileSync("git", ["init", "-q", work]);
  const channels = [["", "vera-hubs"], ["canary/", "vera-canary-hubs"]];
  for (const [, name] of channels) {
    const dir = path.join(work, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "state.js"), "window.HUB_STATE = " + JSON.stringify({closed:false, hubWorktree:fs.realpathSync(work)}) + ";");
    fs.writeFileSync(path.join(work, ".git", name), dir + "\n");
  }
  for (const [prefix, name] of channels) {
    const result = execFileSync(process.execPath, [path.join(root, prefix, "skills/hub/scripts/compacted.cjs")],
      { cwd:work, input: JSON.stringify({cwd:work}), encoding:"utf8" });
    for (const [, other] of channels) assert.equal(result.includes(path.join(work, other)), other === name, result);
  }
});

test("the packaged preview matches shared files and the selected experiments", () => {
  execFileSync(process.execPath, ["tools/package-canary.cjs", "--check"], { cwd: root, stdio: "pipe" });
});

// Codex trusts a plugin's hooks by the plugin's whole content, so each release stopped every new session at `Hooks need review` (#985).
// It reads this manifest in place of Claude Code's. Without `name` it refuses the install, and without `version` it lists `local` in its place.
const CODEX = ".codex-plugin/plugin.json";
test("the preview brings no hook to Codex, and Claude Code keeps its own", () => {
  assert.ok(fs.existsSync(path.join(root, "canary", CODEX)), "the preview has no manifest for Codex");
  assert.deepEqual(JSON.parse(read("canary/" + CODEX)), { name: "vera-canary", version: hub("VERSION").trim(), hooks: {} });
  assert.ok(read("canary/hooks/hooks.json") === read("hooks/hooks.json") && /"SessionStart"[^]*"PermissionRequest"/.test(read("hooks/hooks.json")), "Claude Code's hooks");
  assert.equal(JSON.parse(read("canary/.claude-plugin/plugin.json")).hooks, undefined, "Claude Code finds hooks/hooks.json by itself");
  assert.equal(fs.existsSync(path.join(root, CODEX)), stableHas("codex-no-hooks"), "Stable's package");
});

test("the packager writes the manifest for Codex with each version, and --check holds it", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-codex-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const entry of ["tools", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"]) fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  const run = option => spawnSync(process.execPath, ["tools/package-canary.cjs", option], { cwd: dir, encoding: "utf8" });
  const file = path.join(dir, "canary", CODEX), profile = path.join(dir, "tools/canary/profile.json"), { version, ...rest } = JSON.parse(fs.readFileSync(profile, "utf8"));
  const drift = why => { const r = run("--check"); assert.equal(r.status, 1, why); assert.match(r.stderr, /differs from shared sources and profile: \.codex-plugin\/plugin\.json$/m, why); };
  fs.rmSync(file, { force: true }), drift("missing");
  for (const [why, wrong] of [["by hand", { hooks: { SessionStart: [] } }], ["another version", { version: "0.0.1" }]]) {
    assert.equal(run("--write").status, 0);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...wrong }, null, 2) + "\n");
    drift(why);
  }
  fs.writeFileSync(profile, JSON.stringify({ version: "9.9.9", ...rest }));
  assert.deepEqual([run("--write").status, run("--check").status, JSON.parse(fs.readFileSync(file, "utf8")).version], [0, 0, "9.9.9"], "a release changes the profile alone");
});

test("the preview asks for no trust of a hook in Codex, and its hub does without the reminder there", () => {
  const texts = ["canary/README.md", CANARY + "/SKILL.md", ...fs.readdirSync(path.join(root, CANARY, "references")).map(name => CANARY + "/references/" + name)];
  const asks = texts.flatMap(file => read(file).split(/(?<=\.)\s|\n/).filter(said => /\bhooks?\b/i.test(said) && /\btrust/i.test(said)).map(said => file + ": " + said));
  assert.deepEqual(asks, []);
  const part = hub("references/codex.md").split("\n## After a compaction")[1];
  assert.match(part, /^, or in a session opened again\n\nThis plugin brings no hook to Codex, so nothing reminds you there\./);
  assert.match(part, /After every compaction do the steps of "After a compaction" \(\[SKILL\.md\]\(\.\.\/SKILL\.md\)\) by yourself, before anything else\. After this session was opened again do those of "A new terminal" \(\[handover\.md\]\(handover\.md\)\) the same way\./);
  assert.match(part, /\nA session that stops at `Hooks need review` all the same asks about a hook that is not this plugin's, such as one of another Vera plugin in the same Codex: leave it to the developer\.\n/);
  assert.match(hub("references/allow-list.md"), /There the prompt stands as before\. To Codex this plugin brings no hook\.$/m);
  assert.match(hub("scripts/compacted.cjs"), /^\/\/ Claude Code alone, since this plugin brings no hook to Codex; not by the$/m);
  assert.match(hub("scripts/noprompt.cjs"), /^\/\/ This plugin brings no hook to Codex\. Where Codex runs this all the same, its input holds turn_id, and nothing is said\.$/m);
  assert.doesNotMatch(hub("templates/dashboard.html"), /\/hooks/, "the notice of an update");
  assert.match(read("canary/README.md"), /^`codex-no-hooks` .*It helps when /m);
  const alone = spawnSync(process.execPath, ["tools/package-canary.cjs", "--promotion", "codex-no-hooks"], { cwd: root, encoding: "utf8" });
  assert.equal(alone.status, 0, alone.stderr);
});

test("a history-free checkout detects drift and can graduate one feature at a time", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-profile-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const entry of ["tools", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"])
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  const run = (...args) => execFileSync(process.execPath, ["tools/package-canary.cjs", ...args],
    { cwd: dir, stdio: "pipe", encoding: "utf8" });
  const profilePath = path.join(dir, "tools/canary/profile.json");
  const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
  const shared = path.join(dir, "skills/hub/scripts/statecheck.cjs");
  const original = fs.readFileSync(shared);
  fs.appendFileSync(shared, "\n// shared fix\n");
  assert.throws(() => run("--check"), /statecheck.cjs/);
  run("candidate");
  assert.match(fs.readFileSync(path.join(dir, "candidate/skills/hub/scripts/statecheck.cjs"), "utf8"), /shared fix/);
  assert.throws(() => run("candidate"), /new directory/);
  fs.writeFileSync(shared, original);
  const extra = path.join(dir, "canary/hooks/obsolete.cjs");
  fs.writeFileSync(extra, "");
  assert.throws(() => run("--check"), /obsolete.cjs/);
  fs.unlinkSync(extra);
  assert.throws(() => run("--promotion", "../other"), /Unknown feature/);
  const stableVersion = fs.readFileSync(path.join(dir, "skills/hub/VERSION"), "utf8");
  // Two experiments of this test's own, whatever the profile holds today: each adds one file.
  const added = name => `skills/hub/references/${name}.md`, experiment = (name, text) => fs.writeFileSync(path.join(dir, "tools/canary", name + ".patch"),
    `diff --git a/${added(name)} b/${added(name)}\nnew file mode 100644\n--- /dev/null\n+++ b/${added(name)}\n@@ -0,0 +1 @@\n+${text}\n`);
  for (const name of ["one", "two"]) experiment(name, "Experiment " + name + ".");
  profile.features.push("one", "two");
  fs.writeFileSync(profilePath, JSON.stringify(profile));
  assert.throws(() => run("--check"), /references\/one\.md, skills\/hub\/references\/two\.md/);
  run("with-experiments");
  fs.rmSync(path.join(dir, "canary/skills"), { recursive: true });
  fs.cpSync(path.join(dir, "with-experiments/skills"), path.join(dir, "canary/skills"), { recursive: true });
  run("--check");
  experiment("one", "Update vera-canary@mco.");
  assert.throws(() => run("--promotion", "one"), /Unexpected channel identity/);
  experiment("one", "Experiment one.");
  for (const name of [...profile.features]) {
    const diff = run("--promotion", name);
    if (name === "one") assert.ok(diff.includes(added("one")) && !diff.includes(added("two")), "only the selected experiment");
    execFileSync("git", ["apply", "--no-index", "-"], { cwd: dir, input: diff });
    profile.features = profile.features.filter(feature => feature !== name);
    fs.writeFileSync(profilePath, JSON.stringify(profile));
    run("--check");
  }
  assert.strictEqual(fs.readFileSync(path.join(dir, "skills/hub/VERSION"), "utf8"), stableVersion);
});

// `git apply --check` with several files tries each on the untouched tree, so it refused two experiments
// of which the second changes the lines the first wrote, though they apply one after the other.
test("a promotion exports experiments that change the same lines, in the profile's order", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-stacked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const entry of ["tools", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"])
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  const temp = path.join(dir, "temp"); // where the packager makes its copies, to see that it leaves none
  fs.mkdirSync(temp);
  const run = (...args) => execFileSync(process.execPath, ["tools/package-canary.cjs", ...args],
    { cwd: dir, stdio: "pipe", encoding: "utf8", env: { ...process.env, TMPDIR: temp } });
  const file = "skills/hub/references/stacked.md", head = `diff --git a/${file} b/${file}\n`;
  const patches = { lower: head + `new file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,2 @@\n+First.\n+Kept.\n`,
    upper: head + `--- a/${file}\n+++ b/${file}\n@@ -1,2 +1,2 @@\n-First.\n+Second.\n Kept.\n` };
  for (const name in patches) fs.writeFileSync(path.join(dir, "tools/canary", name + ".patch"), patches[name]);
  const profilePath = path.join(dir, "tools/canary/profile.json");
  const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
  fs.writeFileSync(profilePath, JSON.stringify({ ...profile, features: [...profile.features, "lower", "upper"] }));
  run("stacked");
  fs.rmSync(path.join(dir, "canary/skills"), { recursive: true });
  fs.cpSync(path.join(dir, "stacked/skills"), path.join(dir, "canary/skills"), { recursive: true });
  assert.throws(() => execFileSync("git", ["apply", "--check", "tools/canary/lower.patch", "tools/canary/upper.patch"],
    { cwd: dir, stdio: "pipe" }), /stacked\.md/, "the check this replaced refuses them");
  const diff = run("--promotion", "upper", "lower");
  assert.equal(diff, patches.lower + patches.upper);
  assert.throws(() => run("--promotion", "upper"), /stacked\.md/, "the upper one alone has nothing to change");
  assert.deepEqual(fs.readdirSync(temp), []);
  execFileSync("git", ["apply", "--no-index", "-"], { cwd: dir, input: diff });
  assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), "Second.\nKept.\n");
});

// In a folder below the top of a work tree, `git apply` leaves out each path that is not below that folder and exits 0:
// a candidate built inside the repository, as canary/README.md does, held no experiment and nothing said so (#729).
// A copy of the repo for a git work tree of its own, whose profile names these experiments too: { name: patch }.
function packagerInWorkTree(t, experiments) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vera-inside-")), top = path.join(base, "top"), dir = path.join(top, "vera"), temp = path.join(top, "temp");
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  for (const entry of ["tools", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"])
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  fs.mkdirSync(temp);
  const profilePath = path.join(dir, "tools/canary/profile.json"), profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
  fs.writeFileSync(profilePath, JSON.stringify({ ...profile, features: [...profile.features, ...Object.keys(experiments)] }));
  for (const name in experiments) fs.writeFileSync(path.join(dir, "tools/canary", name + ".patch"), experiments[name]);
  const init = where => execFileSync("git", ["init", "-q", where]);
  const run = (args, env) => execFileSync(process.execPath, ["tools/package-canary.cjs", ...args],
    { cwd: dir, stdio: "pipe", encoding: "utf8", env: { ...process.env, ...env } });
  return { base, top, dir, temp, init, run };
}
const EXTRA = "skills/hub/references/extra.md";
const ADDS = `diff --git a/${EXTRA} b/${EXTRA}\nnew file mode 100644\n--- /dev/null\n+++ b/${EXTRA}\n@@ -0,0 +1 @@\n+Extra.\n`;
const contents = dir => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  .map(e => path.join(e.parentPath, e.name)).sort().map(file => [path.relative(dir, file), fs.readFileSync(file, "utf8")]));

test("a candidate built inside the repository is, file by file, the one built outside it", t => {
  const { base, dir, init, run } = packagerInWorkTree(t, { extra: ADDS }), outside = path.join(base, "outside");
  init(dir);
  run(["inside"]);
  run([outside]);
  const [built, expected] = [contents(path.join(dir, "inside")), contents(outside)];
  assert.equal(expected[EXTRA], "Extra.\n", "outside, the experiment is there");
  assert.deepEqual(Object.keys(expected).filter(file => built[file] !== expected[file]), [], "files that lack an experiment inside");
  assert.deepEqual(Object.keys(built), Object.keys(expected));
});

test("the check and a promotion hold where the temporary folder and the copy itself lie inside a work tree", t => {
  const over = `diff --git a/${EXTRA} b/${EXTRA}\n--- a/${EXTRA}\n+++ b/${EXTRA}\n@@ -1 +1 @@\n-Extra.\n+Over.\n`;
  const { top, dir, temp, init, run } = packagerInWorkTree(t, { extra: ADDS, over });
  fs.writeFileSync(path.join(dir, "canary", EXTRA), "Over.\n");
  init(top);
  run(["--check"], { TMPDIR: temp });
  assert.equal(run(["--promotion", "extra"], { TMPDIR: temp }), ADDS);
  assert.throws(() => run(["--promotion", "over"], { TMPDIR: temp }), /The patch over does not apply/, "alone it has nothing to change");
  assert.deepEqual(fs.readdirSync(temp), []);
});

test("a patch that does not apply ends the packager with its name, inside the repository as outside", t => {
  const extra = "diff --git a/skills/hub/SKILL.md b/skills/hub/SKILL.md\n--- a/skills/hub/SKILL.md\n+++ b/skills/hub/SKILL.md\n@@ -1 +1 @@\n-No such line.\n+Changed.\n";
  const { base, dir, init, run } = packagerInWorkTree(t, { extra });
  init(dir);
  for (const where of ["inside", path.join(base, "outside")])
    assert.throws(() => run([where]), /The patch extra does not apply: error: patch failed: skills\/hub\/SKILL\.md/, where === "inside" ? where : "outside");
});

// A walkthrough page's PR request is the developer's approval (#209). Until the hub answers, the sync names the
// request in live.js, and the dashboard says that the approval was sent and the hub is handling it.
const walkItem = more => ({ id: "A4", title: "Title A4", status: "walk", phases: 4, base: "main", walkthrough: "A4-w1", reviewedDiff: "d1", ...more });
const walkState = item => ({ title: "Notify", owner: "Dev", lang: "en", autonomy: "low", workers: [], decisions: [], log: [],
  lanes: [{ name: "base", countsAsPr: true, items: [item] }] });

both("the sync lists an unanswered page request for a PR and drops it once the hub answers or the item moves on", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-asked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(root, folder, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e", at = Date.parse("2026-11-13T11:50:00Z");
  const mail = (action, diff = "d1", level = "low") => {
    fs.mkdirSync(path.join(dir, "walk-feedback"), { recursive: true });
    fs.writeFileSync(path.join(dir, "walk-feedback", id + ".json"), JSON.stringify({ id, at, round: "A4-w1", head: "abc1234", level, action, diff, text: "t" }));
  };
  const asked = (item, qa = [], more = {}, head = "abc1234") => {
    fs.mkdirSync(path.join(dir, "walkthroughs"), { recursive: true });
    fs.writeFileSync(path.join(dir, "walkthroughs/A4-w1.js"), "window.HUB_WALK = " + JSON.stringify({ item: "A4", round: 1, head, qa }) + ";\n");
    fs.writeFileSync(path.join(dir, "state.js"), "window.HUB_STATE = " + JSON.stringify({ ...walkState(item), ...more }) + ";\n");
    execFileSync(process.execPath, ["sync.cjs", "--once"], { cwd: dir, stdio: "pipe", env: { ...process.env, PATH: path.dirname(process.execPath) } });
    return JSON.parse(fs.readFileSync(path.join(dir, "live.js"), "utf8").replace(/^window\.HUB_LIVE = /, "").replace(/;\s*$/, "")).walkAsked;
  };
  assert.deepEqual(asked(walkItem()), {}, "no request");
  mail("proceed");
  const listed = { A4: { round: "A4-w1" } };
  assert.deepEqual(asked(walkItem()), listed);
  assert.deepEqual(asked(walkItem(), [], { runtime: "claude-app" }), listed, "on the Claude app too");
  assert.deepEqual(asked(walkItem(), [{ q: "PR?", a: " ", feedbackId: id }]), listed, "an empty answer answers nothing");
  assert.deepEqual(asked(walkItem(), [{ q: "PR?", a: "Confirmed in chat.", feedbackId: id }]), {}, "the hub answered");
  assert.deepEqual(asked(walkItem({ status: "active" })), {}, "the item left the walkthrough");
  assert.deepEqual(asked(walkItem({ walkApproved: "A4-w1" })), {}, "approved");
  assert.deepEqual(asked(walkItem({ pr: 7 })), {}, "the PR is open");
  assert.deepEqual(asked(walkItem({ reviewPending: true })), {}, "the review comes first");
  assert.deepEqual(asked(walkItem(), [], { autonomy: "medium" }), {}, "the hub carries walkthroughs on");
  assert.deepEqual(asked(walkItem(), [], {}, "def5678"), {}, "the round was written again at another head");
  assert.deepEqual(asked(walkItem({ walkthrough: "A4-w2" })), {}, "a later round replaced it");
  assert.deepEqual(asked(walkItem({ reviewedDiff: "d2" })), {}, "the reviewed code changed");
  mail("proceed", "d1", "medium");
  assert.deepEqual(asked(walkItem()), {}, "only a request sent at low asks for the PR");
  mail("proceed", undefined);
  assert.deepEqual(asked(walkItem({ reviewedDiff: undefined })), {}, "no reviewed code to ask about");
  for (const runtime of [undefined, "claude-app"]) { // a cycle alone, without the message to the hub that voids it as well
    mail("proceed");
    assert.deepEqual(asked(walkItem({ hold: "until Friday" }), [], { runtime }), {}, "on hold");
    assert.deepEqual(asked(walkItem(), [], { runtime }), {}, "an approval from before the hold stays void once it is lifted");
    fs.rmSync(path.join(dir, "walk-feedback", id + ".held"));
    assert.deepEqual(asked(walkItem(), [], { runtime }), listed, "nothing but the hold took it out");
  }
  mail("ask");
  assert.deepEqual(asked(walkItem()), {}, "a question is the hub's to answer");
});

// start.md had the hub ask them with the question tool, whose open menu holds the turn that a click must start.
both("the hub asks product decisions one way, as the last message of the turn", () => {
  assert.match(hub("SKILL.md"), /product decisions are asked as the last message of your turn[^\n]*Do not use AskUserQuestion for them/);
  const start = hub("references/start.md"), steps = start.slice(start.indexOf("4. **Plan items**")); // before step 5 there is no page
  assert.match(steps, /Otherwise ask the remaining `open` product decisions in the message that ends your turn, with no question tool \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Asking without stalling"/);
  assert.match(steps, /At `medium`, that message also asks the remaining open decisions, below the plan and with no question tool/);
  assert.doesNotMatch(steps, /per call|ask the remaining open decisions first/);
});

// Runs the dashboard's script once over a state and a live file; resolves what it drew. With `press`, it then presses
// the button of each list named, which must change that list in place, and resolves what the page's next own draw shows. With
// `again`, it draws once more over the same two files.
// `page`: { had, after }, what has the focus and what the redraw finds; { scroll: { bottom } }, where the ticket ends before a scroll takes it out of view;
// { click, fetch }, what a click lands on and what the page's fetch does, or setup for a sequence of events.
async function drawPage(state, live, press = [], again = false, page = {}) {
  const clicks = [], ticks = [], panels = {}, app = { draws: 0, html: "", get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; this.draws++; }, querySelector: () => null, querySelectorAll: () => [] };
  const on = {}, bar = page.scroll;
  const ctx = { console, queueMicrotask, setInterval: fn => ticks.push(fn), addEventListener: (type, fn) => { const was = on[type]; on[type] = e => { if (was) was(e); fn(e); }; }, matchMedia: () => ({ matches: true }), fetch: page.fetch };
  if (bar) app.querySelector = sel => sel === ".top" ? { getBoundingClientRect: () => ({ bottom: bar.bottom }) } : sel === ".mini" ? { classList: { toggle: (_, v) => { bar.on = v; } } } : null;
  ctx.window = ctx;
  ctx.document = { title: "", documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), addEventListener: (type, fn) => { if (type === "click") clicks.push(fn); },
    getElementById: id => id === "app" ? app : panels[id] ||= { classList: { toggle(name, on) { panels[id][name] = on; } } },
    head: { appendChild(el) {
      const file = el.src.split("?")[0], v = file === "state.js" ? state : file === "live.js" ? live : undefined;
      queueMicrotask(() => { if (v === undefined) return el.onerror(); ctx[file === "state.js" ? "HUB_STATE" : "HUB_LIVE"] = structuredClone(v); el.onload(); });
    } } };
  const vm = require("node:vm"), settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  if (page.setup) page.setup(ctx, app);
  vm.createContext(ctx);
  vm.runInContext(hub("templates/dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  // The preview looks for the fields of the to-dos as well, after the links and buttons.
  if (page.had) { ctx.document.activeElement = page.had; app.contains = () => true; app.querySelectorAll = sel => sel.startsWith("a[href], button") ? page.after : []; }
  if (bar) { on.scroll(); bar.first = bar.on; bar.bottom = 0; on.scroll(); }
  if (again) ctx.render();
  if (page.click) { for (const fn of clicks) fn({ target: page.click }); await settle(); }
  if (!press.length) return app.innerHTML;
  const before = app.draws;
  for (const open of press) {
    const button = { dataset: { open, more: open.startsWith("docs") ? undefined : "more" }, setAttribute(k, v) { this[k] = v; }, closest: () => ({ scrollIntoView() {} }) };
    for (const fn of clicks) fn({ target: { closest: sel => sel === "button[data-open]" ? button : null } });
    assert.deepEqual([panels[open].open, button["aria-expanded"], button.textContent], [true, true, open.startsWith("docs") ? undefined : "Show fewer"], open);
  }
  assert.equal(app.draws, before, "a press draws nothing again");
  live = { ...live, at: new Date(Date.parse(live.at) + 1000).toISOString() };
  for (const fn of ticks) fn();
  await settle();
  assert.ok(app.draws > before, "the page drew again by itself");
  return app.innerHTML;
}

// A headline counted the to-dos and a sentence named the first one, above a list whose tickets said both (2026-12-23).
both("the dashboard says each to-do once, in its ticket, and shows the hub's sentence only when no ticket holds it", async () => {
  const at = new Date().toISOString(), own = (id, status, o = {}) => ({ id, title: `Title ${id}`, status, phases: 3, base: "main", ...o });
  const q = { id: "Q1", status: "open", text: "Default off?", options: ["off", "on"], recommend: "off" };
  const page = (items, o = {}) => drawPage({ v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy: "low", updatedAt: "2026-12-23 10:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], log: [], decisions: [], workers: [], ask: "",
    lanes: [{ name: "Lane", countsAsPr: true, items }], ...o }, { at, workers: {}, prs: {} });
  const asked = await page([own("A", "active")], { decisions: [q], ask: "Choose the default first." });
  assert.match(asked, /<section class="sec" id="requests" aria-label="What Dev needs to do now · 1"><div class="rail-h">.*?To do<b>1<\/b><\/h2><\/div><div class="sec-b"><ol class="todo">/);
  assert.doesNotMatch(asked, /<h1>|Choose the default first\./);
  // Nothing to do: no headline and no list. The section stays, with a card that names the items under way while a sync runs, and
  // a drawing and one line while none does: tests/canary-idle-news.test.cjs.
  const none = await page([own("A", "active")]);
  assert.doesNotMatch(none, /<h1>|<ol class="todo">/);
  assert.match(none, /id="requests" aria-label="To do">.*?To do<b>0<\/b><\/h2><\/div><div class="sec-b"><div class="rn"><div class="rn-s"><svg class="rn-a".*?<\/svg>No to-do<\/div><div class="rn-b"><b>[^<]+<\/b><p>The hub is working on its own\.[^<]*<\/p><\/div><div class="rn-f"><div class="rn-w"><div class="rn-p on" data-list="under"><div class="rn-fh"><span>Under way<\/span><span>1<\/span><\/div><ul class="rn-n"><li><b><a href="#i-A">A<\/a><\/b><em>Implementation<\/em>/);
  // A request that has no ticket is still shown, or the count would point at nothing.
  assert.match(await page([own("A", "active")], { ask: "Log in to the staging DB." }), /To do<b>1<\/b><\/h2><\/div><div class="sec-b"><div>Log in to the staging DB\.<\/div>/);
  // A hub wrote "nothing is needed now" there, and the page counted it as a to-do (#461). The page cannot read a sentence, so the rule says it,
  // where the hub writes the field and where it reads how; a field of spaces alone, and a row without words, ask for nothing.
  for (const blank of [{ ask: "  " }, { ask: "\n" }, { needs: [{ text: " " }, "", " "] }]) assert.match(await page([own("A", "active")], blank), /To do<b>0<\/b><\/h2>.*?<div class="rn-b"><b>[^<]+<\/b>/, JSON.stringify(blank));
  assert.match(await page([own("A", "active")], { ask: " Log in. " }), /To do<b>1<\/b><\/h2><\/div><div class="sec-b"><div>Log in\.<\/div>/);
  const askRow = hub("references/dashboard.md").split("\n").find(l => l.startsWith("| `ask` |")), needsRow = hub("references/dashboard.md").split("\n").find(l => l.startsWith("| `needs` |"));
  assert.match(askRow, /while the to-do list has no ticket the page shows it as a to-do and counts one, whatever it says/);
  assert.match(askRow, /empty with no to-do or only one \(the row already says it\), never a sentence that says nothing is needed/);
  assert.doesNotMatch(askRow, /would not show it/);
  assert.match(needsRow, /remove it when done or put off, never reworded to say nothing is needed/);
  assert.match(hub("templates/state.js"), /Empty with no to-do or only one:\n  \/\/   with no ticket in the list the page counts it as one to-do, so never write here that nothing is needed\./);
  assert.match(await page([own("A", "merged", { pr: 1 })]), /<h1>The PR is merged<\/h1>/);
  // What a merge sets off stands in its ticket, beside the button.
  assert.match(await page([own("G", "ready", { pr: 5, ext: "Merging starts the production deploy; the stage check is not done." })], { ask: "Hidden." }),
    // The stub holds the pull request, under the kind, and not after the title.
    /<ol class="todo">.*<span class="links"><span>#5<\/span><\/span><\/span><div class="request-body"><div class="q">[^·]*Title G(?:<\/a>)?<\/div><div class="how">Merging starts the production deploy; the stage check is not done\.<\/div>/);
  assert.match(hub("references/dashboard.md"), /for a merge approval, what the merge sets off \(a deploy, a release, nothing\) and any required step not done or line `unknown`/);
  // So a to-do that no status shows needs a ticket of its own: a decision for a stop-list step, a `needs` row for a message only the chat takes.
  assert.match(hub("SKILL.md"), /it becomes a to-do for the developer \(an `open` decision with the reason in `text`, two `options`, and the step in `chat`: [^\n]*`ask` alone shows no ticket\)/);
  assert.match(hub("references/claude-app.md"), /add one row to `needs` saying that any reply to the hub starts it \(`text` "Reply anything to the hub and N3 starts", `chat: true`\)/);
  assert.match(hub("references/merging.md"), /in the message, in `ask`, and in the item's `ext`, which its ticket shows; never "merge\?" alone/);
  const need = o => drawPage(quiet({ needs: [{ text: "Reply anything", ...o }] }), { at, workers: {}, prs: {}, answers: [], walk: { port: 4321, token: "a".repeat(32) } });
  assert.match(await need({}), /Reply anything[^\n]*data-ans=/);
  assert.match(await need({ chat: true }), /Reply anything/);
  assert.doesNotMatch(await need({ chat: true }), /data-ans=/);
});

// A held change before its commit had the words on its to-do row and on its card, and a held item in another owner's lane
// had them nowhere (#245).
both("the dashboard shows the words of a hold once: in the to-do row that has them, on the card of any other item", async () => {
  const at = new Date().toISOString(), own = (id, status, o = {}) => ({ id, title: `Title ${id}`, status, phases: 3, base: "main", hold: `until ${id}-day`, ...o });
  const lanes = [{ name: "Mine", countsAsPr: true, items: [own("A1", "active"), own("A2", "walk", { walkthrough: "A2-w1" }), own("A3", "ready", { pr: 3 }), own("A4", "ready", { pr: 4, base: "feat/x" }), own("A5", "blocked"), own("A6", "active"), own("A7", "merged", { pr: 7 })] },
    { name: "Theirs", countsAsPr: false, items: [own("X1", "walk", { walkthrough: "X1-w1" }), own("X2", "ready", { pr: 9 })] }];
  const decisions = [{ id: "CODE-A6", status: "open", text: "A6: a change.", options: ["Approve", "Ask for changes"], items: ["A6"] }];
  for (const autonomy of ["very-low", "medium", "high"]) {
    const html = await drawPage({ v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy, updatedAt: "2026-12-23 10:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], log: [], workers: [], lanes, decisions }, { at, workers: {}, prs: {} });
    const n = Object.fromEntries(lanes.flatMap(l => l.items).map(i => [i.id, html.split(i.hold).length - 1]));
    assert.deepEqual(n, { A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 0, X1: 1, X2: 1 }, autonomy);
  }
});

// Merged and waiting cards had the same grey stub, and working, reviewed, and waiting-for-you ones the same yellow
// (2026-12-23): only a small word told them apart.
both("each card of the dashboard names its state in a badge, one kind per thing to know", async () => {
  const at = new Date().toISOString(), own = (id, status, o = {}) => ({ id, title: id, status, phases: 3, base: "main", ...o }), diff = "a".repeat(40);
  const items = [own("M", "merged"), own("T", "todo"), own("N", "todo"), own("A", "active"), own("P", "active"), own("R", "review"), own("C", "pr", { pr: 4 }),
    own("W", "walk", { walkthrough: "W-w1" }), own("G", "ready", { pr: 5 }), own("H", "ready", { pr: 6, reviewedDiff: diff, mergeApproved: diff }),
    own("S", "ready", { pr: 7, base: "feat/x" }), own("O", "pr", { pr: 8, walkPending: true }), own("B", "blocked"), own("K", "active", { hold: "until Friday" }), own("L", "ready", { pr: 9, reviewedDiff: diff, mergeApproved: diff, hold: "until Friday" })];
  const live = { at, workers: { P: { state: "working", at, wait: "Allow push?" } }, discovered: { N: { path: "/w/n" } }, prs: {} };
  const state = (o = {}) => ({ v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy: "low", updatedAt: "2026-12-23 10:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], log: [], decisions: [], workers: [],
    lanes: [{ name: "Lane", countsAsPr: true, items }, { name: "Theirs", countsAsPr: false, items: [own("X", "walk")] }], ...o });
  // The words of a badge are the name of its sign.
  const badges = html => [...html.matchAll(/<div class="node k-(\w+)" id="i-(\w+)"><div class="st"><span class="sk"><svg class="si [^>]*role="img"><title>([^<]*)<\/title><use href="#ph-([a-z]+)"(?:(?!<\/svg>).)*<\/svg><\/span><\/div>/g)];
  const bands = html => Object.fromEntries(badges(html).map(m => [m[2], `${m[1]}: ${m[3]}`]));
  const low = await drawPage(state(), live);
  assert.deepEqual(bands(low), { M: "done: Merged", T: "wait: Waiting", N: "wait: Activity unknown", A: "wait: Activity unknown", P: "you: Needs input", R: "check: In review", C: "check: PR open · CI",
    W: "you: Walkthrough", G: "you: Merge OK?", H: "work: Hub goes on", S: "ready: Ready", O: "soon: Read again", B: "stop: Blocked", K: "wait: On hold", L: "you: On hold", X: "soon: Walkthrough" });
  assert.deepEqual(Object.fromEntries(badges(low).map(m => [m[2], m[4]])), { M: "merged", T: "todo", N: "lost", A: "lost", P: "input", R: "review", C: "ci",
    W: "approve", G: "merge", H: "hub", S: "ready", O: "reread", B: "blocked", K: "hold", L: "hold", X: "approve" });
  // At high the hub approves both: neither card asks the developer.
  const high = bands(await drawPage(state({ autonomy: "high" }), live));
  assert.deepEqual({ W: high.W, G: high.G }, { W: "work: Hub goes on", G: "work: Hub goes on" });
  // The badges say what they mean, so no legend repeats them, and every kind has an icon and a colour.
  const page = hub("templates/dashboard.html");
  assert.doesNotMatch(page, /legend/);
  // Every word a badge can hold, in both locales, has a sign that the page draws.
  const keys = [...page.matchAll(/\bbadge: \{ (.*?) \}/g)].map(m => [...m[1].matchAll(/(\w+): "([^"]*)"/g)]);
  assert.equal(keys.length, 3, "the two locales and the signs");
  const signs = Object.fromEntries(keys[2].map(m => [m[1], m[2]]));
  for (const locale of keys.slice(0, 2)) for (const [, k] of locale) assert.ok(page.includes(`<path id="ph-${signs[k]}"`), `${k} has a sign`);
  for (const kind of new Set([...Object.values(bands(low)).map(v => v.split(":")[0])])) {
    assert.match(page, new RegExp(`\\.k-${kind}\\b[^{}]*\\{[^}]*--s: var\\(--`), `${kind} has a colour`);
    assert.doesNotMatch(low, /<svg [^>]*>undefined/);
  }
  assert.doesNotMatch(page, /class="node s-/);
  // The lane's name stands once, over its cards.
  assert.match(low, /<div class="lane-t"><b>Theirs<\/b>.*?<div class="node k-soon" id="i-X">/);
  assert.doesNotMatch(low, /class="lane-h"/);
  assert.match(await drawPage(state({ flowSummary: "A then B" }), live), /<div class="lane-h">A then B<\/div>/);
});

// A list of the agents at work and a list below it named the same four agents twice (2026-12-23).
both("the dashboard lists each agent that still exists once", async () => {
  const at = new Date().toISOString(), row = (item, tone, state) => ({ item, lane: "Lane", worktree: `wt-${item}`, tone, state });
  const draw = (workers, live = {}) => drawPage(quiet({ workers }), { at, workers: {}, prs: {}, ...live });
  const rows = html => [...html.matchAll(/<div class="wn-row t-(\w+)(?: on)?">.*?class="wn-id"[^>]*>(?:<b>)?([^<]*)<.*?<span class="wn-say">([^<]*)</g)].map(m => m.slice(1).join(" "));
  // At work first, then one that rests, in the same list. One that is cleaned up is gone.
  // What the sign before a row's words says, where it says that nothing is known.
  const unknown = html => [...html.matchAll(/class="wn-id"[^>]*>(?:<b>)?([^<]*)<(?:(?!class="wn-id").)*?<span class="wn-dot[^"]*" role="img" aria-label="Activity unknown" title="Activity unknown"><svg [^>]*><use href="#ph-lost"/g)].map(m => m[1]);
  const listed = await draw([row("C", "support", "Waiting for the merge"), row("B", "active", "Writing the tests"), row("A", "done", "Cleaned up")]);
  assert.deepEqual(rows(listed), ["clay B Writing the tests", "idle C Waiting for the merge"]);
  assert.deepEqual(unknown(listed), ["B"]);
  assert.equal((await draw([row("C", "support", "Waiting for the merge"), row("B", "active", "Writing the tests")])).split('class="wn-h"').length - 1, 1, "one heading over the one list");
  // Nobody left: no empty list and no heading over nothing. One that just started counts.
  for (const workers of [[], [row("A", "done", "Cleaned up")]]) assert.doesNotMatch(await draw(workers), /id="agents"/);
  const found = await draw([], { discovered: { N: { path: "/w/n" } } });
  assert.deepEqual([rows(found), unknown(found)], [["clay N Started · hub not updated"], ["N"]]);
  // A worker that rests can still be opened, and an item in review counts for its reviewer also when its worker is gone.
  const open = await draw([{ ...row("C", "support", "Waiting for the merge"), path: "/w/c" }], { focus: { port: 4321, token: "a".repeat(32) } });
  assert.match(open, /<div class="wn-row t-idle">.*?<button type="button" class="wn-(open|id opens)" data-focus="C"/);
  const reviewed = await drawPage(quiet({ workers: [row("R", "done", "Cleaned up")], lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "R", title: "Rows", status: "review", phases: 4 }] }] }), { at, workers: {}, prs: {} });
  assert.deepEqual(rows(reviewed).map(x => x.split(" ").slice(0, 2).join(" ")), ["watch R"]);
});

// The section titles stand at the left and stay in view while their section scrolls (2026-12-23).
both("each section of the dashboard has its title on a stub at the left that stays in view", async () => {
  const at = new Date().toISOString(), page = hub("templates/dashboard.html");
  const html = await drawPage(quiet({ workers: [{ item: "B", tone: "active", state: "Writing" }], decisions: [{ id: "Q1", status: "open", text: "Now?", options: ["Yes", "No"] }] }), { at, workers: {}, prs: {} });
  assert.deepEqual([...html.matchAll(/<section class="sec"[^>]*><div class="rail-h"><i><\/i><i><\/i>(?:<button type="button" class="fd-b"[^>]*><\/button>)?<h2>(?:<i class="fd-m"[^>]*><\/i>)?<svg [^>]*>.*?<\/svg>(.*?)<\/h2><\/div><div class="sec-b">/g)].map(m => m[1].replace(/<[^>]*>/g, " ").trim()),
    ["To do 1", "Work status", "Agents", "Work flow", "Steps per PR", "Decided so far", "Log"]);
  assert.match(page, /\.rail-h h2 \{[^}]*position: sticky;/);
});

both("the dashboard says that an approval sent from the walkthrough page is with the hub", async () => {
  const draw = (lang, item, live, autonomy = "low") => drawPage({ ...walkState(item), lang, autonomy }, live);
  const live = round => ({ at: new Date().toISOString(), workers: {}, prs: {}, walkAsked: { A4: { round } } });
  const named = words => `<svg class="si [^>]*role="img"><title>${words}</title><use href="#ph-sent"(?:(?!</svg>).)*</svg>`; // the words are the name of the sign
  const said = [new RegExp(`<small>${named("Approval sent")}</small>`), new RegExp(`<span class="sk">${named("Sent")}</span></div>`), /The hub is handling the approval sent from the walkthrough page\. If you did not send it, say so in the hub chat at once/];
  const plain = await draw("en", walkItem(), { at: new Date().toISOString(), workers: {}, prs: {} });
  assert.match(plain, /approve or ask in the hub chat/);
  for (const re of said) assert.doesNotMatch(plain, re);
  const asked = await draw("en", walkItem(), live("A4-w1"));
  for (const re of said) assert.match(asked, re);
  assert.doesNotMatch(asked, /approve or ask in the hub chat/);
  assert.doesNotMatch(asked, /[ᄀ-ᇿ㄰-㆏가-힯]/, "the English page has no Korean");
  assert.match(await draw("ko", walkItem(), live("A4-w1")), new RegExp(`<span class="sk">${named("승인보냄")}</span></div>`));
  assert.match(await draw("en", walkItem({ id: "constructor", walkthrough: undefined }), { at: new Date().toISOString(), workers: {}, prs: {}, walkAsked: {} }), /approve or ask in the hub chat/);
  // The walkthrough page's own line for an approval it sent: the next step is the hub's.
  const page = hub("templates/walkthrough.html");
  assert.match(page, /\(m\.action === "proceed" && !m\.late \? t\.waitChat : t\.wait\)/);
  assert.match(page, /waitChat:"The hub is handling the approval"/);
  assert.match(page, /waitChat:"허브가 승인을 처리하는 중"/);
  for (const [why, item, l] of [["an older round", walkItem({ walkthrough: "A4-w2" }), live("A4-w1")], ["approved", walkItem({ status: "pr", walkApproved: "A4-w1" }), live("A4-w1")],
    ["the hub carries walkthroughs", walkItem(), live("A4-w1")]])
    for (const re of said) assert.doesNotMatch(await draw("en", item, l, why === "the hub carries walkthroughs" ? "medium" : "low"), re, why);
});

// A card kept the hub's "passes CI" while a commit pushed after the approval failed its check (#572). state.js holds the head
// the hub handled, live.js the head GitHub shows: the card names the difference beside the new head's check, and the merge's
// ticket is not drawn as ready while that check runs. The sync refuses a merge answer only for a failed check, so only then
// is the button gone.
both("a card says that commits came after the approval, with the check of the new head, and the merge's ticket shows a check that runs", async () => {
  const at = new Date().toISOString(), NEW = "9".repeat(40), OLD = "d4e5f6a" + "0".repeat(33);
  const item = { id: "N1", title: "Rows", status: "ready", phases: 7, base: "main", pr: 7, head: "d4e5f6a", walkthrough: "N1-w1", walkApproved: "N1-w1" };
  const draw = (pr, lang = "en", more = {}) => drawPage(quiet({ lang, lanes: [{ name: "Lane", countsAsPr: true, items: [{ ...item, ...more }] }] }),
    { at, stateAt: at, workers: {}, prs: { N1: { pr: 7, state: "OPEN", at, pass: 0, fail: 0, pending: 0, ...pr } }, answers: [], walk: { port: 4321, token: "a".repeat(32) } });
  const plain = h => h.replace(/<svg.*?<\/svg>/g, "");
  const card = h => [...plain(h).split('<div class="node ').find(c => c.includes('id="i-N1"')).matchAll(/<span class="pill (\w+)">([^<]*)<\/span>/g)].map(m => m[1] + " " + m[2]);
  const ticket = h => plain(h).match(/<ol class="todo">(.*?)<\/ol>/)[1], button = h => /data-ans="[^>]*>(?:<span>)?Merge N1/.test(h);
  const same = await draw({ head: OLD, ci: "pass", pass: 3 });
  assert.deepEqual(card(same), ["good CI passed"], "the head the hub recorded, in its short form");
  assert.match(ticket(same), /<li class="tn-go">/);
  assert.ok(button(same) && !/Commits|has not finished/.test(ticket(same)));
  const running = await draw({ head: NEW, ci: "pending", pass: 1, pending: 2 });
  assert.deepEqual(card(running), ["watch Commits after the approval", "watch CI running 1/3"]);
  assert.match(ticket(running), /<li class="tn-ask">.*<span class="pill watch">Commits after the approval<\/span><span class="pill watch">CI running 1\/3<\/span>.*<div class="how">Commits were pushed after the approval: the hub has not checked them yet\.<\/div>/);
  assert.ok(button(running), "the sync takes the answer while a check runs, so the button stays");
  const failed = await draw({ head: NEW, ci: "fail", pass: 2, fail: 1 });
  assert.deepEqual(card(failed), ["watch Commits after the approval", "bad CI failed: 1"]);
  assert.match(ticket(failed), /CI failed: 1\. Check in the hub chat before you approve\./);
  assert.ok(!button(failed), "the sync refuses the answer for a failed check");
  assert.deepEqual(card(await draw({ head: NEW, ci: "none" })), ["watch Commits after the approval", "watch No CI result yet"], "no check reported on the new head yet");
  assert.deepEqual(card(await draw({ head: OLD, ci: "none" })), [], "no check and no push: nothing");
  assert.deepEqual(card(await draw({ head: NEW, ci: "pass", pass: 3, stale: true })).map(p => p.split(" ")[0]), ["idle", "idle"], "an old reading has no colour");
  assert.deepEqual(card(await draw({ head: NEW, ci: "pass", pass: 3 }, "en", { walkApproved: undefined })), ["good CI passed"], "no approval, no label");
  const waits = await draw({ head: OLD, ci: "pending", pass: 1, pending: 2 });
  assert.deepEqual(card(waits), ["watch CI running 1/3"]);
  assert.match(ticket(waits), /<li class="tn-ask">.*<span class="pill watch">CI running 1\/3<\/span>.*<div class="how">CI has not finished yet\.<\/div>/);
  assert.ok(button(waits) && !/Commits/.test(ticket(waits)));
  const ko = await draw({ head: NEW, ci: "pending", pass: 1, pending: 2 }, "ko");
  assert.deepEqual(card(ko), ["watch 승인 뒤 커밋 추가됨", "watch CI 진행 중 1/3"]);
  assert.ok(ticket(ko).includes('<div class="how">승인한 뒤에 커밋이 더 올라왔습니다. 허브가 그 커밋을 아직 확인하지 않았습니다.</div>'));
  assert.ok(ticket(await draw({ head: OLD, ci: "pending", pass: 1, pending: 2 }, "ko")).includes('<div class="how">CI가 아직 끝나지 않았습니다.</div>'));
  assert.deepEqual(card(await draw({ head: NEW, ci: "none" }, "ko")), ["watch 승인 뒤 커밋 추가됨", "watch CI 결과 아직 없음"]);
  // What the sync does with the answer, as the ticket assumes: it refuses a merged, closed, conflicting or failed pull request.
  assert.match(hub("templates/sync.cjs"), /const mergeStopped = i => \{ const p = lastPr\(i\); return !!p && \(p\.state === "MERGED" \|\| p\.state === "CLOSED" \|\| p\.merge === "DIRTY" \|\| p\.ci === "fail"\); \};/);
});

// The merge button went away for a check that had failed once and then passed on the same commit.
both("the two pages offer the merge when the newest run of each check passed, and not when it failed", async () => {
  const at = new Date().toISOString(), cases = ["failed, then passed", "cancelled, then passed", "passed, then failed"];
  const list = livePrs(path.join(root, folder, "templates/sync.cjs"), cases.map(c => ROLLUPS[c].rollup)), prs = Object.fromEntries(list.map((p, i) => [`N${i + 1}`, { ...p, at }]));
  const items = cases.map((c, i) => ({ id: `N${i + 1}`, title: c, status: "ready", phases: 7, base: "main", pr: i + 1, head: "d4e5f6a", walkthrough: `N${i + 1}-w1`, walkApproved: `N${i + 1}-w1` }));
  const html = await drawPage(quiet({ lanes: [{ name: "Lane", countsAsPr: true, items }] }), { at, stateAt: at, workers: {}, prs, answers: [], walk: { port: 4321, token: "a".repeat(32) } });
  assert.deepEqual([...html.matchAll(/data-ans="[^>]*>(?:<span>)?(Merge N\d)/g)].map(m => m[1]), ["Merge N1", "Merge N2"]);
  const card = id => html.split('<div class="node ').find(c => c.includes(`id="i-${id}"`));
  const pill = id => (card(id).match(/<span class="pill \w+"><svg class="si [^>]*aria-hidden="true"><use href="#ph-([a-z]+)"(?:(?!<\/svg>).)*<\/svg>(CI passed|CI failed: \d)/) || []).slice(1).join(" ");
  assert.deepEqual(items.map(i => pill(i.id)), ["ready CI passed", "ready CI passed", "fail CI failed: 1"]);
  const why = hub("templates/walkthrough.html").match(/ stop = ([\s\S]*?);\n/)[1];
  assert.deepEqual(list.map(p => new Function("p", "t", `return ${why}`)(p, { stopCi: "CI failed" })), ["", "", "CI failed"]);
});

// The motion of a send must not stand for a send: a mark on an answer that is not posted, or a form that can post twice while it leaves.
both("the pages mark as sent only what is sent, and send it once", () => {
  const page = hub("templates/dashboard.html");
  assert.match(page, /\n  if \((?:text|\(o \|\| text\)) && !sending && !shut\(\)\) sendAnswer\(/, "a text submitted while another answer is sent, or while the page is shut, goes nowhere");
  assert.match(page, /\n  if \(!f \|\| !a \|\| sending\) return;\n  sending = \{[^\n]*\};\n  onItsWay\(el\);\n/, "one check decides whether it is posted and whether it is marked");
  assert.equal(page.match(/\bonItsWay\(/g).length, 3, "the function, that one call, and a redraw while the answer is out");
  const walk = hub("templates/walkthrough.html");
  assert.match(walk, /\n      if \(sending \|\| shutT\) return;\n/, "the form sends nothing while it leaves");
  assert.match(walk, /setTimeout\(\(\) => \{ shutT = 0; composer\.classList\.remove\("out"\); composer\.close\(\); \}, 120\)/, "and is free again once it is closed");
  assert.match(walk, /if \(shutT\) clearTimeout\(shutT\);\n    shutT = 0; composer\.classList\?\.remove\("out"\);\n    composer\.close\(\); composer\.innerHTML = /, "a form opened while the last one leaves does not leave with it");
});

// The recommended option was filled with its own colour, the line of the light card got lost at its edge, and with less motion there was no mark.
both("an answer on its way shows on every card of the dashboard, also with less motion", () => {
  const css = hub("templates/dashboard.html").match(/<style>([\s\S]*?)<\/style>/)[1], [still, moving] = css.split("@media (prefers-reduced-motion: no-preference) {");
  const of = (sel, prop) => { const body = still.split(sel + " {")[1]; assert.ok(body, `${sel} stands for everyone`); return (body.split("}")[0].match(new RegExp(`(?:^|[ ;])${prop}: ([^;]+);`)) || [])[1]; };
  const lum = v => { const c = css.match(new RegExp(v.replace(/var\((.*)\)/, "$1") + ": #(\\w{6})"))[1].match(/../g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const opt = "ol.todo .opts > button.opt", clay = "var(--clay)", rec = of(opt + ".rec::after", "background"), line = of("ol.todo li:first-child.busy::after", "color");
  assert.ok(ratio(rec, clay) >= 3, "the fill of the recommended option shows on the option");
  assert.ok(ratio(of(opt + ".rec.go", "color"), rec) >= 4.5 && ratio(of(opt + ".go", "color"), of(opt + "::after", "background")) >= 4.5, "the words stay readable on the fill");
  assert.ok(line !== clay && ratio(line, "var(--text)") >= 3 && parseInt(of("ol.todo li:first-child.busy::after", "bottom"), 10) > 0, "the line shows on the light card, apart from the dark page under it");
  assert.deepEqual([of(opt + ".go::after", "transform"), of("ol.todo li.busy::after", "background"), of("ol.todo li.busy::after", "color")], ["none", "currentColor", clay]);
  assert.doesNotMatch(moving, /\.go\b|busy::after \{[^}]*(--clay|filter)/, "the block for motion only moves them");
});

// The dot of a row and the dots of a card looked the same whether the worker ran, waited for a result, or stood still (2026-12-24).
const MOVES = { ko: { run: "실행 중", wait: "결과를 기다리는 중", rest: "움직이지 않음", unknown: "활동 미확인" }, en: { run: "Running", wait: "Waiting for a result", rest: "Not moving", unknown: "Activity unknown" } };
const before = min => new Date(Date.now() - min * 60000).toISOString();
const idle = { state: "idle", at: before(1) }, works = { state: "working", at: before(1) }, TOKEN = "a".repeat(32);
const unread = last => ({ hub: { count: 1, items: { N1: { last } } } });
const ci = (ci, o) => ({ prs: { N1: { pr: 7, state: "OPEN", at: before(0), ci, pending: 1, ...o } } });
// [what, the item, its worker in live.js, the row's dot, the card's ping when it is another, more of live.js]
// Made anew for each use: a case holds times counted back from now, and a row drawn a minute after them says another age.
const cases = () => [
  ["running", {}, works, "run"], ["the same step for 40 minutes", {}, { ...works, at: before(40) }, "run"], ["no checkpoint yet", { phases: 0 }, works, "run"],
  ["an open ask", { askId: "msg_1" }, idle, "wait"], ["an ask the hub has not read", {}, idle, "wait", "wait", unread({ type: "ask" })],
  ["working inside an open ask", { askId: "msg_1" }, works, "wait"], ["working inside an ask the hub has not read", {}, works, "wait", "wait", unread({ type: "question" })],
  ["working while CI runs", { pr: 7 }, works, "wait", "wait", ci("pending")], ["working on a failed CI", { pr: 7 }, works, "run", "run", ci("fail")], ["CI running in an old entry", { pr: 7 }, works, "run", "run", ci("pending", { stale: true })], ["CI running on another pull request", { pr: 8 }, works, "run", "run", ci("pending")],
  ["a review", { status: "review" }, idle, "wait"], ["a review while its worker works", { status: "review" }, works, "wait"], ["the walkthrough", { status: "walk" }, idle, "wait"], ["pr", { status: "pr" }, idle, "wait"], ["ready", { status: "ready" }, idle, "wait"],
  ["a background command", {}, { ...idle, background: 1 }, "wait"], ["a wait for the developer", { waiting: "Decision: colour" }, idle, "wait"],
  ["held", { status: "pr", hold: "until Friday" }, idle, "rest"], ["held while its worker runs", { hold: "until Friday" }, works, "rest"], ["held with an open ask", { hold: "until Friday", askId: "msg_1" }, works, "rest"], ["blocked", { status: "blocked" }, idle, "rest"],
  ["stopped for 14 minutes", {}, { ...idle, at: before(14) }, "rest"], ["stopped after a status the hub has not read", {}, { ...idle, at: before(14) }, "rest", "", unread({ type: "status" })], ["no reading of the worker", {}, undefined, "unknown", ""],
  ["a prompt", {}, { ...works, wait: "Allow push?" }, "", ""], ["a stale sync", {}, works, "unknown", "", { at: before(20) }], ["a stale sync, CI running", { pr: 7 }, works, "unknown", "", { ...ci("pending"), at: before(20) }], ["a stale sync, PR open", { status: "pr" }, works, "wait", "wait", { at: before(20) }], ["a stale sync, an open ask", { askId: "msg_1" }, works, "wait", "wait", { at: before(20) }],
  ["an old reading of a worker", {}, works, "unknown", "", { workersStale: true }], ["an old reading, CI running", { pr: 7 }, works, "wait", "wait", { ...ci("pending"), workersStale: true }],
];
const drawCase = ([, item, worker, , , live], lang) => drawPage(quiet({ lang, workers: [{ item: "N1", tone: ["pr", "ready", "walk"].includes(item.status) ? "support" : "active", state: "At it" }],
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Rows", status: "active", phases: 5, ...item }] }] }), { at: before(0), workers: worker ? { N1: worker } : {}, prs: {}, ...live });

const SIGN_SAYS = { en: { run: "Running", wait: "Waiting for a result", review: "In review", blocked: "Blocked", hold: "On hold", late: "Check session", lost: "Activity unknown", input: "Waiting for input" },
  ko: { run: "실행 중", wait: "결과를 기다리는 중", review: "리뷰중", blocked: "막힘", hold: "보류", late: "세션 확인", lost: "활동 미확인", input: "입력 대기" } };
both("the dot of a worker's row on the dashboard says whether it runs, waits for a result, or stands still", async () => {
  const signs = {}; // by the dot's class, the signs drawn in it
  for (const lang of ["ko", "en"]) for (const k of cases().keys()) {
    const c = cases()[k];
    const html = await drawCase(c, lang), cls = c[3] === "unknown" ? "rest" : c[3];
    const [, dot, sign] = html.match(/<div class="wn-row t-\w+(?: on)?">.*?(<span class="wn-dot[^>]*>)<svg class="si [^>]*aria-hidden="true"><use href="#ph-([a-z]+)"(?:(?!<\/svg>).)*<\/svg><\/span>/) || [];
    // The dot's class is its pace, and its name is what its sign shows: the word the row began with before the sign stood for it.
    const text = SIGN_SAYS[lang][sign];
    assert.ok(text, `${lang}: ${c[0]}: the sign ${sign} has words`);
    if (["run", "wait"].includes(sign)) assert.equal(text, MOVES[lang][c[3]], `${lang}: ${c[0]}: a worker that only runs or waits is named by its pace`);
    assert.equal(dot, `<span class="wn-dot${cls ? " " + cls : ""}" role="img" aria-label="${text}" title="${text}">`, `${lang}: ${c[0]}`);
    (signs[cls] ||= new Set()).add(sign);
    if (c[0].startsWith("stopped")) assert.match(html, lang === "en" ? /<span class="wn-age">Worker stopped 14 min</ : /<span class="wn-age">작업자 멈춤 14분</);
  }
  const page = hub("templates/dashboard.html");
  // Another shape for each, not only another colour: no sign stands for two of them.
  assert.deepEqual(Object.fromEntries(Object.entries(signs).map(([k, v]) => [k, [...v].sort()])), { run: ["run"], wait: ["review", "wait"], rest: ["blocked", "hold", "late", "lost"], "": ["input"] });
  // A row is no link, so its dot follows none.
  assert.doesNotMatch(page, /\.wn-dot:has\((?!\.si\))/);
  let jumps = 0;
  await drawPage(quiet({}), { at: before(0), workers: {}, prs: {} }, [], false, { click: { closest: q => q === ".wn-dot" ? { nextElementSibling: { matches: q => q === "a", click: () => { jumps++; } } } : null } });
  assert.equal(jumps, 0);
});

const railOf = html => html.match(/<div class="rail" aria-hidden="true"[^>]*>(.*?)<\/div>/)[1].replace(/<span>[^<]*<\/span>/g, ""); // without the names of the steps, which show under the pointer
both("the reached checkpoint of a card on the dashboard pings while the item moves, and a merged row ends in a check mark", async () => {
  for (const k of cases().keys()) {
    const c = cases()[k];
    const n = c[1].phases ?? 5, ping = c[4] ?? (c[3] === "rest" ? "" : c[3]);
    assert.equal(railOf(await drawCase(c, "en")), Array.from({ length: 8 }, (_, k) => `<i class="${[k < n && "on", k === Math.max(n, 1) - 1 && ping].filter(Boolean).join(" ")}"></i>`).join(""), c[0]);
  }
  assert.doesNotMatch(railOf(await drawCase(["not started", { status: "todo", phases: 0 }], "en")), /run|wait/);
  assert.match(railOf(await drawCase(["merged", { status: "merged", phases: 7 }, works], "en")), /^(<i class="on"><\/i>){7}<i class="on fin"><svg [^>]*><path d="[^"]+"\/><\/svg><\/i>$/);
  const page = hub("templates/dashboard.html"), less = page.match(/@media \(prefers-reduced-motion: reduce\) \{ ([^{]*)\{ animation: none !important; \}/)[1].split(",").map(x => x.trim());
  // The checkpoint alone pings: a worker's dot is a sign now, and its motion is the sign's own.
  assert.match(page, /\n\.rail i:is\(\.run, \.wait\)::after \{[^}]*animation: wn-ping 1\.6s var\(--ease\) var\(--ever\);/);
  assert.match(page, /\n\.rail i\.wait::after \{ animation-duration: 3\.2s; \}/);
  assert.ok(less.includes(".rail i::after"), "the checkpoint stands still for who asked for less motion");
  assert.doesNotMatch(page, /\.wn-dot[^{,]*::after/, "and the dot has no ring of its own");
  assert.doesNotMatch(page, /\.rail i\.on:last-child|\.wn-dot\.live/, "no ring, and no second rule for the dot");
});

// While orca worktree ps fails, the sync keeps the last reading of the workers under a fresh time and marks it (workersStale).
both("the dashboard takes no worker for working, or for stopped, from a reading that orca worktree ps no longer renews", async () => {
  const page = (worker, live, tone = "active") => drawPage(quiet({ autonomy: "high", workers: [{ item: "N1", tone, state: "At it" }], lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Rows", status: "active", phases: 5 }] }] }),
    { at: before(0), stateAt: before(40), workers: { N1: worker }, prs: {}, ...live }), old = { workersStale: true };
  const quietHub = "A worker is at work and the hub has not written its state", long = { ...works, at: before(40) }, stopped = { ...idle, at: before(14) };
  for (const [what, worker, said] of [["the same step", long, "Same step for 40 min"], ["a quiet hub", long, quietHub], ["a stopped worker", stopped, "Worker stopped 14 min"]]) {
    assert.ok((await page(worker, {})).includes(said), `${what}: said of a new reading`);
    assert.ok(!(await page(worker, old)).includes(said), `${what}: not of an old one`);
  }
  assert.match(await page(long, old), /<span class="wn-age">40 min ago</, "its age stays");
  assert.match(await page({ ...works, say: "Starts over" }, {}, "support"), /<span class="wn-say">Starts over</, "a resting worker that runs again is at work");
  assert.match(await page({ ...works, say: "Starts over" }, old, "support"), /<span class="wn-say">At it</, "from an old reading it rests, as state.js says");
  assert.match(await page({ ...works, wait: "Allow push?" }, old), /Allow push\?/, "a prompt is still a to-do");
});

both("with nothing to do the dashboard shows one card, with the items under way while the hub works on", async () => {
  const page = hub("templates/dashboard.html");
  // While the hub works on, the card names the item under way; without a sync it is the same card, and the list says only that the item was started.
  const card = (text, head) => `<div class="sec-b"><div class="rn"><div class="rn-s"><svg class="rn-a"[^>]*>.*?</svg>[^<]+</div><div class="rn-b"><b>${text}</b><p>[^<]+</p></div><div class="rn-f"><div class="rn-w"><div class="rn-p on" data-list="under"><div class="rn-fh"><span>${head}</span><span>1</span></div><ul class="rn-n"><li><b>(?:<a [^>]*>)?B(?:</a>)?</b><em>[^<]+</em><span>[^<]+</span></li></ul></div>.*?</div></div></div></section>`;
  for (const [lang, text, under, begun] of [["ko", "[^<]+", "진행 중인 작업", "시작한 작업"], ["en", "[^<]+", "Under way", "Started"]]) {
    assert.match(await drawPage(quiet({ lang }), { at: before(0), workers: {}, prs: {} }), new RegExp(card(text, under)));
    assert.match(await drawPage(quiet({ lang }), null), new RegExp(card(text, begun)), "no sync: the same card, which does not say that the item is under way");
  }
  assert.match(page, /\.rn-b:last-child \{ grid-row: 1 \/ span 2; align-self: center; \}/, "a body that stands alone is in the middle of the stub's height");
  assert.doesNotMatch(page, /class="none"|class="cup"|\.none \{|art-steam/, "the plain ticket with a cup is gone");
});

both("the id and the title of a card on the dashboard open its worker's session when there is one", async () => {
  const card = async (o = {}, live = {}, item = {}, lang = "en") => {
    const html = await drawPage(quiet({ lang, workers: [{ item: "N1", tone: "active", state: "At it", path: "/w/n1", session: "local_n1", ...o.worker }].slice(o.none ? 1 : 0), runtime: o.runtime, lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: 'Rows <b>"x"</b>', status: "active", phases: 2, ...item }] }] }),
      { at: before(0), workers: {}, prs: {}, focus: { port: 4321, token: TOKEN }, ...live });
    return [html.match(/<span class="id">(.*?) ?<\/span>/)[1], html.match(/<div class="t">(.*?)<\/div>/)[1]];
  };
  const T1 = "Rows &lt;b&gt;&quot;x&quot;&lt;/b&gt;", plain = ["<b>N1</b>", T1];
  for (const [lang, open, tip] of [["en", "Open session", "Shows this worker's worktree in Orca"], ["ko", "세션 열기", "Orca에서 이 작업자의 워크트리를 엽니다"]]) {
    const b = (name, body) => `<button type="button" class="sess" data-focus="N1" title="${tip}" aria-label="${name}, ${open.toLowerCase()}" data-tip="${open}">${body}</button>`;
    assert.deepEqual(await card({}, {}, {}, lang), [b("N1", "<b>N1</b>"), b(T1, T1)], lang);
  }
  const app = (name, body) => `<a class="sess" href="claude://code/continue?session=local_n1" title="Opens this worker's session in the Claude app" aria-label="${name}, open session" data-tip="Open session">${body}</a>`;
  assert.deepEqual(await card({ runtime: "claude-app" }), [app("N1", "<b>N1</b>"), app(T1, T1)]);
  for (const [why, o, live] of [["no worker", { none: true }], ["cleaned up", { worker: { tone: "done" } }], ["cleaned up, Claude app", { worker: { tone: "done" }, runtime: "claude-app" }], ["no sync", {}, { focus: undefined }], ["no path", { worker: { path: "" } }]])
    assert.deepEqual(await card(o, live), plain, why);
  assert.deepEqual(await card({}, {}, { id: 'N1"><i>' }), ["<b>N1&quot;&gt;&lt;i&gt;</b>", T1], "an id that is no id opens nothing");

  // The click asks the sync; a refusal shows beside the name, which stays.
  for (const [ok, tip, name, off] of [[true, "Open session", "N1, open session", false], [false, "Could not open", "N1, Could not open", true]]) {
    const calls = [], b = { dataset: { focus: "N1", tip: "Open session" }, label: "N1, open session", textContent: "N1", matches: q => q === ".sess", setAttribute(k, v) { if (k === "aria-label") this.label = v; } };
    await drawPage(quiet({}), { at: before(0), workers: {}, prs: {}, focus: { port: 4321, token: TOKEN } }, [], false, { click: { closest: q => q === "button[data-focus]" ? b : null }, fetch: async (url, init) => { calls.push([url, init.method]); return { ok, status: ok ? 204 : 404 }; } });
    assert.deepEqual([calls, b.textContent, b.dataset.tip, b.dataset.fail, b.label, b.disabled], [[[`http://127.0.0.1:4321/focus/N1?t=${TOKEN}`, "POST"]], "N1", tip, ok ? undefined : tip, name, off]);
  }
  // #PR took its plain colour from a rule after the hover rule of the same weight, so it never answered the pointer. It is one of the buttons now.
  const page = hub("templates/dashboard.html"), at = re => page.search(re), base = at(/\.node \.links > \* \{[^}]*color: var\(--text-2\);/);
  assert.ok(base > 0 && at(/\.node \.links a:is\(:hover, :focus-visible\) \{ color: var\(--clay\);/) > base);
  assert.match(page, /\.node \.t \.sess\[data-fail\]::after \{ content: attr\(data-fail\);/, "words after the title only once it failed: they move its line");
  assert.doesNotMatch(page, /\.sess[^{}]*\{[^}]*outline: (0|none)/, "the focus ring stays");
});

test("waiting tickets open the exact session, explain effects in both locales and keep decisions separate", async () => {
  const token = "a".repeat(32), at = new Date().toISOString(), terminal = "term_review", command = 'cp -R . /tmp/copy; rm -f /tmp/copy/.git';
  const prompts = [{ terminal, key: token, permission: true, actions: [], closed: true, command, purpose: "copy",
    effects: [{ op: "cp", paths: [".", "/tmp/copy"] }, { op: "rm", paths: ["/tmp/copy/.git"] }] },
    { terminal: "term_other", key: "b".repeat(32), permission: true, actions: ["allow", "deny"] }];
  const live = { at, stateAt: at, focus: { token, port: 50001 }, workers: { B: { wait: { since: Date.now() }, prompts } } };
  for (const [lang, expected] of [["en", ["Copy", "Delete", "Approve", "Deny", "Open terminal", "Original command", "unknown"]],
    ["ko", ["복사", "삭제", "승인", "거절", "터미널 열기", "명령 원문", "확인할 수 없"]]]) {
    const html = await drawPage(quiet({ lang }), live);
    for (const label of expected) assert.ok(html.includes(label), lang + " " + label);
    assert.ok(html.includes(command) && html.includes(terminal));
    assert.equal((html.match(/data-worker="focus"/g) || []).length, 2);
    assert.equal((html.match(/data-worker="allow"/g) || []).length, 1);
    assert.equal((html.match(/data-worker="deny"/g) || []).length, 1);
    assert.match(html, /<button [^>]*class="terminal"[^>]*data-worker="focus"[^>]*aria-label=/);
  }
});

test("permission targets keep their positions when worker scans finish in a different order", async () => {
  const at = new Date().toISOString(), focus = { port: 50001, token: "a".repeat(32) };
  const worker = n => ({ wait: { since: Date.now() }, prompts: [{ terminal: "term_" + n, key: String(n).repeat(32), permission: true, actions: ["deny"] }] });
  const positions = async workers => [...(await drawPage(quiet({}), { at, stateAt: at, focus, workers }))
    .matchAll(/data-worker="focus" data-key="([^"]+)"/g)].map(m => m[1]);
  const A3C = worker(1), B3 = worker(2);
  const first = await positions({ A3C, B3 });
  assert.equal(first.length, 2);
  assert.deepEqual(await positions({ B3, A3C }), first);
});

// Two tickets can have the same item and path. Only the opaque key distinguishes their waiting terminals.
async function waitingPage(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const at = new Date().toISOString(), focus = { port: 50001, token: "a".repeat(32) };
  const prompts = [1, 2].map(n => ({ terminal: "term_" + n, key: String(n).repeat(32), permission: true, actions: ["allow", "deny"] }));
  const live = { at, stateAt: at, focus, workers: { B3: { waits: prompts.map(p => ({ wait: { since: Date.now() }, terminal: p.terminal, prompts: [p] })) } } };
  const posts = [], on = {}, listen = (type, fn) => (on[type] ||= []).push(fn);
  let over, ctx;
  const html = await drawPage(quiet({ workers: [{ item: "B3", path: "/work", tone: "active" }] }), live, [], false, {
    setup(window, app) {
      ctx = window;
      Object.assign(ctx, { setTimeout, clearTimeout, addEventListener: listen });
      ctx.document.addEventListener = listen;
      app.querySelector = q => over && q.includes(`[data-key="${over.dataset.key}"]`) && q.includes(":hover") ? over : null;
    },
    fetch: async (url, init) => {
      posts.push([url, init.method, JSON.parse(init.body)]);
      return { ok: true, json: async () => ({ status: "focused" }) };
    }
  });
  const buttons = [...html.matchAll(/<span class="stub"><b>B3<\/b><small><button type="button" class="terminal" data-worker="focus" data-key="(\w+)"[^>]*aria-label="([^"]+)"/g)].map(([, key, label]) => {
    const row = { querySelector: () => ({ value: "a private draft" }), querySelectorAll: () => [] };
    const button = { dataset: { worker: "focus", key }, label, closest: q => q === "li" ? row : q === "button[data-worker]" || q === 'button[data-worker="focus"]' ? button : null };
    return button;
  });
  assert.deepEqual(buttons.map(b => b.label), ["Open terminal · B3 · term_1", "Open terminal · B3 · term_2"]);
  const fire = (type, target, event = {}) => {
    if (type === "pointermove") over = target;
    if (type === "pointerleave") over = null;
    if (type === "focusin") ctx.document.activeElement = target;
    for (const fn of on[type] || []) fn({ type, target, isTrusted: true, pointerType: "mouse", buttons: 0, ...event });
  };
  const pass = async ms => { t.mock.timers.tick(ms); await new Promise(r => setImmediate(r)); };
  const expected = n => ["http://127.0.0.1:50001/worker-action", "POST", { token: focus.token, key: prompts[n].key, action: "focus" }];
  return { buttons, posts, fire, pass, expected, live, tick: () => ctx.tick() };
}

test("a deliberate hover opens only the second waiting terminal on the same worktree, once", async t => {
  const { buttons: [, second], posts, fire, pass, expected } = await waitingPage(t);
  fire("pointermove", second);
  await pass(399);
  assert.deepEqual(posts, [], "passing over a number is not enough");
  await pass(1);
  assert.deepEqual(posts, [expected(1)]);
  fire("blur", second); // Switching to Orca itself takes focus away from the page.
  fire("focus", second);
  fire("pointermove", second);
  await pass(1000);
  assert.deepEqual(posts, [expected(1)], "staying on the number does not switch again");
});

test("leaving a waiting ticket cancels the dwell even when the mouse comes straight back", async t => {
  const { buttons: [first, second], posts, fire, pass, expected } = await waitingPage(t);
  fire("pointermove", first);
  await pass(250);
  fire("pointerleave", first);
  fire("pointermove", first);
  await pass(200);
  assert.deepEqual(posts, [], "the first visit must not count toward the second");
  fire("pointerleave", first);
  fire("pointermove", second);
  await pass(500);
  assert.deepEqual(posts, [expected(1)]);
  fire("pointerleave", second);
  fire("pointermove", second);
  await pass(500);
  assert.deepEqual(posts, [expected(1), expected(1)], "a new deliberate visit can switch again");
});

test("a click or keyboard activation opens the terminal immediately and consumes a pending hover", async t => {
  const { buttons, posts, fire, pass, expected } = await waitingPage(t);
  for (const [i, button] of buttons.entries()) {
    fire("pointermove", button);
    await pass(100);
    if (!i) fire("pointerdown", button, { buttons: 1 });
    fire("click", button, { detail: i ? 0 : 1 });
    const sent = buttons.slice(0, i + 1).map((_, n) => expected(n));
    assert.deepEqual(posts, sent, "native click, including Enter or Space");
    await pass(100);
    fire("pointermove", button);
    await pass(700);
    assert.deepEqual(posts, sent, "the same visit has no second switch");
    fire("pointerleave", button);
  }
});

test("a cancelled gesture, a held press or leaving the dashboard stops a pending switch", async t => {
  const { buttons: [first], posts, fire, pass } = await waitingPage(t);
  for (const type of ["pointercancel", "pointerdown", "blur", "visibilitychange"]) {
    fire("pointermove", first);
    await pass(200);
    fire(type, first);
    await pass(500);
    assert.deepEqual(posts, [], type);
    fire("pointerleave", first);
  }
});

test("only trusted mouse movement starts a hover, never a touch, drag or synthetic event", async t => {
  const { buttons: [first], posts, fire, pass } = await waitingPage(t);
  for (const event of [{ pointerType: "touch" }, { buttons: 1 }, { isTrusted: false }]) {
    fire("pointermove", first, event);
    await pass(500);
    assert.deepEqual(posts, []);
    fire("pointerleave", first);
  }
});

test("a newer wait on the same terminal invalidates a hover even when typing delays a redraw", async t => {
  const { buttons: [first], posts, fire, pass, live, tick } = await waitingPage(t);
  fire("focusin", { dataset: { reason: first.dataset.key }, value: "draft", matches: q => q === "input[data-reason]" });
  fire("pointermove", first);
  await pass(200);
  live.workers.B3.waits[0].prompts[0].key = "c".repeat(32);
  await tick();
  await pass(500);
  assert.deepEqual(posts, [], "neither the old nor the replacement prompt");
});
