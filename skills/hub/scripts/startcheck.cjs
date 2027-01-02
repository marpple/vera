#!/usr/bin/env node
"use strict";
// The check right before a worker starts, as one command: may this item start, and when it stacks on an open pull request,
// does that PR's head hold the lines a review passed?
//   node <this skill's folder>/scripts/startcheck.cjs <hub folder> <item-id> <repo path>
// With the hub folder alone it counts the places, for the look after every event:
//   node <this skill's folder>/scripts/startcheck.cjs <hub folder>
//   Exit 0: "places: <free> of <workerCap> free; taken by <ids or nobody>; next: <ids or none>". The count and the items that
//   come next are `capacity` of this skill's templates/sync.cjs, the one the sync wakes the hub by; a closed hub has none free.
//   After the items that come next it says "; machine: ..." when the machine leaves fewer places free than workerCap does (below).
//   It says "; ceiling: <n>, above the workerCap of <m>: ..." when no place is left, an item comes next, and the machine, which set
//   workerCap, has room for more now. The hub writes that number; a number the developer named never gets this.
//   Then it says "; plan: ..." when the plan needs a look (references/staging.md, "Stage review"): more
//   PR items are planned through this hub than its planLimit, a move to another stage is half done, a STAGE-REVIEW decision
//   marks a review (it then says whether the record that mark names is not written yet, waits for the developer, or is
//   answered and not finished), or a hub from an older version has more than 15 planned and no planLimit. It counts as
//   scripts/stageplan.cjs does, from state.js and archive.js.
//   It ends with "; <id> sent worker_done and state.js still counts its worker: ..." when the count is one to take again.
// Both count what state.js does not hold yet, so that the place of a start under way is taken:
//   - the `ok:` this gave another item in the last STARTCHECK_HOLD_MS (60000 by default), while state.js still says `todo`
//     for it. Each `ok:` is written into <hub folder>/starts.json, under starts.lock, so two checks at one moment give one `ok:`
//     for the last place. An `ok:` says how long it holds; the item's own `ok:` never holds it, and a second run renews it.
//   - a worker the sync found in the Run that state.js does not name (`discovered` in live.js, when the sync wrote that file in
//     the last 5 minutes): it takes a place, and its item is `held:`, since the item has started.
// Both hold to what the machine carries at that moment (ceiling.cjs), since workerCap never goes down by itself: the free
// places are the fewer of the two, and never none while no worker of the hub is at work or about to start. Every place taken
// counts, so a start under way, whose memory no reading shows yet, takes its share. The machine decides nothing when:
//   - state.js does not say `workerCapBy: "machine"`: the developer named the number, or the hub is from before that field.
//   - live.js is older than LIVE_MS or not there, or its sync could not read the workers (`workersStale`): which of them have their
//     memory already is then unknown. One the sync lists with a sign of life has it, however long ago that was.
//   - the memory cannot be read: the other hubs and the cores still decide.
// Exit 0: one "ok:" line. "<id> waits for no unmerged item: it starts from <baseBranch>", or "<id> can stack on <dep> (#<n>)
//   at <S>: ...", S being the head GitHub shows for the PR of its one unmerged dependency. The changed lines at S hash to the
//   dependency's `reviewedDiff`: at its `reviewHead`, or at a head that moved (a rebase, a base update). `reviewHead` alone says
//   nothing: it is the head that went to the last review round, whether that round passed it or not.
// Exit 1: one "held: <reason>" per reason. The item stays in todo: it has started before, the Run holds a worker for it, it is on
//   hold, no place under the ceiling is free, the machine has no room for one more worker, it has two or more unmerged
//   dependencies, its dependency has no PR, no passed review or a review or walkthrough to come, the PR is not open,
//   or its head holds lines no review passed.
//   Two reasons are the plan's (references/staging.md, "Stage review"): "<id> is leaving for stage <to> (CUT-<k>)", for an item
//   that a CUT-<k> decision names in `moved` while it is open or once it is answered as a move or a new stage, and "<id> would be PR <n> through this hub, over its limit of <m>", for the start
//   that would take one PR more through the hub than its planLimit. An item with a worker row is counted already and passes,
//   and a state.js with no planLimit and no CUT-<k>, from an older version, is never held.
// Exit 2: "cannot check: <reason>": the command, state.js, git, or gh did not answer, or did not within STARTCHECK_TIMEOUT_MS
//   (120000 by default). It says nothing about the item, so the item stays in todo as well.
// It takes no flag: nothing passes over a `held:`, in a repo with CI or without, in a new session or a resumed one.
// The dependencies of an item are the ids in its `after` and the item before it in its lane, as templates/sync.cjs counts them
// for a free place; the ones whose status is not `merged` are unmerged.
// What it does not decide stays the hub's: the PR's CI (green, or references/no-ci.md), the stack depth, a shared file, the
// ceiling, backpressure, and an open decision (references/splitting.md).
// Its gh calls ask as the account state.js names in `ghUser`, as mergecheck.cjs does. It starts nothing, and writes no file but
// starts.json. For an item that would stack it runs `git fetch origin` in the repo path, as mergecheck.cjs does, and this skill's
// own templates/diffhash.cjs.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run } = require("./statefile.cjs");
const { capacity } = require("../templates/sync.cjs");
const plan = require("./stageplan.cjs");
const { ceiling } = require("./ceiling.cjs");

