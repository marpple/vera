"use strict";
// Keeps true, in both channels: an item with `pr: false` is a job without a pull request (a review that ends in a report, a check after
// other items merged). It stands in a lane with `countsAsPr` until it is parked, on the dashboard with its title, its worker and its state and takes a place, and nothing counts it as a
// pull request: not the plan, the limit, a stage review, the headline, the steps, the checkpoint table or the preview's diagram. While it is open
// the hub is not done; finished, it is in the final report and its worker's row goes to archive.js. A parked pull request, which has a worker row in
// a lane without `countsAsPr` too, is counted as before. Scripts run over hub folders in a temp folder, the page is drawn by page.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { spawnSync } = require("node:child_process");
const { draw } = require("./page.cjs"), start = require("./start.cjs");

const ROOT = path.join(__dirname, "..");
const item = (id, status, more = {}) => ({ id, title: `Title ${id}`, status, phases: status === "merged" ? 8 : 0, base: "main", ...(status === "todo" ? { ext: "Waits" } : {}), ...more });
const job = (status, more = {}) => item("J1", status, { title: "Read it all against the spec", pr: false, ...more });
const lane = (name, items, countsAsPr = true) => ({ name, countsAsPr, items });
const row = (id, tone = "active", state = "Reading the code") => ({ lane: "Work", item: id, worktree: `w-${id}`, path: `/w/${id}`, state, tone });
// Fourteen merged and T1 left to start, at a limit of 15. `other` stands in a lane of its own.
const plan = (other = [], workers = [], more = {}) => ({ v: 2, runId: "run_1", title: "Shop", lang: "en", planLimit: 15, workerCap: 3, baseBranch: "main", hashForm: 2, autonomy: "high", ask: "", summary: ["All goes on."], needs: [], decisions: [], log: [], workers,
  lanes: [lane("Work", [...Array.from({ length: 14 }, (_, k) => item(`M${k + 1}`, "merged", { pr: k + 1 })), item("T1", "todo")]), ...other], ...more });
// The job in work and finished, in a lane of either kind, with its worker's row and without.
const JOBS = [true, false].flatMap(own => [["in work", "active", [row("J1")]], ["finished", "merged", [row("J1", "done")]], ["finished, its row gone", "merged", []], ["after another item", "todo", [], { after: ["T1"] }]]
  .map(([what, status, workers, more]) => [`${what}, countsAsPr ${own}`, [lane("Checks", [job(status, more)], own)], workers]));
const PARKED = [[lane("On hold", [item("K1", "todo", { pr: 90 })], false)], [row("K1", "done")]];

