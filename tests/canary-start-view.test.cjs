"use strict";
// start-page: what the start page shows of start-page.json, and that it is to read where no server takes an answer. Each case writes that file into a hub folder that holds nothing else of a hub, has the copy's own `pages.cjs` build the
// page, and draws it with `page.cjs`, without a browser. How it looks and moves is seen in one. How it takes the answers is in canary-start-answer.test.cjs, what its server takes in canary-start-page.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { draw, cssRules } = require("./page.cjs"), { copies } = require("./channel.cjs"), { FACTS, question, level, form, strip, seen } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, "..");
const text = html => html.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(), all = (html, re) => [...html.matchAll(re)].map(m => text(m[1]));
// The page of a folder that holds start-page.json and the named files. live: what start-page.js says. said: what pages.cjs printed; p: none when it built no page.
async function page(t, root, data, { files = {}, live, ...o } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-view-"))), at = name => path.join(dir, name), tabs = strip();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries({ ...(data && { "start-page.json": typeof data === "string" ? data : JSON.stringify(data) }), ...files })) fs.writeFileSync(at(name), value);
  const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/pages.cjs"), dir, "start-page"], { encoding: "utf8", timeout: 20000 }), has = fs.existsSync(at("start-page.html"));
  const built = has ? fs.readFileSync(at("start-page.html"), "utf8") : "", textContent = (built.match(/<script type="application\/json" id="start">([\s\S]*?)<\/script>/) || ["", "null"])[1], { asked } = JSON.parse(textContent) || {};
  const p = has && await draw(path.relative(ROOT, at("start-page.html")), { calm: true, state: null, live: null, parts: { start: { textContent }, tabs }, more: { "start-page.js": ["START_PAGE", typeof live === "function" ? live(asked) : live] }, early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1], ...o });
  return { code: r.status, said: r.stdout + r.stderr, files: fs.readdirSync(dir).sort(), built, asked, p, html: p ? p.html() : "", tabs: tabs.innerHTML };
}
const parts = html => Object.fromEntries(html.split(/(?=<section )/).slice(1).map(s => [s.match(/id="(\w+)"/)[1], s]));
const facts = html => [...(parts(html).env || "").matchAll(/<div class="vf( [^"]*)?">(.*?)<\/div>/g)].map(([, look = "", f]) => ({ look: look.trim(), name: all(f, /<small>(.*?)<\/small>/g)[0], value: all(f, /<b>(.*?)<\/b>/g)[0], notes: all(f, /<span[^>]*>(.*?)<\/span>/g) }));
const tickets = html => html.split(/(?=<li class="tn-ask)/).slice(1).map(li => ({ n: all(li, /class="stub"><b>(.*?)<\/b>/g)[0], look: li.match(/class="tn-ask ([^"]*)"/)[1].split(" "), name: all(li, /class="nm">(.*?)<\/b>/g)[0] || all(li, /class="kd">(.*?)<\/small>/g)[0], ask: all(li, /class="ask-q"[^>]*>(.*?)<\/button>/g)[0], cells: all(li, /<dt>(.*?)<\/dt>/g), why: all(li, /<div class="why">(.*?)<\/div>/g)[0], ways: all(li, /<div class="way" role="listitem">(.*?)<\/div>/g), got: all(li, /<div class="got">(.*?)<\/div>/g)[0], li }));
const rows = html => all(html, /<div class="rw [^"]*">(.*?)<\/div><\/div>/g), having = (fact, more) => ({ ...FACTS, [fact]: { ...FACTS[fact], ...more } }), unread = (fact, more) => ({ ...FACTS, [fact]: { ok: false, why: `reason of ${fact}`, ...more } });
const AT = fact => 1 + Object.keys(FACTS).slice(2).indexOf(fact); // the place of a fact on the page, where the level stands first
const given = (...answers) => asked => ({ asked, answer: { asked, answers } });
const BARE = { bare: true, branch: undefined, tracked: undefined, untracked: undefined, unpushed: undefined }; // as startfacts.cjs says it: with nothing of a folder