const DIFFHASH = path.join(__dirname, "..", "templates", "diffhash.cjs");
const TIMEOUT_MS = Number(process.env.STARTCHECK_TIMEOUT_MS) || 120000;
const HOLD_MS = Number(process.env.STARTCHECK_HOLD_MS) || 60000, LIVE_MS = 300000;
// One line per reason: a line break or another control character in a value from state.js, git, or gh becomes a space, so no
// value can start a line of its own with a first word.
const say = (code, word, lines) => { console.log(lines.map(l => `${word}: ${String(l).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`).join("\n")); process.exit(code); };
const cannot = why => say(2, "cannot check", [why]);

const pos = process.argv.slice(2);
if (![1, 3].includes(pos.length) || pos.some(a => !a || a.startsWith("--"))) cannot("usage: node startcheck.cjs <hub folder> [<item-id> <repo path>]");
const [hub, id, repoPath] = pos;

// 1. state.js, and what it does not hold yet. Read again right before an `ok:`, so the count is the one of that moment.
const STARTS = path.join(hub, "starts.json"), LOCK = path.join(hub, "starts.lock"), secs = ms => Math.max(Math.round(ms / 1000), 0);
function read() {
  let state;
  try { state = run(fs.readFileSync(path.join(hub, "state.js"), "utf8"), { exact: true }).HUB_STATE; }
  catch (e) { cannot(e.step === "run" ? `state.js does not run (${e.message})` : e.step ? `state.js holds ${e.message}` : `state.js cannot be read (${e.code || e.message})`); }
  state = state && typeof state === "object" ? state : {};
  const lanes = (Array.isArray(state.lanes) ? state.lanes : []).map(l => ((l && Array.isArray(l.items) && l.items) || []).filter(i => i && typeof i === "object"));
  const items = lanes.flat(), status = new Map(items.map(i => [String(i.id), i.status])), now = Date.now();
  const rows = (Array.isArray(state.workers) ? state.workers : []).filter(w => w && typeof w === "object"), live = rows.filter(w => w.tone !== "done");
  // What the sync last saw. A file that is not there, does not run, or is old says nothing: state.js alone decides then.
  let seen = {};
  try { seen = run(fs.readFileSync(path.join(hub, "live.js"), "utf8")).HUB_LIVE || {}; } catch {}
  if (!(now - Date.parse(seen.at) < LIVE_MS)) seen = {};
  const found = {};
  for (const [k, d] of Object.entries(seen.discovered && typeof seen.discovered === "object" ? seen.discovered : {})) {
    if (!d || typeof d !== "object" || !status.has(k) || rows.some(w => d.dispatch && w.dispatch === d.dispatch) || live.some(w => String(w.item) === k)) continue;
    found[k] = d;
  }
  // The `ok:` lines that still hold: given less than HOLD_MS ago, for an item state.js still has in todo and the Run has no worker for.
  let given = {};
  try { given = JSON.parse(fs.readFileSync(STARTS, "utf8")).ok; } catch {}
  const oks = Object.entries(given && typeof given === "object" ? given : {}).filter(([k, at]) => status.get(k) === "todo" && !found[k] && Number.isFinite(at) && at <= now && now - at < HOLD_MS);
  const { free, next } = capacity(state, found);
  // The hub's own workers at work whose memory a reading of the machine holds, or null when the sync could not tell.
  const listed = seen.workers && typeof seen.workers === "object" ? seen.workers : {}, atWork = [...live.filter(w => w.tone === "active").map(w => String(w.item)), ...Object.keys(found).filter(k => status.get(k) !== "merged")];
  const own = seen.at && !seen.workersStale ? [...new Set(atWork)].filter(k => listed[k] && listed[k].at).length : null;
  return { state, lanes, items, rows, live, seen, own, found, oks, now, free, next, cap: Number(state.workerCap) || 0, archive: plan.archive(hub) };
}
// What the machine carries now, read once for each reading of state.js.
const carried = r => r.carried = r.carried || ceiling(hub, 0, r.own);
// The places left for `id`, or for any item: the free ones, less the `ok:` lines of other items, and no more than the machine
// carries beside the workers at work or about to start (`machine` says so when that is fewer). It is read only where that can matter.
const room = (r, id) => {
  const others = r.oks.filter(([k]) => k !== id), left = r.free - others.length, busy = r.cap - left;
  if (left <= 0 || r.state.workerCapBy !== "machine" || r.own === null) return { others, left, machine: "" };
  const { carries, why } = carried(r);
  if (carries - busy >= left) return { others, left, machine: "" };
  return { others, left: carries - busy, machine: `it carries ${carries} worker${carries === 1 ? "" : "s"} for this hub now, and ${busy || "none"} ${busy > 1 ? "are" : "is"} at work or about to start: ${why}` };
};
// The ceiling the machine set rises when no place is left and the machine carries one more than is at work or about to start. It
// never goes down: what the machine does not carry is held above. A memory that could not be read is no room.
const higher = r => {
  const { others, left } = room(r), given = r.oks.map(([k]) => k);
  if (left > 0 || r.state.closed === true || r.state.workerCapBy !== "machine" || r.own === null || r.next.every(i => given.includes(i.id))) return "";
  const { ceiling: n, line } = carried(r);
  return !/memory could not be read/.test(line) && n > r.cap - r.free + others.length ? `; ceiling: ${n}, above the workerCap of ${r.cap}: the machine has room for more (references/splitting.md, "What the machine carries now")` : "";
};
const full = (r, id) => {
  const { others, left, machine } = room(r, id);
  if (left > 0) return "";
  if (machine) return `the machine has no room for one more worker: ${machine}. ${id} starts when a worker ends or the machine has room again (references/splitting.md, "What the machine carries now")`;
  if (!r.free) return `no place under the ceiling is free (workerCap ${r.cap}): ${id} starts when a worker ends`;
  const [k, at] = others[others.length - 1];
  return `no place under the ceiling is free (workerCap ${r.cap}): ${k} holds the last one by its ok of ${secs(r.now - at)} s ago, which stands for ${secs(at + HOLD_MS - r.now)} s more. ${id} starts when a worker ends or that ok runs out`;
};
// The plan's limit (references/staging.md, "Stage review"). An item a record moves to another stage never starts here. Any other
// start takes one PR more through the hub, unless the item is counted already or is a job without one: the starts under way count as well.
const READ = 'references/staging.md, "Stage review"';
const leaves = (r, id) => { const c = plan.leaving(r.state, r.archive).get(id); return c ? `${id} is leaving for ${plan.whole(c.to) ? `stage ${c.to}` : "another stage"} (${c.id}): ${READ}` : ""; };
const over = (r, id) => {
  const { limit } = plan.limit(r.state, r.archive, hub);
  if (limit === null || r.items.some(i => String(i.id) === id && plan.job(i))) return "";
  const { passed } = plan.counts(r.state, r.archive, [...Object.keys(r.found), ...r.oks.map(([k]) => k).filter(k => k !== id)]);
  return passed.has(id) || passed.size < limit ? "" : `${id} would be PR ${passed.size + 1} through this hub, over its limit of ${limit}: ${READ}`;
};
// What the count of the places says of the plan, by state.js and archive.js alone: "" when it needs no look.
function owed(r) {
  if (r.state.closed === true) return "";
  const v = plan.review(r.state, r.archive, hub), said = n => `${n} PR items are planned through this hub`;
  if (v.half.length) { const [c, ids] = v.half[0]; return `; plan: ${ids.join(", ")} ${ids.length > 1 ? "are" : "is"} leaving for ${plan.whole(c.to) ? `stage ${c.to}` : "another stage"} by ${c.id} and still in state.js: go on from step 2 of the move (${READ})`; }
  if (v.limit === null && v.planned > plan.LIMIT) return `; plan: ${said(v.planned)}, and state.js has no planLimit: write ${v.fresh ? `planLimit: ${plan.LIMIT}` : `planLimit: ${v.planned} and a CUT-${v.next} decision with verdict "base"`} (${READ})`;
  const over = v.limit !== null && v.staying > v.limit ? `${said(v.staying)}, over its limit of ${v.limit}: ` : "", waits = c => `${c} waits for the developer's answer, and starts go on up to the limit`;
  // A review that is marked is named whatever the count, so that one cut off after its record is finished and not begun again.
  if (v.mark) return `; plan: ${over}${v.mark.state === "answered" ? `${v.mark.cut} is answered and STAGE-REVIEW still marks its review, so finish it and decide nothing again (${READ})`
    : v.mark.state === "open" ? waits(v.mark.cut) : `go on with the stage review that STAGE-REVIEW marks${v.mark.cut ? `, which has no ${v.mark.cut} yet` : ""} (${READ})`}`;
  return over ? `; plan: ${over}${v.open ? waits(v.open.id) : `a stage review is owed (${READ})`}` : "";
}
const started = (r, id) => r.found[id] ? `${id} is todo in state.js, and the Run holds a worker for it (dispatch ${r.found[id].dispatch}, in live.js): record that worker, and never start a second one` : "";