for (const [channel, root] of [["Stable", ""], ["Canary", "canary/"]]) {
  const HUB = path.join(ROOT, root, "skills", "hub"), DASHBOARD = `${root}skills/hub/templates/dashboard.html`;
  function folder(t, S, A) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "no-pull-request-")));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S)};\n`);
    if (A) fs.writeFileSync(path.join(dir, "archive.js"), `window.HUB_ARCHIVE = ${JSON.stringify(A)};\n`);
    const run = (script, ...args) => { const r = spawnSync(process.execPath, [path.join(HUB, "scripts", script), dir, ...args], { encoding: "utf8", timeout: 30000, killSignal: "SIGKILL" }); return [r.status, r.stdout.trimEnd()]; };
    return { dir, run, load: (file, name) => { const w = {}; new Function("window", fs.readFileSync(path.join(dir, file), "utf8"))(w); return w[name]; } };
  }
  // What the sync says is left undone, from a copy of its file, since it keeps its notes in the folder it lies in. Loaded, it starts nothing.
  function sync(t) {
    const file = path.join(folder(t, plan()).dir, "sync.cjs"), m = new Module(file);
    m.filename = file;
    m._compile(fs.readFileSync(path.join(HUB, "templates", "sync.cjs"), "utf8") + "\nmodule.exports = { owedReview, undone };\n", file);
    return { owed: m.exports.owedReview, closes: S => m.exports.undone(S, null, {}).some(x => x.key.startsWith("close ")) };
  }

  test(`${channel}: a job without a pull request takes no place in the plan, and the last item of a plan at its limit starts`, t => {
    const { owed } = sync(t);
    for (const [what, lanes, workers] of JOBS) {
      const S = plan(lanes, workers), h = folder(t, S);
      assert.match(h.run("startcheck.cjs", "T1", h.dir).join(" "), /^0 ok: T1 waits for no unmerged item/, what);
      assert.doesNotMatch(h.run("startcheck.cjs")[1], /plan:/, what);
      assert.doesNotMatch(h.run("statecheck.cjs")[1], /planLimit|stage review/, what);
      assert.equal(owed(S), "", what);
    }
    const moved = folder(t, plan([lane("Checks", [job("merged")])]), { items: { J1: { done: "It holds." } }, decisions: [], workers: [row("J1", "done")] });
    assert.match(moved.run("startcheck.cjs", "T1", moved.dir)[1], /^ok: T1/, "once archive.js holds its fields and its row");
  });

  test(`${channel}: a job without a pull request starts at the limit of the plan, which holds the next pull request alone`, t => {
    const full = S => { S.lanes[0].items.push(item("T2", "active")); S.workers.push(row("T2")); return S; };
    const h = folder(t, full(plan([lane("Checks", [job("todo")])])));
    assert.match(h.run("startcheck.cjs", "J1", h.dir)[1], /^ok: J1 waits for no unmerged item/);
    assert.match(h.run("startcheck.cjs", "T1", h.dir)[1], /^held: T1 would be PR 16 through this hub/);
  });

  test(`${channel}: a job that has not started moves to another stage with the items before it, and a pull request with a number does not`, t => {
    const S = pr => plan([lane("Checks", [job("todo", pr)])], [], { project: "Shop", stage: 1, stages: 2, planLimit: 15, decisions: [{ id: "CUT-1", by: "hub", status: "answered", items: [], text: "The numbers.", answer: "They move.", verdict: "move", count: 16, limit: 15, to: 2, moved: ["T1", "J1"] }] });
    for (const [pr, want] of [[{}, /^0 ok: /], [{ pr: 7 }, /^2 refused: 1 problem in state\.js\nproblem: J1: --moved: it has a worker row, a branch or a PR/]]) {
      const top = folder(t, S(pr)), h = { dir: path.join(top.dir, "shop-s1-base") };
      fs.mkdirSync(h.dir);
      fs.writeFileSync(path.join(h.dir, "spec.md"), "Project: shop.project.md · stage 1 of 2\n\n# Spec\n");
      fs.writeFileSync(path.join(top.dir, "shop.project.md"), ["Status: open", "", "## Stages", "", "Order: 1 → 2", "", "| No. | What it gives | Comes after | Work | Done when | Waits | Where |", "|---|---|---|---|---|---|---|",
        "| 1 | One | | T0 | C1 | | `shop-s1-base` |", "| 2 | Two | stage 1 | T1, J1 | C2 | | `shop-s2-rest` |", "", "## Carried forward", ""].join("\n"));
      const check = (S, ...args) => { fs.writeFileSync(path.join(h.dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S)};\n`); const r = spawnSync(process.execPath, [path.join(HUB, "scripts/statecheck.cjs"), h.dir, ...args], { encoding: "utf8", timeout: 30000 }); return `${r.status} ${r.stdout}`; };
      assert.match(check(S(pr)), /^0 ok: /);
      const left = S(pr); left.lanes[0].items.pop(); left.lanes.pop();
      assert.match(check(left, "--moved", "T1,J1"), want);
    }
  });

  test(`${channel}: a parked pull request with a worker row is counted as before`, t => {
    const { owed } = sync(t);
    for (const pr of [90, undefined, null]) {
      const [[on], workers] = structuredClone(PARKED);
      if (pr === undefined) delete on.items[0].pr; else on.items[0].pr = pr;
      const S = plan([on], workers), h = folder(t, S);
      assert.match(h.run("startcheck.cjs", "T1", h.dir)[1], /^held: T1 would be PR 16 through this hub, over its limit of 15/, `pr ${pr}`);
      assert.match(h.run("statecheck.cjs")[1], /warn: planLimit: 16 PR items are planned/, `pr ${pr}`);
      assert.equal(owed(S), "16", `pr ${pr}`);
    }
  });

  test(`${channel}: an open job without a pull request holds the close, and a finished one does not`, t => {
    const { closes } = sync(t), all = (lanes, workers = []) => { const S = plan(lanes, workers); S.lanes[0].items[14].status = "merged"; return S; };
    assert.equal(closes(all([])), true, "without a job");
    for (const status of ["todo", "active", "blocked"]) assert.equal(closes(all([lane("Checks", [job(status)])])), false, status);
    assert.equal(closes(all([lane("Checks", [job("merged")])], [row("J1")])), true, "finished, its worker not cleaned up yet");
    assert.equal(closes(all([lane("On hold", [job("todo")], false)])), true, "a parked job holds nothing");
    assert.deepEqual(["active", "merged"].map(status => closes({ ...plan(), lanes: [lane("Checks", [job(status)])] })), [false, true], "a hub that holds jobs alone");
    assert.equal(closes(all(PARKED[0], PARKED[1])), true, "a parked pull request holds nothing");
  });

  test(`${channel}: the final report names a finished job apart from the merged pull requests, and its worker's row goes to archive.js`, t => {
    for (const [lang, head, merged] of [["en", "Finished without a pull request", "Merged pull requests"], ["ko", "PR 없이 끝난 작업", "병합한 PR"]]) {
      const S = plan([lane("Checks", [job("merged", { done: "Every line of the spec holds." })])], [row("J1", "done")], { lang }), h = folder(t, S);
      for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(h.dir, f));
      assert.match(h.run("archive.cjs")[1], /^ok: moved \d+ items?, 0 decisions, and 1 worker row to archive\.js$/);
      assert.deepEqual([h.load("state.js", "HUB_STATE").workers, h.load("archive.js", "HUB_ARCHIVE").workers.map(w => w.item)], [[], ["J1"]]);
      assert.equal(h.load("state.js", "HUB_STATE").lanes[1].items[0].pr, false, "the stub keeps the mark");
      h.run("report.cjs");
      const file = path.join(h.dir, "report.json"), r = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.deepEqual([(r.jobs || []).map(i => i.id), r.items.length, r.items.some(i => i.id === "J1")], [["J1"], 14, false]);
      fs.writeFileSync(file, JSON.stringify({ ...r, lead: "Done.", noCi: [], specChanges: [], offBaseline: [], kept: [], checks: [], stalls: [{ item: "J1", title: "It waited", text: "For a limit.", minutes: 5 }].slice(root ? 0 : 1), ...(root ? { span: { began: "", merged: "" } } : { stalls: undefined, checks: undefined }) }));
      const said = h.run("report.cjs"), md = fs.existsSync(path.join(h.dir, "report.md")) ? fs.readFileSync(path.join(h.dir, "report.md"), "utf8") : said[1];
      assert.match(said[1], /^ok: report\.md: 14 merged, 0 left to do$/);
      const part = name => (md.split(`\n## ${name}\n`)[1] || "").split("\n## ")[0];
      assert.equal(part(head).trim(), "- J1: Every line of the spec holds.");
      assert.doesNotMatch(part(merged), /J1/);
      fs.rmSync(path.join(h.dir, "archive.js")); fs.mkdirSync(path.join(h.dir, "specs")); fs.writeFileSync(path.join(h.dir, "specs", "J1.md"), "x\n");
      assert.match(h.run("report.cjs")[1], /^lost: J1: /m, "the report says that the history of a job is gone");
      assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).care[0].lost, ["J1"]);
      if (root) {
        assert.match(h.run("pages.cjs", "closing").join(" "), /^0 /);
        assert.match(fs.readFileSync(path.join(h.dir, "closing.html"), "utf8"), /"jobs":\[\{"id":"J1"/);
      }
    }
  });

  // ---- The page ----
  const live = { hubSession: { state: "waiting", since: new Date().toISOString(), say: "", wakes: { count: 0, at: null } }, workers: { J1: { state: "working", at: new Date().toISOString() } } };
  const page = (lang, lanes, workers, more = {}) => draw(DASHBOARD, { state: { ...plan(lanes, workers), lang, ...more }, live }).then(p => p.html());
  const words = html => html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const inUse = html => [...(html.match(/<div class="cur">([\s\S]*?)<\/dd>/) || ["", ""])[1].matchAll(/<div><span class="ids"><b>(.*?)<\/b><\/span><small>(.*?)<\/small>/g)].map(m => m.slice(1));
  const agents = html => [...html.matchAll(/<div class="wn-row [\s\S]*?<\/div><\/div>/g)].map(m => words(m[0]));
  const cards = html => Object.fromEntries([...html.matchAll(/<div class="node [^"]*" id="i-(\w+)">[\s\S]*?(?=<div class="node |<div class="lane"|<\/section>)/g)].map(m => [m[1], m[0]]));
  // What says how far the pull requests are: the headline, the figures, the bar, the steps, the table, and the preview's diagram.
  const counted = html => [/<h1>.*?<\/h1>/, /<div class="figs">[\s\S]*?(?=<div class="about">)/, /<div class="prog"[\s\S]*?<\/div>/, /<svg class="mk" viewBox="0 0 60 60" aria-hidden="true"><circle class="nd[\s\S]*?<\/svg>/, /<div class="track"[\s\S]*?<\/section>/, /<div class="tablewrap">[\s\S]*?<\/table>/, /<div class="fm">[\s\S]*?(?=<div class="lane[ "])/]
    .map(re => (html.match(re) || [""])[0].replace(/ b-\w+ a-\w+[^>]*/, ""));

  test(`${channel}: the HUB card and the list of agents name a job in work by its title and its state, and its card claims no step`, async () => {
    for (const lang of ["en", "ko"]) for (const own of [true, false]) {
      const html = await page(lang, [lane("Checks", [job("active")], own)], [row("J1")]);
      assert.deepEqual(inUse(html), [["J1", "Read it all against the spec"]]);
      assert.match(html, /<b>1<\/b>\/3/, "it takes a place");
      assert.equal(agents(html).length, 1);
      assert.match(agents(html)[0], /J1 Read it all against the spec Reading the code/);
      assert.doesNotMatch(cards(html).J1, /class="rail"/, "the eight steps are a pull request's");
    }
  });

  if (root) test(`${channel}: no view of the page counts the steps of a job`, async () => {
    const S = plan([lane("Checks", [job("active")])], [row("J1")]);
    for (const view of ["r", "l"]) {
      const p = await draw(DASHBOARD, { state: S, live });
      Object.assign(p.ctx.document.documentElement ||= {}, { dataset: { view } });
      await p.run("render()");
      assert.match(cards(p.html()).T1, /class="vw-step"/, "a pull request's are");
      assert.doesNotMatch(cards(p.html()).J1, /class="vw-step"/, view);
    }
  });

  if (root) for (const lang of ["en", "ko"]) test(`${channel}, ${lang}: the plan on the start page lists a job and counts the pull requests alone`, async t => {
    const h = start.hub(t, root, { lang, serve: false }), PLAN = { id: "PLAN", status: "open", text: "Start?", options: ["Go", "Change"], recommend: "Go", items: ["N1"] };
    fs.writeFileSync(h.at("dashboard.html"), "");
    for (const status of ["open", "answered"]) {
      const at = await start.open(h, { live: () => null, of: { live: {}, state: { autonomy: "low", workerCap: 2, lanes: [lane("Base", [item("N1", "todo"), item("N2", "todo")]), lane("Checks", [job("todo")])], decisions: [{ ...PLAN, status, ...(status === "answered" && { answer: "Go" }) }] } } });
      const html = at.p.html().match(/<section class="sec" id="plan"[\s\S]*?<\/section>/)[0];
      assert.equal(words(html.match(/<span class="stub">[\s\S]*?<\/span>/)[0]), "2 PR", status);
      assert.match(html, /Read it all against the spec/, "the job is in the list");
    }
  });

  test(`${channel}: a worker row whose item stands in no lane has its state beside the id`, async () => {
    for (const lang of ["en", "ko"]) {
      const html = await page(lang, [], [row("R7", "active", "Reading the <code>")]);
      assert.deepEqual(inUse(html), [["R7", "Reading the &lt;code&gt;"]]);
      assert.match(agents(html)[0], /^R7 .*Reading the/);
    }
  });

  test(`${channel}: the headline, the steps, the table and the diagram are the same with a job and without`, async () => {
    for (const lang of ["en", "ko"]) for (const last of ["todo", "merged"]) {
      const at = lanes => { const S = plan(lanes); S.lanes[0].items[14].status = last; S.lanes[0].items[14].ext = "Waits"; return { lanes: S.lanes }; };
      const none = counted(await page(lang, [], [], at([])));
      assert.equal(none.filter(Boolean).length, 5 + !!root + (last === "merged"), "the parts are there");
      for (const [what, lanes, workers] of JOBS) assert.deepEqual(counted(await page(lang, lanes, workers, at(lanes))), none, `${lang}, T1 ${last}: ${what}`);
    }
  });

  test(`${channel}: a pull request that follows a job waits for it, and the diagram misses nothing`, async () => {
    if (root) for (const [lang, none, all] of [["en", "No pull request is under way now", "Every pull request is merged"], ["ko", "지금 진행 중인 PR이 없습니다", "PR이 모두 병합되었습니다"]]) {
      const S = plan([lane("Checks", [job("active")])]), head = async () => words((await page(lang, [], [row("J1")], { lanes: S.lanes })).match(/<div class="fm-h">[\s\S]*?<\/b>/)[0]);
      assert.equal(await head(), none, "true while the job alone is at work");
      S.lanes[0].items[14].status = "merged";
      assert.equal(await head(), all);
    }
    const lanes = [lane("Checks", [job("todo"), item("N1", "todo")])], html = await page("en", lanes, []);
    assert.match(words(html.match(/<div class="later">[\s\S]*?<\/div><\/dd><\/div>/)[0]), /N1$/, "the HUB card names it for later");
    assert.doesNotMatch(html, /fm-bad/, "no item that is not there");
    if (root) for (const [lang, alone, after] of [["en", "Waits for no other", ids => `after ${ids}`], ["ko", "따로 대기", ids => `${ids} 다음`]]) {
      const box = async (...lanes) => words(((await page(lang, lanes, [])).match(/<a class="fm-i [^>]*data-k="N1"[\s\S]*?<\/a>/) || [""])[0]), N1 = more => item("N1", "todo", more);
      for (const status of ["todo", "active"]) for (const lanes of [[lane("Checks", [job(status), N1()])], [lane("Checks", [job(status)]), lane("Next", [N1({ after: ["J1"] })])]]) {
        const says = await box(...lanes);
        assert.ok(says.includes(after("J1")) && !says.includes(alone), `${status}: ${says}`);
      }
      assert.ok((await box(lane("Checks", [job("merged"), N1()]))).includes(alone), "a finished job holds nothing");
      assert.ok((await box(lane("Checks", [job("todo", { after: ["T1"] }), N1()]))).includes("T1, J1"), "what the job waits for stands before it too");
    }
  });

  test(`${channel}: a finished job is called finished, and never merged`, async () => {
    for (const [lang, done, merged] of [["en", "Finished", "Merged"], ["ko", "끝남", "병합"]]) for (const own of [true, false]) for (const sum of [false, true]) {
      const p = await draw(DASHBOARD, { state: { ...plan([lane("Checks", [job("merged")], own)], [row("J1", "done")]), lang }, live });
      if (sum) { p.run('SUM["Checks"] = true'); await p.run("render()"); }
      const at = p.html().indexOf("<b>Checks</b>"), band = p.html().slice(at, p.html().indexOf("</section>", at));
      assert.match(band, new RegExp(`${done} 1/1`));
      assert.match(band, new RegExp(`<title>${done}</title>`));
      assert.doesNotMatch(band, new RegExp(merged));
      assert.doesNotMatch((p.html().match(/data-list="merged">[\s\S]*?<\/ul>/) || [""])[0], /J1/, "nor in the list of what merged");
    }
  });

  test(`${channel}: with the last pull request merged and a job open, the page does not say that the hub closes`, async () => {
    for (const lang of ["en", "ko"]) {
      const at = (status, workers, own = true) => { const S = plan([lane("Checks", [job(status)], own)], workers); S.lanes[0].items[14].status = "merged"; return page(lang, [], workers, { lanes: S.lanes }); };
      const open = await at("active", [row("J1")]), done = await at("merged", [row("J1", "done")]), says = [/<div class="hb-say whole">/, /class="bot b-done/];
      assert.deepEqual(says.map(re => re.test(open)), [false, false], "open");
      assert.deepEqual(says.map(re => re.test(done)), [true, true], "finished");
      const parked = await at("todo", [], false), alone = [];
      for (const status of ["active", "merged"]) alone.push(await page(lang, [], [], { lanes: [lane("Checks", [job(status)])] }));
      assert.deepEqual(says.map(re => re.test(parked)), [true, true], "a parked job holds nothing");
      assert.deepEqual(alone.map(html => says[0].test(html)), [false, true], "a hub that holds jobs alone, which has no figures");
    }
  });

  const CLOSES = { en: ["Every PR is merged, and the hub is closing. Keep its session open until its final report.", "Every job is finished, and the hub is closing. Keep its session open until its final report."], ko: ["PR이 모두 병합되어 허브가 마무리하고 있습니다. 최종 보고가 나올 때까지 HUB 세션을 닫지 말아 주세요.", "작업이 모두 끝나 허브가 마무리하고 있습니다. 최종 보고가 나올 때까지 HUB 세션을 닫지 말아 주세요."] };
  const closing = html => (html.match(/<div class="hb-say whole">([^<]*)/) || ["", ""])[1];
  test(`${channel}: a hub that had no pull request says at its close that its jobs are finished, and one that had some that they are merged`, async () => {
    for (const lang of ["en", "ko"]) {
      const S = plan([lane("Checks", [job("merged")])]); S.lanes[0].items[14].status = "merged";
      assert.equal(closing(await page(lang, [], [], { lanes: S.lanes })), CLOSES[lang][0]);
      assert.equal(closing(await page(lang, [], [], { lanes: [S.lanes[1]] })), CLOSES[lang][1]);
    }
  });

  test(`${channel}: the page says that the hub closes when the sync says so: a worker at work on an item of another lane holds both`, async t => {
    const { closes } = sync(t);
    for (const lang of ["en", "ko"]) for (const [what, workers, want] of [["at work", [row("X1")], false], ["cleaned up", [row("X1", "done")], true], ["a row left of a merged item", [row("T1")], true], ["nobody", [], true]]) {
      const S = plan([lane("Another owner", [item("X1", "active")], false)], workers, { lang }); S.lanes[0].items[14].status = "merged";
      const html = await page(lang, [], workers, { lanes: S.lanes });
      assert.deepEqual([closes(S), !!closing(html), /class="bot b-done/.test(html)], [want, want, want], `${lang}: ${what}`);
    }
  });

  test(`${channel}: the card of no to-do calls a job at work by the word of its own card, and a pull request by its stage`, async () => {
    for (const [lang, works, stage] of [["en", "Working", "Implementation"], ["ko", "작업중", "구현 단계"]]) {
      const html = await page(lang, [lane("Checks", [job("active"), item("N1", "active")])], [row("J1"), row("N1")]), list = html.match(/data-list="under">[\s\S]*?<\/ul>/)[0];
      assert.deepEqual([...list.matchAll(/<li><b>([\s\S]*?)<\/b><em>(.*?)<\/em>/g)].map(m => [words(m[1]), m[2]]), [["J1", works], ["N1", stage]]);
    }
  });

  if (root) test(`${channel}: the line over the diagram names no id that only a job names, and no item as waiting for itself`, async () => {
    const N1 = more => item("N1", "todo", more), bad = async (...lanes) => words(((await page("en", lanes, [])).match(/<span class="fm-bad">.*?<\/span>/) || [""])[0]);
    assert.equal(await bad(lane("Checks", [job("todo", { after: ["X9"] }), N1()])), "", "X9 is named by the job alone");
    assert.equal(await bad(lane("Checks", [job("todo", { after: ["N1"] }), N1()])), "", "the job and N1 wait for each other");
    assert.match(await bad(lane("Checks", [job("todo", { after: ["X9"] }), N1({ after: ["X8", "N1"] })])), /\(N1 → X8\).*\(N1 ↔ N1\)/, "what N1 itself names is still said");
  });
}