const SAID = {
  ko: { names: ["자율 수준", "GitHub 계정", "작업자 에이전트", "시작 브랜치", "HEAD", "내 작업 폴더", "CI", "열려 있는 PR", "Vera"], secs: { env: "출발 정보", set: "허브 설정", made: "만드는 것", dec: "이번 결정", touch: "미리 확인" }, ran: { success: "성공", failure: "실패", cancelled: "취소됨", skipped: "건너뜀", neutral: "통과도 실패도 아님", timed_out: "시간 초과", startup_failure: "시작하지 못함", action_required: "누군가의 확인을 기다림", stale: "끝나지 않아 GitHub가 정리함", constructor: "이 페이지가 모르는 결과", new_one: "이 페이지가 모르는 결과" },
    read: [["정해 주세요", "아래 1번 질문입니다"], ["alex", "쓰기 권한이 있습니다"], ["Claude Code", "Codex: 로그인이 필요합니다"], ["main", "병합도 이 브랜치로 합니다"], ["a1b2c3d", "Send mail later (#38) · 12분 전"], ["커밋하지 않은 파일 3개", "이번 작업에는 들어가지 않습니다 · 푸시하지 않은 커밋 4개 · 브랜치 feat/night"],
      ["PR에서 실행되도록 설정되어 있습니다", "통과해야 병합: test, lint · 마지막 실행: 성공 (ci)"], ["2건", "파일이 겹치는지는 계획을 세울 때 확인합니다"], ["Canary 0.1.22", "최신 버전입니다"]],
    already: "이미 정하셨습니다", rm: "어느 수준에서든 작업자와 검토자는 맡은 일에 필요하면 rm으로 파일을 지웁니다. 그때마다 여쭙지 않고, 작업 폴더 밖의 파일도 지워질 수 있습니다. 직접 정하신 규칙, 보호된 파일, 에이전트의 자체 검사와 먼저 여쭙는 일은 그대로 지킵니다.", unread: "확인하지 못했습니다", none: "이 페이지에 자율 수준을 묻는 질문이 없습니다.", tag: "허브 권장", why: "추천 이유", bands: ["다 만들면 이렇게 됩니다", "이번에는 하지 않는 것", "직접 판단하실 것", "추천대로 해도 되는 것"], left: "정할 것", took: ["추천은", "추천대로", "추천과 같음"], how: ["이 화면은 읽기만 합니다", "정하신 답을 허브가 받았습니다", "질문이 바뀌었습니다"], tabs: ["시작", "개발 시작한 뒤에 열립니다", "마무리 모두 병합한 뒤에 열립니다"], dev: "개발 PR마다 워크스루",
    bad: [["account", { right: "read" }, "읽기 권한만 있습니다"], ["account", { right: "none" }, "이 저장소에 권한이 없습니다"], ["agents", { claude: { installed: false, signedIn: false } }, "쓸 수 있는 에이전트가 없습니다"], ["startBranch", { exists: false }, "GitHub에 없는 브랜치입니다"], ["head", { sha: null, short: null, subject: null, pr: null, at: null }, "커밋이 없습니다"],
      ["ci", { required: [], workflows: [] }, "PR에서 실행되는 CI가 없습니다"], ["ci", { lastRun: { name: "ci", conclusion: "failure", at: "2026-12-31T07:55:00Z" } }, "마지막 실행: 실패 (ci)"], ["vera", { newer: "0.1.23" }, "새 버전이 나와 있습니다: 0.1.23"]],
    good: [["folder", { tracked: 0, untracked: 0, unpushed: 0 }, "모두 커밋했습니다"], ["folder", BARE, "작업 폴더가 없는 저장소입니다"], ["folder", { branch: null, tracked: 0, untracked: 0, unpushed: 0 }, "브랜치 없이 커밋에 있습니다"], ["head", { at: "2026-12-31T05:04:00.000Z" }, "3시간 전"], ["head", { at: "2026-12-29T07:00:00.000Z" }, "2일 전"], ["pullRequests", { count: 0, list: [] }, "없습니다"], ["ci", { lastRun: null }, "끝난 실행이 없습니다"], ["ci", { required: [] }, "꼭 통과해야 하는 검사는 없습니다"], ["account", { right: "admin" }, "관리자 권한이 있습니다"], ["vera", { channel: "stable" }, "Stable 0.1.22"]] },
  en: { names: ["Autonomy level", "GitHub account", "Worker agents", "Start branch", "HEAD", "Your own folder", "CI", "Open pull requests", "Vera"], secs: { env: "Starts from", set: "Settings", made: "What is made", dec: "Decisions", touch: "To know" }, ran: { success: "passed", failure: "failed", cancelled: "cancelled", skipped: "skipped", neutral: "neither passed nor failed", timed_out: "ran out of time", startup_failure: "could not start", action_required: "waits for someone to act", stale: "never finished, and GitHub closed it", constructor: "a result this page does not know", new_one: "a result this page does not know" },
    read: [["To decide", "Question 1 below"], ["alex", "May write to the repo"], ["Claude Code", "Codex: not signed in"], ["main", "Merges go into it too"], ["a1b2c3d", "Send mail later (#38) · 12 min ago"], ["3 files not committed", "They are not part of this work · 4 commits not pushed · on branch feat/night"],
      ["Set up to run on pull requests", "Must pass before a merge: test, lint · Last run: passed (ci)"], ["2", "The plan checks whether they change the same files"], ["Canary 0.1.22", "The newest version"]],
    already: "Settled already", rm: "At every level, workers and reviewers delete files with rm when their work needs it. This can delete files outside the work folder, and nobody asks you first. Your own rules, protected files, the agent's own checks and the steps the hub asks you about first still apply.", unread: "Could not be read", none: "No question on this page asks for the autonomy level.", tag: "Recommended", why: "Why", bands: ["Once it is done", "Not this time", "Yours to judge", "Fine as recommended"], left: "To decide", took: ["recommended:", "as recommended", "same as recommended"], how: ["This page is to read only", "The hub has your answers", "The questions changed"], tabs: ["Start", "Development opens after the start", "Close opens once all is merged"], dev: "Development a walkthrough for each PR",
    bad: [["account", { right: "read" }, "May only read the repo"], ["account", { right: "none" }, "Has no right on this repo"], ["agents", { claude: { installed: false, signedIn: false } }, "No agent can be used"], ["startBranch", { exists: false }, "This branch is not on GitHub"], ["head", { sha: null, short: null, subject: null, pr: null, at: null }, "No commit yet"],
      ["ci", { required: [], workflows: [] }, "No CI runs on a pull request"], ["ci", { lastRun: { name: "ci", conclusion: "failure", at: "2026-12-31T07:55:00Z" } }, "Last run: failed (ci)"], ["vera", { newer: "0.1.23" }, "Version 0.1.23 is out"]],
    good: [["folder", { tracked: 0, untracked: 0, unpushed: 0 }, "All is committed"], ["folder", BARE, "This repo has no working folder"], ["folder", { branch: null, tracked: 0, untracked: 0, unpushed: 0 }, "on a commit without a branch"], ["head", { at: "2026-12-31T05:04:00.000Z" }, "3 h ago"], ["head", { at: "2026-12-29T07:00:00.000Z" }, "2 days ago"], ["pullRequests", { count: 0, list: [] }, "None"], ["ci", { lastRun: null }, "No run has finished yet"], ["ci", { required: [] }, "No check has to pass before a merge"], ["account", { right: "admin" }, "Is an admin of the repo"], ["vera", { channel: "stable" }, "Stable 0.1.22"]] },
};