let R = read();
const { state, lanes, items } = R;
if (pos.length === 1) {
  const active = R.live.filter(w => w.tone === "active").map(w => String(w.item));
  const taken = [...new Set([...active, ...items.filter(i => i.status === "active" && !R.live.some(w => String(w.item) === String(i.id))).map(i => String(i.id)),
    ...Object.keys(R.found).filter(k => !active.includes(k)).map(k => `${k} (a worker state.js does not name)`), ...R.oks.map(([k]) => `${k} (ok given, not started yet)`)])];
  // A worker_done the hub has not handled, read by the sync from the state.js that is still there: its worker's place is counted, and is free.
  const sent = R.seen.hub && R.seen.hub.items && typeof R.seen.hub.items === "object" ? R.seen.hub.items : {};
  let same = false;
  try { same = new Date(fs.statSync(path.join(hub, "state.js")).mtimeMs).toISOString() === R.seen.stateAt; } catch {}
  const ended = same ? [...new Set(active)].filter(k => sent[k] && sent[k].last && sent[k].last.type === "worker_done") : [];
  const { left, machine } = room(R);
  say(0, "places", [`${Math.max(left, 0)} of ${R.cap} free; taken by ${taken.join(", ") || "nobody"}; next: ${R.next.map(i => i.id).join(", ") || "none"}` + (machine && `; machine: ${machine}`) + higher(R) + owed(R) +
    ended.map(k => `; ${k} sent worker_done and state.js still counts its worker: write its end into state.js, then count again`).join("")]);
}
const one = r => { const found = r.items.filter(i => String(i.id) === id); if (found.length !== 1) cannot(`state.js holds ${found.length} items with the id ${id}, not one`); return found[0]; };
const once = i => `${id} is ${i.status}, not todo: it started before, and an item starts once`;
const it = one(R), main = typeof state.baseBranch === "string" && state.baseBranch || "main", no = [];
if (it.status !== "todo") say(1, "held", [once(it)]);
if (started(R, id)) say(1, "held", [started(R, id)]);
if (it.hold) no.push(`${id} is on hold: ${typeof it.hold === "string" ? it.hold : "the developer asked to wait"}`);
if (leaves(R, id) || over(R, id)) no.push(leaves(R, id) || over(R, id));
if (full(R, id)) no.push(full(R, id));
// The `ok:`. Under the lock it reads state.js again, counts once more, and writes itself down before it is printed.
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function ok(line) {
  let fd = null;
  for (let tries = 0; fd === null; tries++) {
    try { fd = fs.openSync(LOCK, "wx"); }
    catch (e) {
      if (e.code !== "EEXIST") cannot(`starts.lock cannot be written (${e.code || e.message})`);
      let age = 0;
      try { age = Date.now() - fs.statSync(LOCK).mtimeMs; } catch {}
      if (age > 10000) try { fs.unlinkSync(LOCK); } catch {} // left by a check that was ended: no check holds it this long
      else if (tries > 200) cannot("another startcheck.cjs holds starts.lock: run this again");
      else sleep(25);
    }
  }
  const tmp = `${STARTS}.${process.pid}.tmp`, free = () => { try { fs.closeSync(fd); } catch {} for (const f of [tmp, LOCK]) try { fs.unlinkSync(f); } catch {} };
  process.on("exit", free);
  R = read();
  const now = one(R), why = now.status !== "todo" ? once(now) : started(R, id) || leaves(R, id) || over(R, id) || full(R, id);
  if (why) say(1, "held", [why]);
  try { fs.writeFileSync(tmp, JSON.stringify({ v: 1, ok: { ...Object.fromEntries(R.oks), [id]: R.now } })); fs.renameSync(tmp, STARTS); }
  catch (e) { cannot(`starts.json cannot be written (${e.code || e.message})`); }
  say(0, "ok", [`${line}. This ok holds the place for ${secs(HOLD_MS)} s: start the item within them, or run this again`]);
}
const lane = lanes.find(l => l.includes(it)), before = lane[lane.indexOf(it) - 1];
const behind = [...new Set([].concat(it.after || [], before ? [before.id] : []).map(String))], deps = [];
for (const d of behind) {
  const same = items.filter(i => String(i.id) === d);
  if (same.length !== 1) cannot(`${id} comes after ${d}, which state.js ${same.length ? "holds more than once" : "does not hold"}`);
  if (same[0].status !== "merged") deps.push(same[0]);
}
if (deps.length > 1) no.push(`${id} has two or more unmerged dependencies (${deps.map(d => d.id).join(", ")}): it waits until all but one are merged`);
if (no.length) say(1, "held", no);
if (!deps.length) ok(`${id} waits for no unmerged item: it starts from ${main}`);

