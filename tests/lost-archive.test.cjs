"use strict";
// Keeps true: a hub whose archive.js is gone, or lacks an item, says so in three scripts, and one that lost nothing hears no word of it. After
// references/lost-archive.md, archive.cjs works again and the report still names the loss. Each case runs both channels over a hub folder of its own.
require("./git-env.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const MOVED = "ok: moved 3 items, 2 decisions, and 2 worker rows to archive.js";
const stub = (id, more) => ({ id, title: `Title ${id}`, status: "merged", phases: 8, pr: Number(id.slice(1)), ...more });
const merged = (id, more) => stub(id, { done: `What ${id} delivered.`, branch: `feat/${id}`, prUrl: `https://github.com/o/r/pull/${id.slice(1)}`, mergeSha: "abcdef1234567", ...more });
const alone = (id, item) => ({ id, by: "hub", status: "answered", text: `Split ${item}?`, answer: "No.", items: [item] });
// Three merged items with a worker, one still in work, and one of another owner.
const sample = () => ({ v: 2, title: "Notify", lang: "en", runId: "run_1", closed: false, log: [], decisions: [alone("D1", "N1"), alone("D2", "N2")],
  workers: [{ item: "N1", tone: "done" }, { item: "N2", tone: "done" }, { item: "N4", tone: "active" }],
  lanes: [{ name: "Earlier (another owner)", countsAsPr: false, items: [stub("P9")] },
    { name: "Base", countsAsPr: true, items: [merged("N1"), merged("N2"), merged("N3", { repo: "o/other" }), { id: "N4", title: "Title N4", status: "active", phases: 1, branch: "feat/N4" }] }] });
const js = (name, v) => `window.${name} = ${JSON.stringify(v, null, 1)};\n`, warned = lines => lines.filter(l => String(l).startsWith("warn: archive.js:"));

for (const [channel, root] of [["Stable", ""], ["Canary", "canary/"]]) {
  const HUB = path.join(__dirname, "..", root, "skills", "hub");
  // A hub folder with the pages a resume copies, and the task spec of each item that got a worker.
  const hub = (t, S, files = []) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lost-archive-"))), at = f => path.join(dir, f), read = f => fs.readFileSync(at(f), "utf8");
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const put = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
    for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), at(f));
    for (const f of [...["N1", "N2", "N3", "N4"].map(id => `specs/${id}.md`), ...files]) put(f, f.endsWith(".js") ? "window.HUB_WALK = {};\n" : "LGTM\n");
    put("state.js", js("HUB_STATE", S));
    const run = name => { const r = spawnSync(process.execPath, [path.join(HUB, "scripts", `${name}.cjs`), dir], { encoding: "utf8", timeout: 20000 }); assert.strictEqual(r.stderr, ""); return [r.status, ...r.stdout.trimEnd().split("\n")]; };
    const edit = (f, name, change) => { const window = {}; new Function("window", read(f))(window); change(window[name]); put(f, js(name, window[name])); };
    // The report with the words a hub with nothing special writes.
    const report = () => {
      run("report"); const r = JSON.parse(read("report.json"));
      Object.assign(r, { lead: "Everything merged.", noCi: [], specChanges: [], offBaseline: [], kept: [] }, "span" in r && { checks: [], stalls: [], span: { began: "", merged: "" } });
      for (const d of r.alone) d.why = "It is small.";
      put("report.json", JSON.stringify(r));
      return run("report");
    };
    return { run, read, edit, report, text: f => fs.existsSync(at(f)) && read(f), rm: f => fs.rmSync(at(f)) };
  };

  for (const [name, lose, all, says] of [["archive.js gone", h => h.rm("archive.js"), "N1, N2, N3", "it is gone"],
    ["one item missing from archive.js", h => h.edit("archive.js", "HUB_ARCHIVE", A => { delete A.items.N2; }), "N2", "it lacks"]]) {
    test(`${channel}: with ${name}, archive.cjs refuses and writes nothing, statecheck.cjs warns, and the report names the items`, t => {
      const h = hub(t, sample()), named = (line, start) => assert.ok(String(line).startsWith(start) && line.includes(`${all}:`) && line.includes("references/lost-archive.md"), line);
      assert.deepStrictEqual([h.run("archive"), warned(h.run("statecheck"))], [[0, MOVED], []]);
      lose(h);
      h.edit("state.js", "HUB_STATE", S => { Object.assign(S.lanes[1].items[3], merged("N4")); S.workers[0].tone = "done"; }); // N4 could move now
      const before = ["state.js", "archive.js"].map(h.text), [code, line, ...more] = h.run("archive");
      assert.deepStrictEqual([code, more, ["state.js", "archive.js"].map(h.text)], [2, [], before], line);
      named(line, "refused: archive.js ");
      for (const run of ["first", "second"]) { // the saved copy of state.js holds the same stubs, and the loss is no less true
        const [status, first, ...lines] = h.run("statecheck"), [warn, ...rest] = warned(lines);
        assert.deepStrictEqual([status, first.slice(0, 3), rest], [0, "ok:", []], run);
        named(warn, `warn: archive.js: ${says}`);
      }
      const [status, ok, last] = h.report(), care = h.read("report.md").split("\n## What to know\n")[1]?.split("\n## ")[0];
      assert.deepStrictEqual([status, ok], [0, "ok: report.md: 4 merged, 0 left to do"]);
      named(last, `lost: ${all}: `);
      assert.ok(care.includes(`its own record of ${all}. What it decided alone`) && !care.includes("N4"), care);
      assert.strictEqual(JSON.parse(h.read("report.json")).care.length, 1, "a later run adds no second entry");
    });
  }

  test(`${channel}: a hub that lost nothing hears no word of it, and its first archive works`, t => {
    const others = sample(), early = sample(), older = sample();
    // Only another owner's merged items: one that never had more than a stub, and one with a link, which archive.cjs moves.
    others.lanes[0].items.push(stub("P8", { prUrl: "https://github.com/o/r/pull/8" })); others.lanes[1].items.splice(0, 3);
    Object.assign(others, { workers: [others.workers[2]], decisions: [] });
    early.lanes[1].items.unshift(stub("N0", { after: ["P9"] })); // an own item that merged before the hub began
    older.lanes[1].items.splice(0, 3, stub("N1", { mergeSha: "abcdef1" })); // a folder of an older version, with the fields of that time
    for (const [S, moved] of [[sample(), MOVED], [others, "ok: moved 1 item, 0 decisions, and 0 worker rows to archive.js"], [early, MOVED], [older, "ok: moved 1 item, 1 decision, and 1 worker row to archive.js"]]) {
      const h = hub(t, S);
      assert.deepStrictEqual(warned(h.run("statecheck")), []);
      assert.doesNotMatch(h.run("report").join("\n"), /^lost:/m);
      assert.deepStrictEqual([h.run("archive"), warned(h.run("statecheck"))], [[0, moved], []]);
    }
  });

  test(`${channel}: an item is the hub's own by any file it left in the folder, or its worker row, whatever its lane`, t => {
    // P9 was on hold, and merged later: its lane is not one of pull requests.
    for (const file of ["specs/P9.md", "reviews/P9-r1.md", "walkthroughs/P9-w1.js", ""]) {
      const S = sample(), h = hub(t, file ? S : { ...S, workers: [...S.workers, { item: "P9", tone: "done" }] }, file ? [file] : []);
      assert.match(h.run("archive")[1], /^refused: archive\.js is gone[^:]* of P9:/, file);
      assert.match(h.run("report").pop(), /^lost: P9: /, file);
    }
    assert.deepStrictEqual(hub(t, sample(), ["reviews/P9-rest-r1.md"]).run("archive"), [0, MOVED], "a file of P9-rest is none of P9");
  });

  test(`${channel}: after the way back archive.cjs works again, and the report still names what was lost`, t => {
    const h = hub(t, sample()), GONE = "What the hub overruled is gone.";
    h.run("archive"); h.rm("archive.js");
    h.edit("state.js", "HUB_STATE", S => { S.decisions.push(alone("D1", "N1")); for (const i of S.lanes[1].items.slice(0, 3)) Object.assign(i, i.id !== "N3" && { prUrl: merged(i.id).prUrl }, { lost: GONE }); }); // of N3 no record says a thing
    assert.deepStrictEqual([warned(h.run("statecheck")), h.run("archive")], [[], [0, "ok: moved 3 items, 1 decision, and 0 worker rows to archive.js"]]);
    assert.deepStrictEqual([h.run("archive"), warned(h.run("statecheck"))], [[0, "ok: nothing to move"], []]);
    const [status, , lost] = h.report(), md = h.read("report.md");
    assert.ok(status === 0 && String(lost).startsWith("lost: N1, N2, N3: "), lost);
    for (const part of ["its own record of N1, N2, N3", `N1, N2, N3: ${GONE}`, "Split N1? No.", "[#1](https://github.com/o/r/pull/1)"]) assert.ok(md.includes(part), part);
    h.edit("state.js", "HUB_STATE", S => { S.lang = "ko"; }); h.report();
    assert.match(h.read("report.md"), /## 알아 두실 것\n\n- .*N1, N2, N3에 대한 허브의 기록이 사라졌습니다\. .*혼자 정한 것/);
  });

  test(`${channel}: the reference holds the way back that the scripts name`, () => {
    const file = path.join(HUB, "references", "lost-archive.md"), text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    for (const part of ["the trash", "a backup", "`state.good.js`", "`<hub>/log.md`", "`reviews/`", "`walkthroughs/`", "gh pr view", "`lost`", "Tell the developer", "never create `archive.js`"]) assert.ok(text.includes(part), part);
  });
}