for (const { name, root } of copies(NAME)) for (const lang of ["ko", "en"]) {
  const S = SAID[lang], it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn), open = (t, more, o) => page(t, root, form({ lang, ...more }), o);

  it("all nine facts stand there as they were read, with the time, and what the developer should know of them stands out", async t => {
    const { code, said, html } = await open(t), all = facts(html);
    assert.deepEqual([code, said], [0, "ok: start-page.html\n"]);
    assert.deepEqual(all.map(f => [f.name, f.value, f.notes.join(" · ")]), S.read.map((r, i) => [S.names[i], ...r]));
    assert.deepEqual(all.map(f => f.look), ["vf-ask", "", "", "vf-m", "vf-m", "vf-w", "", "", ""], "blue waits for the developer, yellow is to be known");
    const at = new Date(FACTS.at), two = n => String(n).padStart(2, "0");
    assert.ok(text(parts(html).env).includes(`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`), "when they were read");
    for (const [list, out] of [[S.bad, true], [S.good, false]]) for (let rest = list; rest.length;) { // a page for the first case of each fact, then one for the second
      const now = rest.filter(([fact], i) => rest.findIndex(c => c[0] === fact) === i), all = facts((await open(t, { facts: now.reduce((f, [fact, more]) => ({ ...f, [fact]: { ...f[fact], ...more } }), FACTS) })).html);
      rest = rest.filter(c => !now.includes(c));
      for (const [fact, , says] of now) {
        const f = all[AT(fact)];
        assert.ok(`${f.value} · ${f.notes.join(" · ")}`.includes(says), `${fact}: ${says} in ${JSON.stringify(f)}`);
        assert.equal(f.look.includes("vf-w"), out, `${fact}: ${says}`);
      }
    }
  });

  it("how the last run of CI ended is said in words, whatever GitHub calls it, and only a run that passed or had nothing to do looks good", async t => {
    for (const [conclusion, says] of Object.entries(S.ran)) {
      const { notes: [note], look } = facts((await open(t, { facts: having("ci", { lastRun: { ...FACTS.ci.lastRun, conclusion } }) })).html)[AT("ci")];
      assert.equal(note, S.read[6][1].replace(`${S.ran.success} (ci)`, `${says} (ci)`), conclusion);
      assert.equal(look, ["success", "skipped", "neutral"].includes(conclusion) ? "" : "vf-w", conclusion);
    }
  });

  it("a fact that was not read says so and why, beside what was read of it, and none is left out or shown as good", async t => {
    const PARTLY = [["account", { login: "alex" }, "alex"], ["agents", { claude: { installed: true, signedIn: true }, codex: { installed: true } }, "Claude Code"], ["startBranch", { name: "main" }, "main"], ["head", { sha: "a1b2c3d4e5", short: "a1b2c3d" }, "a1b2c3d"],
      ["folder", { unpushed: 4 }, S.read[5][1].split(" · ")[1]], ["ci", { required: ["test"] }, "test"], ["pullRequests", { count: 2 }, S.read[7][0]], ["vera", { version: "0.1.22", channel: "canary" }, "Canary 0.1.22"]], says = (f, fact) => assert.deepEqual([f.look, f.value, f.notes.at(-1)], ["vf-w", S.unread, `reason of ${fact}`], fact);
    const half = facts((await open(t, { facts: Object.assign({}, FACTS, ...PARTLY.map(([fact, part]) => ({ [fact]: unread(fact, part)[fact] }))) })).html);
    assert.deepEqual(half.map(x => x.name), S.names, "none is left out");
    for (const [fact, , still] of PARTLY) { const f = half[AT(fact)]; says(f, fact); assert.ok(f.notes.slice(0, -1).some(n => n.includes(still)), `${fact}: what was read of it, in ${JSON.stringify(f)}`); }
    for (const [fact] of PARTLY) {
      const all = facts((await open(t, { facts: unread(fact) })).html), f = all[AT(fact)];
      assert.deepEqual(all.map(x => x.name), S.names, fact);
      says(f, fact); assert.equal(f.notes.length, 1, `${fact}: nothing is said that was not read`);
      assert.deepEqual(all.filter(x => x !== f).map(x => x.value), S.read.map(r => r[0]).filter((_, i) => S.names[i] !== f.name), "the others stand as they were read");
    }
    const [level] = facts((await open(t, { questions: [question("merge", "settings", { bulk: false })] })).html);
    assert.deepEqual([level.look, level.value, level.notes], ["vf-w", S.unread, [S.none]], "and the level, when nothing asks for it");
    const { html } = await open(t, { facts: unread("ci", { required: [] }) });
    assert.ok(!text(html).includes(S.bad[5][2]), "no CI is not said where only half of it was read");
  });

  it("what was settled before the page stands over the settings as settled, without a question, and the facts of the level and the agent say it", async t => {
    const settled = [{ id: "level", name: "name-level", option: lang === "ko" ? "높음" : "High", text: "said-level" }, { id: "worker-agent", name: "name-agent", option: "Codex", text: "said-agent" }], { html } = await open(t, { questions: form({ lang }).questions.slice(1), settled }), { set } = parts(html), all = facts(html);
    assert.deepEqual(rows(set), settled.map((s, i) => `✓ ${s.name}: ${s.option} ${s.text}${i ? "" : ` ${S.rm}`}`), "what may be deleted stands with the level alone");
    assert.ok(text(set).includes(S.already) && text(set).indexOf("said-agent") < text(set).indexOf("ask-merge?"));
    assert.deepEqual([all[0], all[2]].map(f => [f.value, f.notes[0], f.look]), settled.map(s => [s.option, S.already, ""]));
    const again = [level(lang, { id: "level-2" }), question("worker-agent-2", "settings", { options: [{ agent: "claude", state: "ready", name: "Claude Code", text: "x" }, { agent: "codex", state: "ready", name: "Codex", text: "y" }], recommend: "Codex" }), ...form({ lang }).questions.slice(1)], data = { facts: having("agents", { codex: { installed: true, signedIn: true } }), questions: again, settled };
    const low = given({ id: "level-2", option: again[0].options[1].name, by: "self", text: "", level: "low" }, { id: "worker-agent-2", option: "Claude Code", by: "self", text: "", agent: "claude" });
    for (const [o, want] of [[{}, [S.read[0][0], S.read[0][0]]], [{ live: low }, [again[0].options[1].name, "Claude Code"]]]) { const { html } = await open(t, data, o), now = facts(html); assert.deepEqual([[now[0].value, now[2].value], rows(parts(html).set), text(html).includes(S.already)], [want, [], false], "one that is asked once more is no longer settled"); }
    const old = ["merge", "deploy", "built", "merge-x"].map(id => ({ id, name: `name-${id}`, option: "No", text: `said-${id}` })), once = await open(t, { settled: old, questions: [question("merge-2", "settings", { bulk: false }), question("deploy-2", "settings"), question("built-2", "made")] });
    assert.deepEqual(rows(parts(once.html).set), ["✓ name-deploy: No said-deploy", "✓ name-merge-x: No said-merge-x"], "nor is any other, and deploy-2 is another wait and not the first once more");
    const twice = ["merge", "deploy", "level", "merge-2", "deploy-2", "level-2"].map(id => ({ id, name: `name-${id}`, option: "No", text: `said-${id}` })), last = await open(t, { settled: twice, questions: [question("built-2", "made")] });
    assert.deepEqual(rows(last.html).filter(r => r.startsWith("✓")).map(r => r.split(" ")[1]), ["name-deploy:", "name-merge-2:", "name-deploy-2:", "name-level-2:"], "of two answers to one question only the last is shown");
    assert.ok(!text((await open(t)).html).includes(S.already), "nothing of it stands there where nothing was settled");
  });

  it("what is made and what is not, the two groups of decisions and the facts of the development stand in their order, and an empty section is not drawn", async t => {
    const { html } = await open(t), all = parts(html), { made, dec, touch } = all;
    assert.deepEqual(Object.keys(all).map(k => [k, all[k].match(/aria-label="(.*?)"/)[1]]), Object.entries(S.secs));
    assert.deepEqual([rows(made), rows(touch)], [["1 made1 made2", "1 not1 not2"], ["1 touch1 touch2"]]);
    assert.ok(text(made).indexOf(S.bands[0]) < text(made).indexOf("made1") && text(made).indexOf("made2") < text(made).indexOf(S.bands[1]) && text(made).indexOf(S.bands[1]) < text(made).indexOf("not1") && text(made).indexOf("not2") < text(made).indexOf("ask-built?"));
    assert.ok(text(dec).indexOf(S.bands[2]) < text(dec).indexOf("ask-default?") && text(dec).indexOf("ask-default?") < text(dec).indexOf(S.bands[3]) && text(dec).indexOf(S.bands[3]) < text(dec).indexOf("ask-days?"));
    assert.deepEqual(tickets(html).map(d => [d.n, d.name, d.look.includes("t2")]), [["1", "name-level", false], ["2", "name-merge", false], ["3", "name-built", false], ["4", "name-default", false], ["5", "name-days", true]], "grey is only what the recommendation would settle");
    const bare = await open(t, { made: [], notMade: [], touches: [], questions: form({ lang }).questions.slice(0, 2) }), half = await open(t, { notMade: [], questions: form({ lang }).questions.filter(q => q.group !== "yours") });
    assert.deepEqual(Object.keys(parts(bare.html)), ["env", "set"]);
    assert.deepEqual(S.bands.map(b => text(half.html).includes(b)), [true, false, false, true], "nor is the band of an empty group");
  });

  it("each question stands with its options, the mark right after the recommended one, its reason and its small texts, and where no server runs nothing on the page answers or sends", async t => {
    const { html, p, files } = await open(t), all = tickets(html), { questions } = form();
    assert.deepEqual(all.map(d => [d.ask.replace(`${d.name} `, ""), d.why, d.ways]), questions.map(q => [q.ask, `${S.why} ${q.why}`, q.id === "level" ? [] : [`This ${q.id} this-${q.id}`, `That ${q.id} ${S.tag} that-${q.id}`]]));
    assert.deepEqual(all.map(d => d.cells.length), [2, 2, 2, 2, 0]);
    for (const q of questions) assert.ok(text(html).includes(q.text) && q.cells.every(c => text(html).includes(c.text)), q.id);
    assert.deepEqual(all.map(d => d.look.includes("open")), [true, false, false, false, false], "one is open");
    assert.deepEqual([...html.matchAll(/<(button|form|textarea|input|select)\b([^>]*)>/g)].filter(m => !/class="ask-q"/.test(m[2])).map(m => m[0]), [], "a question that opens is the only control");
    assert.doesNotMatch(html, /data-do|class="dock"|data-own/);
    Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
    p.press({ ".dz": { dataset: { n: "4" } }, ".ask-q": {} }); p.press({ "[data-do]": { dataset: { do: "rec" }, classList: { add() {} } }, ".dz": { dataset: { n: "4" } } }); await p.tick();
    assert.deepEqual([tickets(p.html()).map(d => d.look.includes("open")), p.posts, tickets(p.html()).some(d => d.got), p.stored], [[false, false, false, true, false], [], false, {}], "a press opens another one, and nothing is sent or kept");
    assert.deepEqual(files, ["start-page.html", "start-page.json"]);
  });

  it("it says how many decisions wait, and shows what was answered once an answer is saved", async t => {
    const counts = html => [Number(html.match(/<b data-c="left">(\d+)<\/b>/)?.[1]), text(html.split("<section")[0]).includes(`${S.left} ${html.match(/<b data-c="left">(\d+)</)?.[1]}`), ["set", "made", "dec"].map(k => parts(html)[k]?.match(/<h2>.*?<b[^>]*>(\d*)<\/b>/)[1])];
    const live = given({ id: "level", option: level(lang).options[0].name, by: "self", text: "" }, { id: "merge", option: "That merge", by: "recommended", text: "My <b>words</b>" }, { id: "built", open: true, text: "" }, { id: "default", option: "That default", by: "self", text: "" }, { id: "days", option: "That days", by: "bulk", text: "" });
    assert.deepEqual(counts((await open(t)).html), [5, true, ["2", "1", "2"]]);
    const { html, p } = await open(t, {}, { live }), got = tickets(html).map(d => d.got);
    assert.deepEqual([counts(html), tickets(html)[2].look.includes("ans")], [[1, true, ["0", "1", "0"]], false], "one that was left open still waits");
    assert.deepEqual(got, [`${level(lang).options[0].name} ${S.took[0]} ${level(lang).recommend}`, `That merge ${S.took[1]} My <b>words</b>`, undefined, `That default ${S.took[2]}`, `That days ${S.took[1]}`], "and how each answer came");
    assert.deepEqual([facts(html)[0].value, facts(html)[0].look], [level(lang).options[0].name, ""]);
    assert.ok(!html.includes("data-do"), "and it cannot be changed here");
    assert.deepEqual(counts((await open(t, {}, { live: () => ({ asked: "other", answer: { asked: "other", answers: live().answer.answers } }) })).html)[0], 5, "an answer to other questions is none to these");
    assert.deepEqual([...new Set(p.loads)], ["start-page.js", "state.js"], "and beside it only whether the hub runs");
  });

  it("nothing is drawn before the page has read whether it was answered, also when the window comes to the front meanwhile", async t => {
    const early = html => `${html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1]}
      globalThis.scrollY = 0; globalThis.scrollTo = () => {};
      { const on = [], listen = addEventListener, load = document.head.appendChild; globalThis.addEventListener = (type, fn) => { on.push([type, fn]); listen(type, fn); };
        document.head.appendChild = e => { if (!globalThis.before) { for (const [type, fn] of on) if (type === "focus") fn({ type }); globalThis.before = [on.filter(([type]) => type === "focus").length, String(document.getElementById("app").innerHTML)]; } load(e); }; }`;
    const { p, html } = await open(t, {}, { live: given({ id: "level", option: level(lang).recommend, by: "self", text: "" }), early });
    assert.ok(p.ctx.before[0] > 0 && tickets(html)[0].got, "the event came, and the answer stands there afterwards");
    assert.equal(tickets(p.ctx.before[1]).length, 0, "no question was drawn as open first");
  });

  it("one line over the first question says that the page is to read, that the hub has the answers, or that the questions changed since", async t => {
    const how = html => all(html, /<p class="none how"[^>]*>(.*?)<\/p>/g), says = async (live, more) => { const { html } = await open(t, more, { live }), lines = how(html); return [lines.length, S.how.findIndex(x => lines[0]?.includes(x)), Object.entries(parts(html)).filter(([, s]) => how(s).length).map(([k]) => k).join()]; };
    assert.deepEqual([await says(), await says(given()), await says(() => ({ asked: "other" })), await says(undefined, { questions: [form().questions[3]] })], [[1, 0, "set"], [1, 1, "set"], [1, 2, "set"], [1, 0, "dec"]]);
  });

  it("the tab of the development leads to the dashboard only where the folder holds one, and a stage that is not there says when it opens", async t => {
    const tabs = async files => { const { tabs } = await open(t, {}, { files }); return tabs.split("</li>").slice(0, -1).map(seen).map(x => [text(x), (x.match(/href="(.*?)"/) || ["", ""])[1]]); };
    assert.deepEqual(await tabs({}), S.tabs.map(x => [x, ""]));
    assert.deepEqual(await tabs({ "dashboard.html": "" }), [[S.tabs[0], ""], [S.dev, "dashboard.html"], [S.tabs[2], ""]]);
  });
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: what start-page.json lacks for the page is named, each thing, and no page is built`, async t => {
    const q = form().questions[3], fact = (k, more) => ({ facts: having(k, more) }), asks = more => ({ questions: [{ ...q, ...more }] });
    for (const [more, says] of [[{ repo: "" }, "repo says nothing"], [{ title: undefined }, "title says nothing"], [{ lead: 3 }, "lead says nothing"], [{ made: undefined }, "made is no list"], [{ notMade: [{ title: "x" }] }, "notMade 1 lacks its title or its text"], [{ touches: ["x"] }, "touches 1 lacks its title or its text"],
      [{ facts: undefined }, "facts is not what startfacts.cjs prints"], [{ facts: { ...FACTS, at: "today" } }, "facts is not what startfacts.cjs prints"], [{ facts: { ...FACTS, form: 2 } }, "facts is not what startfacts.cjs prints"], [{ facts: { ...FACTS, ci: undefined } }, "facts.ci is no fact"], [{ facts: { ...FACTS, ci: { ok: false } } }, "facts.ci does not say why it was not read"], [fact("ci", { required: undefined }), "facts.ci.required is missing or of another kind"],
      [fact("ci", { ok: false, why: "x", required: "test" }), "facts.ci.required is missing or of another kind"], [fact("head", { at: 5 }), "facts.head.at is missing or of another kind"], [fact("account", { right: "owner" }), "facts.account.right is missing or of another kind"], [fact("agents", { codex: {} }), "facts.agents.codex is missing or of another kind"],
      [asks({ group: "mine" }), "question 1 (default): group is none of settings, made, left, yours, rest"], [asks({ name: "" }), "question 1 (default): name says nothing"], [asks({ text: null }), "question 1 (default): text says nothing"], [asks({ options: [{ name: "That default" }] }), "question 1 (default): an option says nothing of what it leads to"],
      [asks({ cells: undefined }), "question 1 (default): cells is no list of names with a text"], [asks({ cells: [{ name: "x", text: "y", mark: "sure" }] }), "question 1 (default): cells is no list of names with a text"], [{ questions: [form().questions[4], q] }, "question 2 (default): its group stands over the one before it on the page"]]) {
      const { code, said, files } = await page(t, root, form(more));
      assert.deepEqual([code, said, files], [2, `cannot build: start-page.json does not fit: ${says}\n`, ["start-page.json"]], says);
    }
    const two = await page(t, root, form({ title: "", lead: "" })), none = await page(t, root), broken = await page(t, root, "{");
    assert.deepEqual([two.said, none.said, none.files], ["cannot build: start-page.json does not fit: title says nothing; lead says nothing\n", "cannot build: start-page.json is not there: write what is asked into it first\n", []]);
    assert.match(broken.said, /^cannot build: start-page\.json does not fit: start-page\.json cannot be read: .+\n$/);
  });

  test(`${name}: text that holds HTML is text on the page and runs nothing`, async t => {
    const bad = '</script><img src=x onerror=alert(1)><!--SHEETS--> "&amp;\u2028\' $& `<b>`', own = { title: bad, text: bad }, plain = await page(t, root, form());
    const facts = { ...FACTS, account: { ok: true, login: bad, right: "write" }, startBranch: { ok: true, name: bad, exists: true }, head: { ...FACTS.head, subject: bad }, folder: { ...FACTS.folder, branch: bad }, ci: { ok: false, why: bad, required: [bad], lastRun: { ...FACTS.ci.lastRun, name: bad } }, vera: { ...FACTS.vera, channel: bad } };
    const data = form({ repo: bad, title: bad, lead: bad, made: [own], notMade: [own], touches: [own], facts, questions: ["settings", "made", "yours", "rest"].map((g, i) => question(["a", "b", "c", "d"][i], g, { bulk: false, name: bad, ask: bad, text: bad, why: bad, cells: [{ name: bad, text: bad }], options: [{ name: bad, text: bad }], recommend: bad })) });
    const { built, html, tabs } = await page(t, root, data);
    assert.equal(built.split("</script").length, plain.built.split("</script").length, "it ends no script");
    assert.doesNotMatch(html + tabs, /<img|<\/script|<b>`|<!--/);
    assert.ok(text(html).split("</script><img src=x onerror=alert(1)><!--SHEETS-->").length > 30, "it is read as it was written");
  });

  test(`${name}: coral is the start, its rail is the paper of it, blue waits, and the page's own sheet has no yellow of its own`, async t => {
    const { built } = await page(t, root, form()), rules = cssRules((built.match(/<style id="start-page">([\s\S]*?)<\/style>/) || ["", ""])[1]), of = s => rules.filter(r => r.selector.includes(s)).map(r => r.body).join(" ");
    assert.match(of(":root"), /--ph: #ff8674; --ph-rail: #f2ddd1/);
    assert.match(of(".vf-ask"), /var\(--check\)/);
    assert.match(of(".cn-b.far > span"), /dashed/, "a number above what the computer carries");
    assert.deepEqual([...new Set(rules.filter(r => /--clay|#ffdc00/.test(r.body)).map(r => r.selector.split(" ").at(-1)))].sort(), [".way-r", "b", "i"], "only what the hub recommends");
    assert.match(built, /<html lang="en" data-phase="start">/);
  });
}