const dep = deps[0], hex = /^[0-9a-f]{40}$/;
if (!Number.isInteger(dep.pr) || dep.pr < 1 || typeof dep.branch !== "string" || !dep.branch) say(1, "held", [`${dep.id} is ${dep.status} and has no pull request yet: ${id} stacks only on an open PR`]);
if (dep.status === "review") no.push(`${dep.id} is in review round ${dep.reviewRound}: no review has passed the head an item would stack on`);
for (const k of ["reviewPending", "walkPending"]) if (dep[k]) no.push(`${dep.id} has ${k}: that checkpoint comes before an item stacks on it`);
if (!hex.test(dep.reviewedDiff)) no.push(`${dep.id} has no reviewedDiff of 40 hex characters: no review passed its lines`);
if (no.length) say(1, "held", no);

// 2. GitHub: the PR's head now. The hub's gh account first, as in mergecheck.cjs: `ghUser` in state.js names a login other than
// gh's active one. Its token goes into the environment of this script's gh and `git fetch` calls and nowhere else, and no line
// this prints holds it. The environment has neither variable that makes gh colour its JSON.
const repo = dep.repo || state.repo, on = repo ? ["--repo", String(repo)] : [];
const { CLICOLOR_FORCE, GH_FORCE_TTY, ...plain } = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
const account = { env: null, token: "" }, HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
if (state.ghUser !== undefined && state.ghUser !== null && state.ghUser !== "") {
  const user = state.ghUser;
  if (typeof user !== "string" || !/^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(user)) cannot("ghUser in state.js is not a GitHub login: name an account that gh auth status lists");
  const p = String(repo || "").split("/"), host = p.length === 3 && HOST.test(p[0]) ? p[0].toLowerCase() : HOST.test(process.env.GH_HOST || "") ? process.env.GH_HOST.toLowerCase() : "github.com";
  const bare = { ...plain };
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) delete bare[k]; // with one set, gh answers with it for every account
  const r = spawnSync("gh", ["auth", "token", "--hostname", host, "--user", user], { encoding: "utf8", timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: bare });
  account.token = !r.error && r.status === 0 ? r.stdout.trim() : "";
  if (!account.token) cannot(r.error && r.error.code === "ENOENT" ? "gh is not installed" : `the gh account ${user} (ghUser in state.js) gave no token on ${host}: gh auth login, or name one that gh auth status lists`);
  account.env = { ...bare, [host === "github.com" || host.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"]: account.token };
}
// Runs a command and gives what it printed. Any exit code but 0 is `cannot check:`, except the one the caller names: null then.
function ask(what, cmd, a, cwd, other) {
  const r = spawnSync(cmd, a, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: (account.env && (cmd === "gh" || a.includes("fetch"))) ? account.env : plain });
  if (!r.error && other && r.status === other) return null;
  if (r.error || r.status !== 0) {
    let said = r.error ? (r.error.code === "ETIMEDOUT" ? `no answer within ${TIMEOUT_MS} ms` : r.error.message) : (r.stderr || r.stdout).trim().split(/\n(?! )/)[0] || `exit ${r.status}`; // a line that starts with a space goes on with the one before
    if (account.token) said = said.split(account.token).join("***");
    cannot(`${what} failed: ${said}`);
  }
  return r.stdout.trim();
}
const view = ask(`gh pr view ${dep.pr}`, "gh", ["pr", "view", String(dep.pr), ...on, "--json", "state,headRefName,headRefOid"], fs.existsSync(repoPath) ? repoPath : undefined);
let pr = null;
try { pr = JSON.parse(view); } catch {}
if (!pr || typeof pr.state !== "string" || typeof pr.headRefName !== "string" || !hex.test(pr.headRefOid)) cannot(`gh pr view ${dep.pr} did not answer with state, headRefName, and a headRefOid of 40 hex characters`);
if (pr.state !== "OPEN") no.push(`#${dep.pr} of ${dep.id} is ${pr.state} on GitHub, not open: handle that first, and ${id} then starts from what state.js says`);
else if (pr.headRefName !== dep.branch) no.push(`the branch of #${dep.pr} on GitHub is ${pr.headRefName}, and state.js says ${dep.branch} for ${dep.id}`);
if (no.length) say(1, "held", no);

// 3. The head against the review: only the hash of its changed lines, the one a merge compares, tells the lines that passed from
// lines a round refused, and a rebase from new lines.
const S = pr.headRefOid, reviewed = typeof dep.reviewHead === "string" && /^[0-9a-f]{7,40}$/.test(dep.reviewHead) ? dep.reviewHead : "";
const stack = how => ok(`${id} can stack on ${dep.id} (#${dep.pr}) at ${S}: ${how}. Its CI is yours to read: green, or no-ci.md`);
if (state.hashForm !== 2) cannot("the hashes are in the old form: resume first");
const base = typeof dep.base === "string" && dep.base || main;
const git = (what, a, other) => ask(what, "git", ["-c", "core.quotePath=false", "-C", repoPath, ...a], undefined, other);
// A clone that does not fetch every branch gets no origin/<branch> of another: there the refs this reads are named in full.
const specs = spawnSync("git", ["-C", repoPath, "config", "--get-all", "remote.origin.fetch"], { encoding: "utf8", env: plain }).stdout.split("\n");
const whole = specs.includes("+refs/heads/*:refs/remotes/origin/*") && !specs.some(s => s.startsWith("^"));
const two = [dep.branch, base].map(b => `+refs/heads/${b}:refs/remotes/origin/${b}`);
// Exit 1: a ref could not be written, such as origin/a/b beside a stale origin/a, or a submodule could not be fetched. The two this
// reads may be fine: as in mergecheck.cjs.
if (!whole || git("git fetch origin", ["fetch", "--quiet", "origin"], 1) === null) git("git fetch origin", ["fetch", "--quiet", "--no-tags", "origin", ...two]);
const at = git(`git rev-parse origin/${dep.branch}`, ["rev-parse", "--verify", "--quiet", `origin/${dep.branch}^{commit}`]);
if (at !== S) cannot(`GitHub's head of #${dep.pr} is ${S}, and origin/${dep.branch} is ${at}: run this again once they agree`);
const hash = ask("diffhash.cjs", process.execPath, [DIFFHASH, repoPath, `origin/${base}`, S]);
const same = Boolean(reviewed) && S.startsWith(reviewed);
if (hash === dep.reviewedDiff) stack(same ? "the head the reviewer passed" : `the head moved from ${reviewed || "the reviewed one"}, and its changed lines still hash to ${hash}, the hash the reviewer passed`);
say(1, "held", [same ? `#${dep.pr} of ${dep.id} is at ${S}, the head of its last review round, and its changed lines hash to ${hash}, not the reviewed ${dep.reviewedDiff}: that round did not pass them, or a rebase of ${dep.id} is not pushed yet. Leave ${id} in todo until they hash to what a review passed`
  : `#${dep.pr} of ${dep.id} is at ${S}, and its last review round read ${reviewed || "another head"}: its changed lines hash to ${hash}, not the reviewed ${dep.reviewedDiff}. Leave ${id} in todo until a review passes the new lines`]);
