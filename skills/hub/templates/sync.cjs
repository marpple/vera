#!/usr/bin/env node
/* Live sync for the hub dashboard. Copied into the hub folder; never edited there.
   Every cycle (15 s after the previous one started, never overlapping) it runs, in parallel:
   - `orca worktree ps --agent-wait` (what each worker is doing, prompt waits),
   - `orca orchestration worker-list`, `task-list`, and `inbox` for the hub's Run, so it sees workers the hub has not
     written into state.js yet and worker messages the hub has not handled yet (state.js lastMsgId),
   - every 4th cycle `gh pr view` for each open PR (CI, and what GitHub says about the PR). A PR whose call fails keeps
     its last answer, marked stale with the time it was read, and the error stays in live.js until gh runs again,
   and writes live.js, with the time state.js was last written (stateAt: how long ago the hub wrote its state). dashboard.html re-reads live.js every 5 s. It writes only live.js, sync.pid, and, in loop mode, this hub
   folder's line in vera-hubs (the list of open hubs in the git common dir of state.js hubWorktree, which the plugin's
   compaction hook reads), removed again at closed: true; state.js stays the hub's. The done worker rows that
   scripts/archive.cjs moved from state.js to archive.js are read with state.js's own, as they were before the move.
   With state.js runtime "claude-app" (references/claude-app.md) it reads each worker's Claude Code transcript instead of Orca
   (the newest .jsonl in the home directory's .claude/projects/<worktree path, non-alphanumerics as "-">) for its activity and the VERA messages it sent,
   because the app's browser pane shows file:// pages outside the project only as static snapshots.
   In loop mode a claude-app hub's sync serves the hub folder read-only on http://127.0.0.1:<port>/ (port in sync.port).
   An Orca hub's sync serves no file there: its dashboard is a file:// page. It takes one request on that port,
   POST /focus/<item id>?t=<token>, from the dashboard's "Open session", and runs `orca worktree activate` for the path
   state.js holds for that item's live worker. live.js carries the port and the token (focus), which only a page that
   reads the hub folder from disk can see.

   node <hub>/sync.cjs          loop (one instance per hub folder, guarded by sync.pid); it exits by itself once state.js has closed: true,
                                state.js has been missing for 4 cycles, or sync.pid names another process
   node <hub>/sync.cjs --once   one cycle, no lock
   node <hub>/sync.cjs --wait   claude-app only: never touches sync.pid and writes only wait.pid; exits 0 once a worker has
                                something for the hub, printing one line each, after its time: a VERA message newer than state.js
                                lastMsgAt, or "stopped <item>: <its last text>" for a worker whose turn ended after lastMsgAt
                                without ask, question, or done; exits 1 when state.js stays unreadable, 2 when the hub is not
                                claude-app. One wait per hub folder (wait.pid): a new one replaces the running one, which exits 3
                                and prints nothing; one ended from outside exits 143. Each VERA line is followed by its
                                message's body, indented by four spaces. The hub runs it in the background so a worker's
                                message wakes it: in the app SendMessage always asks the developer, so workers end their turn
                                with the VERA message as its text instead (references/claude-app.md).
   node <hub>/sync.cjs --wait --now   the same lines at once (none when nothing waits), then exit; never touches wait.pid
                                It also prints "unread <item> <n>: <first line>" for a worker that rests idle while the hub's
                                reply n is its oldest unread one, or the first its last wait printed with no line of the
                                worker after it, 3 minutes after the later of two times: when n was written (when that wait
                                printed it) and when the worker's turn ended.
   node <hub>/sync.cjs --wait-reply <item>   claude-app, for a worker: the hub's replies at high (references/claude-app.md,
                                "Hub to worker") are the files replies/<item>/<n>.md. Exits 0 once a reply newer than
                                replies/<item>/seen is there, printing each under a "--- REPLY <item> <n> <time>" line and
                                writing to seen the newest number and the first it printed, so no reply is printed twice. Exits 0 with "closed" once state.js
                                has closed: true, and with "autonomy <level>" once the level is not high (unread replies first).
                                Exits 1 when state.js stays unreadable, 2 for an item state.js does not name or a hub that is
                                not claude-app. One wait per item (replies/<item>/wait.pid): a new one replaces the running one,
                                which exits 3 and prints nothing (one that already took a reply prints it and exits 0); one
                                ended from outside exits 143. Writes only seen and wait.pid.
   node <hub>/sync.cjs --wait-reply <item> --now [--from <n>]   the same at once, then exit (nothing when no reply is new);
                                --from prints every reply from number n on, read or not; never touches wait.pid
   node <hub>/sync.cjs --stop   stop the running loop, when sync.pid names one */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { execFile, execFileSync } = require("child_process");

const HUB = __dirname;
const STATE = path.join(HUB, "state.js"), ARCHIVE = path.join(HUB, "archive.js"), LIVE = path.join(HUB, "live.js"), PID = path.join(HUB, "sync.pid"), PORT = path.join(HUB, "sync.port"), WAIT_PID = path.join(HUB, "wait.pid");
const PROJECTS = process.env.VERA_TRANSCRIPTS || path.join(os.homedir(), ".claude", "projects"); // claude-app transcripts
const CYCLE_MS = Number(process.env.VERA_CYCLE_MS) || 15000, GH_EVERY = 4, INBOX_LIMIT = 60, MISSING_CYCLES = 4;
const PHASE_NUM = { red: 1, green: 2, verified: 3, "pr-open": 6, "ci-green": 7 }; // status --phase → state.js phases
const FROM_WORKERS = new Set(["status", "ask", "question", "worker_done", "escalation"]);

const oneLine = (s, n) => String(s ?? "").split("\n")[0].replace(/\s+/g, " ").trim().slice(0, n);
const flat = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const iso = ms => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);
const arr = x => Array.isArray(x) ? x : [];
const rows = x => arr(x).filter(e => e && typeof e === "object"); // a list from a CLI: one bad entry must not stop the cycle

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: "utf8", timeout: 25000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; return reject(err); }
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
  });
}
const result = j => (j && j.result !== undefined ? j.result : j) || {};
const errLine = (what, e) => `${what}: ${oneLine(e.stderr || e.message, 120)}`;

function readState() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(STATE, "utf8"), ctx, { timeout: 1000 });
  if (!ctx.window.HUB_STATE) throw new Error("state.js did not set window.HUB_STATE");
  return ctx.window.HUB_STATE;
}

// state.js with the done worker rows scripts/archive.cjs moved to archive.js after its own: a cleaned-up worker counts as
// it did before the move (its dispatch and path are known, its transcript is still read). No archive.js, or one that
// does not run, adds none.
function readHub() {
  const S = readState();
  try {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(ARCHIVE, "utf8"), ctx, { timeout: 1000 });
    const A = ctx.window.HUB_ARCHIVE;
    if (A && Array.isArray(A.workers) && A.workers.length) S.workers = arr(S.workers).concat(A.workers);
  } catch {}
  return S;
}

function lastAssistantText(read) {
  const msgs = (read && read.transcript && read.transcript.messages) || [];
  const texts = msgs.filter(m => m.role === "assistant")
    .flatMap(m => (m.blocks || []).filter(b => b.type === "text" && b.text).map(b => ({ t: m.timestamp || 0, text: b.text })));
  texts.sort((a, b) => a.t - b.t);
  return texts.length ? flat(texts[texts.length - 1].text, 200) : null;
}

function ciOf(rollup) {
  let pass = 0, fail = 0, pending = 0;
  for (const c of rollup || []) {
    const st = c.__typename === "StatusContext" ? c.state : (c.status !== "COMPLETED" ? "PENDING" : c.conclusion);
    if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(st)) pass++;
    else if (!st || ["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"].includes(st)) pending++;
    else fail++; // FAILURE, ERROR, CANCELLED (blocks a required check), TIMED_OUT, ACTION_REQUIRED, STARTUP_FAILURE, STALE
  }
  return { ci: !(pass + fail + pending) ? "none" : fail ? "fail" : pending ? "pending" : "pass", pass, fail, pending };
}

// Item ids in state.js; a task titled "<id>: <title>" (references/start.md, step 6) belongs to that item.
function itemOfTitle(title, ids) {
  const m = String(title || "").match(/^([A-Za-z0-9_-]+):/);
  return m && ids.has(m[1]) ? m[1] : null;
}

// The worktree path in a worker-list row's workspace ("<repo id>::<path>").
const pathOf = (workspace) => { const ws = String(workspace || ""); return ws.includes("::") ? ws.slice(ws.indexOf("::") + 2) : null; };

// Workers the hub started but has not recorded in state.js yet, from the Run's worker list.
function discover(S, workerList, taskList, ids) {
  const known = new Set(arr(S.workers).map(w => w.dispatch).filter(Boolean));
  const paths = new Set(arr(S.workers).map(w => w.path).filter(Boolean));
  const titleOf = new Map(rows(result(taskList).tasks).map(t => [t.id, t.title]));
  const out = {};
  for (const w of rows(result(workerList).workers)) {
    if (known.has(w.dispatchId) || ["succeeded", "failed", "stopped", "abandoned", "released"].includes(w.state)) continue;
    if (paths.has(pathOf(w.workspace))) continue; // a follow-up dispatch of a worker state.js already names
    const item = itemOfTitle(titleOf.get(w.taskId), ids);
    if (!item || arr(S.workers).some(x => x.item === item && x.tone !== "done")) continue;
    out[item] = { dispatch: w.dispatchId, path: pathOf(w.workspace), state: w.state };
  }
  return out;
}

// The "SUMMARY: <sentence>" line (protocol rule 7), also indented, in a list, or in bold.
const SUMMARY_LINE = /^[ \t>*\-\d.]*SUMMARY:[ \t*]*(.+)$/im;

// Each item's newest "SUMMARY: <sentence>" line from its worker's status and worker_done messages (protocol rule 7):
// the card shows what the PR does so far without waiting for the hub. Uses every fetched message, handled or not.
function notes(inbox, itemOf, after) {
  const out = {};
  for (const m of rows(result(inbox).messages).filter(m => ["status", "worker_done"].includes(m.type)).sort((a, b) => a.sequence - b.sequence)) {
    const hit = SUMMARY_LINE.exec(String(m.body || ""));
    const item = hit && itemOf(m);
    // fresh: the hub has not handled this message yet, so its own `done` in state.js is older than this line.
    if (item) out[item] = { text: oneLine(hit[1], 200), at: m.created_at, fresh: m.sequence > after };
  }
  return out;
}

// Worker messages newer than state.js lastMsgId: what the hub has not handled yet.
function pending(S, inbox, workerList, taskList, ids, discovered) {
  const msgs = rows(result(inbox).messages).filter(m => FROM_WORKERS.has(m.type)).sort((a, b) => a.sequence - b.sequence);
  const all = rows(result(inbox).messages);
  const last = S.lastMsgId ? all.find(m => m.id === S.lastMsgId) : null;
  // lastMsgId outside the fetched window is older than all of it; an empty one means nothing was handled yet.
  const after = last ? last.sequence : -Infinity;
  const fresh = msgs.filter(m => m.sequence > after);
  const titleOf = new Map(rows(result(taskList).tasks).map(t => [t.id, t.title]));
  // `send` to a worker that already reported, or was stopped, continues it under a new dispatch id whose task is titled
  // after the message, not the item. Its worktree still names the item, so the path comes last and
  // wins: a message titled "N1: merged, rebase" sent to N2's worker makes a task whose title names N1.
  const itemOfPath = new Map(arr(S.workers).filter(w => w.path).map(w => [w.path, w.item]));
  const itemOfDispatch = new Map([
    ...arr(S.workers).filter(w => w.dispatch).map(w => [w.dispatch, w.item]),
    ...Object.entries(discovered).map(([item, d]) => [d.dispatch, item]),
    ...rows(result(workerList).workers).map(w => [w.dispatchId, itemOfTitle(titleOf.get(w.taskId), ids)]).filter(([, i]) => i),
    ...rows(result(workerList).workers).map(w => [w.dispatchId, itemOfPath.get(pathOf(w.workspace))]).filter(([, i]) => i)
  ]);
  const payload = m => { try { return JSON.parse(m.payload || "{}"); } catch { return {}; } };
  const itemOf = m => { const p = payload(m); return itemOfDispatch.get(p.dispatchId) || itemOfTitle(titleOf.get(p.taskId), ids) || itemOfTitle(m.subject, ids); };
  const items = {};
  for (const m of fresh) {
    const p = payload(m);
    const item = itemOf(m);
    if (!item) continue;
    const e = items[item] || (items[item] = { count: 0 });
    e.count++;
    e.last = { type: m.type, subject: oneLine(m.subject, 100), at: m.created_at };
    if (m.type === "status" && PHASE_NUM[p.phase] && (!e.phase || PHASE_NUM[p.phase] >= PHASE_NUM[e.phase])) e.phase = p.phase;
  }
  return {
    count: fresh.length, more: !last && !!S.lastMsgId && all.length >= INBOX_LIMIT,
    oldestAt: fresh.length ? fresh[0].created_at : null, items, notes: notes(inbox, itemOf, after)
  };
}

async function syncWorkers(S, ps, discovered, errors) {
  const watched = [
    ...arr(S.workers).filter(w => w.tone !== "done" && w.path),
    ...Object.entries(discovered).filter(([, d]) => d.path).map(([item, d]) => ({ item, path: d.path, dispatch: d.dispatch }))
  ];
  if (!watched.length || !ps) return {};
  const byPath = new Map(rows(result(ps).worktrees).map(r => [r.path, r]));
  const out = {};
  await Promise.all(watched.map(async w => {
    const row = byPath.get(w.path);
    if (!row) return;
    const agents = row.agents || [];
    // An agent waiting on a prompt matters most, then one that is working (a worktree can hold several agents).
    const a = agents.find(x => x.agentWait) || agents.find(x => x.state === "working") || agents[0] || {};
    const entry = {
      at: iso(Math.max(a.updatedAt || 0, row.lastActivityAt || 0)),
      state: a.state || row.status || null,
      say: a.lastAssistantMessage ? flat(a.lastAssistantMessage, 200) : null,
      tool: a.toolName ? `${a.toolName}: ${oneLine(a.toolInput, 80)}`.replace(/: $/, "") : null,
      wait: a.agentWait || null
    };
    if (!["done", "idle"].includes(entry.state) && w.dispatch) { // working or waiting on a prompt: show its latest sentence
      try { entry.say = lastAssistantText(result(await run("orca", ["orchestration", "worker-read", "--dispatch", w.dispatch, "--limit", "8", "--json"]))) || entry.say; }
      catch (e) { errors.push(errLine(`orca worker-read ${w.item}`, e)); }
    }
    out[w.item] = entry;
  }));
  return out;
}

// ---- Claude app runtime (state.js runtime: "claude-app"; references/claude-app.md) ----
const APP_WAIT_MS = 5 * 60000; // a tool call open this long may be a permission prompt
const VERA = /^VERA\s+(status|ask|question|done)\s+([A-Za-z0-9_-]+)((?:\s+[a-z]+=[^\s:]+)*)\s*(?::\s*(.*))?$/;
const VERA_TYPE = { status: "status", ask: "ask", question: "question", done: "worker_done" }; // VERA kind → Orca type
const ms = t => { const v = Date.parse(t || ""); return Number.isFinite(v) ? v : 0; };

// One VERA message (references/claude-app.md, "Worker to hub") from a worker's text or a SendMessage call, or null.
// The message starts at the block's first VERA line, so a summary the worker wrote above it does not hide it.
function parseVera(text, at) {
  const all = String(text || "").split("\n");
  const from = all.findIndex(l => VERA.test(l.trim()));
  if (from < 0) return null;
  const lines = all.slice(from);
  const m = lines[0].trim().match(VERA);
  const opts = Object.fromEntries((m[3].match(/[a-z]+=[^\s:]+/g) || []).map(kv => kv.split("=")));
  const hit = SUMMARY_LINE.exec(lines.slice(1).join("\n"));
  const raw = m[4] || "";
  const subject = raw.startsWith(`${m[2]}:`) ? raw.slice(m[2].length + 1).trim() : raw; // Orca subjects already start with the id
  const body = lines.slice(1).join("\n").trim();
  const reply = /^[0-9]+$/.test(opts.reply || "") ? Number(opts.reply) : null; // the newest hub reply the worker handled, at high
  return { kind: m[1], item: m[2], phase: opts.phase || null, outcome: opts.outcome || null, reply, subject, at, summary: hit ? hit[1].trim() : null, body };
}

// The worker's transcript: the newest top-level .jsonl in its worktree's project folder, and how many there are.
function transcriptOf(worktree) {
  const dir = path.join(PROJECTS, String(worktree).replace(/[^A-Za-z0-9]/g, "-"));
  let best = null, count = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith(".jsonl")) continue;
    count++;
    const p = path.join(dir, f), m = fs.statSync(p).mtimeMs;
    if (!best || m > best.m) best = { p, m };
  }
  return { dir, file: best && best.p, count };
}

// Reads only the bytes appended since the last cycle. Lines are cut at a newline byte, so a multibyte
// character split across two reads is decoded whole.
const transcripts = new Map();
// A turn ends with at most one ask, question, or done for an item, so a second one in the same turn is that message written
// again (a Stop hook asked it to rewrite its text, say), whatever its subject: keep the first one's time, so a hub that
// handled it is not woken again, and take the later body. A status is never a rewrite: a turn can wait at two prompts.
// At high the hub's reply comes as the exit of --wait-reply, a task notification, not a new prompt, so the turn tells
// nothing: the worker says it instead. Its VERA line carries reply=<n>, the newest reply of the hub it has handled for
// the item (references/claude-app.md, rule 0). When both lines carry it, a different number is a new message (a
// follow-up done after a rebase, "ready for review" again after REVIEW or FIX-DOC) and the same number the same message
// again. A line without it keeps the old rule at low and medium, where a reply is a prompt: the same message again. At
// high a worker that left it out may have handled a reply since, once the hub has written its item one (a reply file
// older than the line; none yet means no reply to handle, whatever the level was when the line was written): then only
// a line with no task notification since the first one (a Stop hook asked for the text again in that turn) is the same
// message, and the hub may hear a message twice, never lose one.
const ENDS_TURN = new Set(["ask", "question", "done"]);
function addVera(c, v) {
  const t = c.turnVera;
  const same = t && ENDS_TURN.has(v.kind) && t.kind === v.kind && t.item === v.item &&
    (t.reply !== null && v.reply !== null ? t.reply === v.reply : !(c.high && c.woke && repliedBefore(v.item, ms(v.at))));
  if (same) { if (v.body) { t.body = v.body; t.summary = v.summary; } return; }
  c.vera.push(v);
  c.turnVera = v;
  c.woke = false;
}
const TURN_GOES_ON = new Set(["tool_use", "pause_turn"]); // any other stop_reason (end_turn, max_tokens, refusal, …) ends the turn
function readTranscript(file, high) {
  let c = transcripts.get(file);
  const size = fs.statSync(file).size;
  if (!c || size < c.offset) c = { offset: 0, rest: Buffer.alloc(0), at: 0, say: null, ended: false, endedAt: 0, open: new Map(), sent: new Map(), vera: [], turnVera: null, woke: false };
  c.high = !!high; // the level now decides how a line without reply= is read (addVera)
  if (size > c.offset) {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(size - c.offset);
    fs.readSync(fd, buf, 0, buf.length, c.offset);
    fs.closeSync(fd);
    c.offset = size;
    const all = Buffer.concat([c.rest, buf]);
    const cut = all.lastIndexOf(0x0a) + 1;
    c.rest = all.subarray(cut);
    for (const line of all.subarray(0, cut).toString("utf8").split("\n")) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type !== "assistant" && o.type !== "user") continue;
      const t = ms(o.timestamp), msg = o.message || {}, content = msg.content;
      if (t) c.at = Math.max(c.at, t);
      if (o.type === "user") {
        for (const b of arr(content)) {
          if (b.type !== "tool_result") continue;
          c.open.delete(b.tool_use_id);
          // A VERA message counts once its SendMessage returned without an error.
          const v = c.sent.get(b.tool_use_id);
          if (v && !b.is_error) addVera(c, v);
          c.sent.delete(b.tool_use_id);
        }
        const text = typeof content === "string" ? content : arr(content).filter(b => b.type === "text").map(b => b.text || "").join("");
        const from = typeof o.origin === "string" ? o.origin : o.origin && o.origin.kind;
        if (/^\[Request interrupted by user/.test(text)) { c.ended = true; c.endedAt = t; } // an interrupt ends the turn
        else if (from === "peer") { c.ended = false; c.turnVera = null; } // another session's message (the hub's reply) starts a new turn; the app marks it isMeta
        else if (!o.isMeta && !/^\s*<(command-name|local-command-)/.test(text)) {
          c.ended = false; // local slash commands start no turn
          // A prompt starts a new turn. A task notification does too, but a worker that wakes for one while it waits on the hub still waits.
          // A compaction's summary is no prompt either: the worker still waits on what it asked.
          if (!o.isCompactSummary && !arr(content).some(b => b.type === "tool_result")) {
            if (from === "task-notification") c.woke = true;
            else c.turnVera = null;
          }
        }
        continue;
      }
      for (const b of arr(content)) {
        if (b.type === "text" && b.text) {
          c.say = flat(b.text, 200);
          const v = parseVera(b.text, o.timestamp); // a worker that ends its turn with the VERA message as its text
          if (v) addVera(c, v);
        }
        if (b.type !== "tool_use") continue;
        c.open.set(b.id, { name: b.name, input: b.input || {}, t });
        if (/SendMessage$/.test(b.name || "")) {
          const v = parseVera(b.input && b.input.message, o.timestamp);
          if (v) c.sent.set(b.id, v);
        }
      }
      // Each content block is its own line, carrying its message's stop_reason. The turn is over unless the model goes on to a
      // tool (tool_use) or the line is cut off (none yet); an API error ends the turn whatever stop_reason it carries.
      c.ended = o.isApiErrorMessage === true || (!!msg.stop_reason && !TURN_GOES_ON.has(msg.stop_reason));
      if (c.ended) c.endedAt = t; // when the turn ended: later lines that open no turn (a local /cost) do not move it
    }
  }
  transcripts.set(file, c);
  return c;
}

function syncAppWorkers(S, errors) {
  const workers = {}, vera = [];
  for (const w of arr(S.workers)) {
    if (!w.path || !w.item) continue;
    try {
      const found = transcriptOf(w.path);
      if (!found.file) {
        if (w.tone !== "done") errors.push(`transcript ${w.item}: none yet in ${path.basename(found.dir)}`);
        continue;
      }
      if (found.count > 1 && w.tone !== "done") errors.push(`transcript ${w.item}: ${found.count} transcripts in its folder; showing the newest`);
      const c = readTranscript(found.file, (S.autonomy || "low") === "high");
      vera.push(...c.vera.filter(v => v.item === w.item)); // a worker reports only on its own item
      if (w.tone === "done") continue;
      const open = [...c.open.values()].sort((x, y) => y.t - x.t)[0] || null;
      const i = open ? open.input : {};
      const arg = i.command || i.file_path || i.description || i.pattern || "";
      const rest = !open && c.ended;
      // The hub's reply at high: one its worker has not read, or read with no line of the worker after it (the turn its
      // wait's exit starts has not come). Overdue once the worker rests idle REPLY_GRACE_MS after it.
      const r = replyState(w.item);
      // The oldest reply not read, or the first one the last wait printed: --from <n> then prints every one after it too.
      const unread = r.list.find(x => x.n > r.seen);
      // A printed reply with no line of the worker after it comes first, also when a newer one waits unread: the wake's
      // --from must start at it, or the turn that never came would lose it.
      const reply = r.seen && r.seenAt > c.at ? { n: r.first || r.seen, since: r.seenAt, read: true } : unread ? { n: unread.n, since: unread.at } : null;
      const overdue = !!reply && rest && Date.now() - Math.max(reply.since, c.endedAt || 0) >= REPLY_GRACE_MS;
      let turnKind = c.turnVera && c.turnVera.item === w.item ? c.turnVera.kind : null; // the last VERA kind of its latest turn: ask, question, or done means it waits on the hub
      // It read a reply the hub wrote after its ask, question, or done: that is the answer, and it waits no more. A reply
      // written before them (a rebase that came while it worked) is not.
      if (turnKind && r.list.some(x => x.n <= r.seen && x.at > ms(c.turnVera.at))) turnKind = null;
      workers[w.item] = {
        at: iso(Math.max(c.at, reply && reply.read && !overdue ? reply.since : 0)), // a reply just taken: its turn starts now
        endedAt: c.ended && c.endedAt ? new Date(c.endedAt).toISOString() : null,
        state: rest && !(reply && reply.read && !overdue) ? "idle" : "working", // a read reply starts a turn in a moment
        turnKind,
        reply: reply ? { n: reply.n, at: iso(reply.since), read: !!reply.read, overdue, overdueAt: iso(Math.max(reply.since, c.endedAt || 0) + REPLY_GRACE_MS) } : null,
        say: c.say,
        tool: open ? `${open.name}${arg ? `: ${oneLine(arg, 80)}` : ""}` : null,
        wait: open && open.t && Date.now() - open.t >= APP_WAIT_MS ? { source: "transcript", since: open.t, reason: null } : null
      };
    } catch (e) { errors.push(errLine(`transcript ${w.item}`, e)); }
  }
  return { workers, vera };
}

// Worker messages newer than state.js lastMsgAt, in the shape pending() gives the page for Orca.
function appPending(S, vera) {
  const ids = new Set(arr(S.lanes).flatMap(l => arr(l.items)).map(i => i.id));
  const after = ms(S.lastMsgAt);
  const msgs = vera.filter(v => ids.has(v.item)).sort((a, b) => ms(a.at) - ms(b.at));
  const fresh = msgs.filter(v => ms(v.at) > after);
  const items = {}, notesOut = {};
  for (const v of fresh) {
    const e = items[v.item] || (items[v.item] = { count: 0 });
    e.count++;
    e.last = { type: VERA_TYPE[v.kind], subject: oneLine(`${v.item}: ${v.subject}`, 100), at: v.at };
    if (v.kind === "status" && PHASE_NUM[v.phase] && (!e.phase || PHASE_NUM[v.phase] >= PHASE_NUM[e.phase])) e.phase = v.phase;
  }
  for (const v of msgs) if ((v.kind === "status" || v.kind === "done") && v.summary) notesOut[v.item] = { text: oneLine(v.summary, 200), at: v.at, fresh: ms(v.at) > after };
  return { count: fresh.length, more: false, oldestAt: fresh.length ? fresh[0].at : null, items, notes: notesOut };
}

// --wait: the lines that end the wait, or none. Each starts with the time to set lastMsgAt to once it is handled.
// The body follows its line, each line indented by four spaces: the options of a question, a SUMMARY:, the background.
const veraLine = v => `${v.at} VERA ${v.kind} ${v.item}${v.phase ? ` phase=${v.phase}` : ""}${v.outcome ? ` outcome=${v.outcome}` : ""}${v.reply != null ? ` reply=${v.reply}` : ""}: ${oneLine(v.subject, 200)}` +
  (v.body ? "\n" + (v.body.length > 4000 ? `${v.body.slice(0, 4000)}\n… (cut here: read the rest with list_events)` : v.body).split("\n").map(l => `    ${l}`).join("\n") : "");
const WAITS_ON_HUB = new Set(["ask", "question", "done"]);
function waitLines(S, workers, vera) {
  const ids = new Set(arr(S.lanes).flatMap(l => arr(l.items)).map(i => i.id));
  const after = ms(S.lastMsgAt);
  const out = vera.filter(v => ids.has(v.item) && ms(v.at) > after).sort((a, b) => ms(a.at) - ms(b.at)).map(veraLine);
  // A worker whose turn ended after lastMsgAt without ask, question, or done stopped on its own, whenever that happened.
  for (const [item, w] of Object.entries(workers)) {
    if (ids.has(item) && w.state === "idle" && !WAITS_ON_HUB.has(w.turnKind) && w.endedAt && ms(w.endedAt) > after) out.push(`${w.endedAt} stopped ${item}: ${w.say || ""}`);
  }
  // A reply its worker's wait did not take (the wait died, or never ran): once, at the moment it became overdue.
  for (const [item, w] of Object.entries(workers)) {
    const r = w.reply;
    if (ids.has(item) && r && r.overdue && ms(r.overdueAt) > after) out.push(`${r.overdueAt} unread ${item} ${r.n}: ${oneLine(replyText(item, r.n), 200)}`);
  }
  return out;
}

// ---- The hub's replies at high (references/claude-app.md, "Hub to worker"): replies/<item>/<n>.md, read by --wait-reply ----
const REPLIES = path.join(HUB, "replies");
const REPLY_GRACE_MS = Number(process.env.VERA_REPLY_GRACE_MS) || 3 * 60000;
const REPLY_FILE = /^([1-9][0-9]{0,8})\.md$/;
const replyDir = item => path.join(REPLIES, String(item));
const replyText = (item, n) => { try { return fs.readFileSync(path.join(replyDir(item), `${n}.md`), "utf8"); } catch { return ""; } };
// The replies there: their numbers, the newest one's number and time, and what --wait-reply has printed (seen: the newest
// number, and the first one its last take printed) and when.
// A reply counts once it is not empty and was written at least a second ago, so a file the hub is still writing waits.
function replyState(item) {
  const out = { list: [], last: 0, lastAt: 0, seen: 0, first: 0, seenAt: 0 };
  const dir = replyDir(item);
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  const now = Date.now();
  for (const f of names) {
    const m = REPLY_FILE.exec(f);
    if (!m) continue;
    let st;
    try { st = fs.statSync(path.join(dir, f)); } catch { continue; }
    if (!st.isFile() || !st.size || now - st.mtimeMs < 1000) continue;
    const n = Number(m[1]);
    out.list.push({ n, at: st.mtimeMs });
    if (n > out.last) { out.last = n; out.lastAt = st.mtimeMs; }
  }
  out.list.sort((a, b) => a.n - b.n);
  try {
    const p = path.join(dir, "seen");
    const [top, first] = fs.readFileSync(p, "utf8").trim().split(/\s+/).map(Number); // "<newest printed> <first printed by the last take>"
    out.seen = top || 0;
    out.first = first || 0;
    out.seenAt = fs.statSync(p).mtimeMs;
  } catch {}
  return out;
}

const repliedBefore = (item, at) => replyState(item).list.some(x => x.at < at); // the hub wrote that item a reply before then

// --wait-reply: prints the replies after seen (or from --from on), then records the newest printed as seen.
function takeReplies(item, from) {
  const r = replyState(item);
  const take = r.list.filter(x => (from ? x.n >= from : x.n > r.seen));
  if (!take.length) return "";
  const text = take.map(x => `--- REPLY ${item} ${x.n} ${iso(x.at)}\n${replyText(item, x.n).replace(/\n*$/, "")}`).join("\n") + "\n";
  let now = 0; // a --now beside a live wait may have written seen meanwhile: never move it back
  try { now = Number(fs.readFileSync(path.join(replyDir(item), "seen"), "utf8").trim().split(/\s+/)[0]) || 0; } catch {}
  const top = Math.max(r.seen, now, take[take.length - 1].n);
  const seen = path.join(replyDir(item), "seen"), tmp = `${seen}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${top} ${take[0].n}\n`);
  fs.renameSync(tmp, seen);
  return text;
}

function isReplyWait(pid, item) {
  if (!isSync(pid)) return false;
  try { return new RegExp(`\\s--wait-reply\\s+${item}(\\s|$)`).test(execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000 })); }
  catch { return false; } // without ps, end nothing: a stale pid may name something else
}
function waitForReply(item, now, from) {
  const every = Number(process.env.VERA_WAIT_MS) || 5000;
  const PIDF = path.join(replyDir(item), "wait.pid");
  const owns = () => { try { return fs.readFileSync(PIDF, "utf8").trim() === String(process.pid); } catch { return false; } };
  const leave = code => { try { if (!now && owns()) fs.unlinkSync(PIDF); } catch {} process.exit(code); };
  // Exit once a piped stdout has it all. What it prints is already marked seen, so a SIGTERM from a new wait meanwhile
  // must not turn this exit into 3, whose output the worker drops: the reply would be lost.
  let saying = false;
  const say = (text, code) => { saying = true; process.stdout.write(text, () => leave(code)); };
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(String(item || ""))) { console.error("usage: sync.cjs --wait-reply <item> [--now [--from <n>]]"); process.exit(2); }
  // One check: the replies, or why the wait is over. Returns true when it has ended the process.
  let misses = 0;
  const check = () => {
    let S;
    try { S = readState(); misses = 0; } catch (e) {
      console.error(`state.js: ${oneLine(e.message, 120)}`);
      if (now || ++misses >= 4) leave(1);
      return false;
    }
    if (S.closed) { say(`${takeReplies(item, from)}closed\n`, 0); return true; }
    if (S.runtime !== "claude-app") { console.error("--wait-reply is for a claude-app hub"); leave(2); return true; }
    if (!arr(S.lanes).flatMap(l => arr(l.items)).some(i => i && String(i.id) === item)) { console.error(`no item ${item} in state.js`); leave(2); return true; }
    const text = takeReplies(item, from);
    if ((S.autonomy || "low") !== "high") { say(`${text}autonomy ${S.autonomy || "low"}\n`, 0); return true; }
    if (text || now) { say(text, 0); return true; }
    return false;
  };
  if (now) return void check();
  // A call that would end at once (an item state.js does not name, a hub that is not claude-app) must not replace a running
  // wait first.
  // An unreadable state.js is left to the loop, which gives up after four reads, as the hub's own --wait does.
  try {
    const S = readState();
    if (!S.closed && S.runtime !== "claude-app") { console.error("--wait-reply is for a claude-app hub"); process.exit(2); }
    if (!S.closed && !arr(S.lanes).flatMap(l => arr(l.items)).some(i => i && String(i.id) === item)) { console.error(`no item ${item} in state.js`); process.exit(2); }
  } catch {}
  fs.mkdirSync(replyDir(item), { recursive: true });
  // As --wait: replaced, it exits 3; ended from outside while it still owns wait.pid, 143.
  process.on("SIGTERM", () => {
    if (saying) return;
    if (owns()) leave(143);
    let next = 0;
    try { next = Number(fs.readFileSync(PIDF, "utf8").trim()); } catch {}
    process.exit(next && next !== process.pid && isReplyWait(next, item) ? 3 : 143);
  });
  let other = 0;
  try { other = Number(fs.readFileSync(PIDF, "utf8").trim()); } catch {}
  fs.writeFileSync(PIDF, String(process.pid)); // first, so the replaced wait, which removes only its own pid, leaves it
  if (other && other !== process.pid && isReplyWait(other, item)) { try { process.kill(other, "SIGTERM"); } catch {} }
  const tick = () => {
    if (!owns()) {
      let next = 0;
      try { next = Number(fs.readFileSync(PIDF, "utf8").trim()); } catch {}
      process.exit(next && next !== process.pid && alive(next) ? 3 : 143);
    }
    if (!check()) setTimeout(tick, every);
  };
  tick();
}

// One wait per hub folder: a new one replaces the one wait.pid names, which leaves with exit 3 and prints nothing,
// so a hub that started a second wait (after a compaction, or in a new session) is woken once per message.
// A wait of this hub: never the sync loop, which a stale pid in wait.pid could name after a reboot.
function isWait(pid) {
  if (!isSync(pid)) return false;
  try { return /\s--wait(\s|$)/.test(execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000 })); }
  catch { return false; } // without ps, end nothing: a stale pid may name something else
}
const ownsWait = () => { try { return fs.readFileSync(WAIT_PID, "utf8").trim() === String(process.pid); } catch { return false; } };
function waitForWorkers(now) {
  const every = Number(process.env.VERA_WAIT_MS) || 5000;
  const leave = code => { try { if (ownsWait()) fs.unlinkSync(WAIT_PID); } catch {} process.exit(code); };
  if (now) { // --wait --now: the same lines at once, none when nothing waits; no lock, so it never replaces a running wait
    let S;
    try { S = readHub(); } catch (e) { console.error(`state.js: ${oneLine(e.message, 120)}`); process.exit(1); }
    if (S.closed) { console.log("closed"); process.exit(0); }
    if (S.runtime !== "claude-app") { console.error("--wait is for a claude-app hub"); process.exit(2); }
    const { workers, vera } = syncAppWorkers(S, []);
    const out = waitLines(S, workers, vera);
    return process.stdout.write(out.length ? out.join("\n") + "\n" : "", () => process.exit(0)); // exit once a piped stdout has it all
  }
  // Replaced: wait.pid names the new wait, so exit 3. Ended from outside (it still owns wait.pid): exit 143, and the hub starts one again.
  // Exit 3 only when wait.pid names another live wait; with no wait left (wait.pid gone or stale) the hub must start one.
  process.on("SIGTERM", () => {
    if (ownsWait()) leave(143);
    let next = 0;
    try { next = Number(fs.readFileSync(WAIT_PID, "utf8").trim()); } catch {}
    process.exit(next && next !== process.pid && isWait(next) ? 3 : 143);
  });
  let other = 0;
  try { other = Number(fs.readFileSync(WAIT_PID, "utf8").trim()); } catch {}
  fs.writeFileSync(WAIT_PID, String(process.pid)); // first, so the replaced wait, which removes only its own pid, leaves it
  if (other && other !== process.pid && isWait(other)) { try { process.kill(other, "SIGTERM"); } catch {} }
  let misses = 0;
  const tick = () => {
    if (!ownsWait()) { // a newer wait took over; with none left (wait.pid removed), 143 so the hub starts one
      let next = 0;
      try { next = Number(fs.readFileSync(WAIT_PID, "utf8").trim()); } catch {}
      process.exit(next && next !== process.pid && alive(next) ? 3 : 143);
    }
    let S;
    try { S = readHub(); misses = 0; } catch (e) {
      console.error(`state.js: ${oneLine(e.message, 120)}`);
      if (++misses >= 4) leave(1); // as the loop does: a hub folder without a readable state.js is gone
      return setTimeout(tick, every);
    }
    if (S.closed) { console.log("closed"); leave(0); }
    if (S.runtime !== "claude-app") { console.error("--wait is for a claude-app hub"); leave(2); }
    const { workers, vera } = syncAppWorkers(S, []);
    const out = waitLines(S, workers, vera);
    if (out.length) return process.stdout.write(out.join("\n") + "\n", () => leave(0)); // exit once a piped stdout has it all
    setTimeout(tick, every);
  };
  tick();
}

// ---- end of the Claude app runtime ----

// The one thing a page can make the sync do: show a worker's worktree in Orca (the dashboard's "Open session").
// The request names an item of this hub and nothing else: the path comes from state.js and the command is fixed, so a
// request cannot choose what runs. The dashboard is a file:// page on Orca, and a file:// page's request is cross-site, so
// the token from live.js, which another site cannot read, stands in for the cross-site check of the pages.
const TOKEN = crypto.randomBytes(16).toString("hex");
let focusing = false;
function focusWorker(req, res, id, token) {
  // Only the success is readable from another origin, which the file:// page is: a refusal reaches the page as a failed
  // request, and tells a page that probes ports nothing.
  const end = code => res.writeHead(code, { ...(code === 204 ? { "access-control-allow-origin": "*" } : {}), "cache-control": "no-store" }).end();
  if (req.method !== "POST") return end(405);
  const given = Buffer.from(String(token || "")), mine = Buffer.from(TOKEN);
  if (given.length !== mine.length || !crypto.timingSafeEqual(given, mine)) return end(403);
  let w = null;
  try {
    const S = readState();
    if (S.runtime !== "claude-app" && !S.closed) w = rows(S.workers).find(x => String(x.item) === id && x.tone !== "done");
  } catch {}
  if (!w || typeof w.path !== "string" || !path.isAbsolute(w.path)) return end(404);
  if (focusing) return end(429); // one at a time: clicks cannot pile commands up
  focusing = true;
  // execFile throws at once for an argument it cannot pass (a NUL in the path): that must not end the sync.
  try { execFile("orca", ["worktree", "activate", "--worktree", `path:${w.path}`, "--json"], { timeout: 15000 }, err => { focusing = false; end(err ? 502 : 204); }); }
  catch { focusing = false; end(502); }
}

// The server of loop mode. A claude-app hub gets its pages from it, read-only: only .html, .js, and .md files inside the
// hub folder. An Orca hub's pages are file:// pages, so there it serves no file, only /focus: state.js and the token in
// live.js stay off HTTP, where a page on another port of this machine could read them.
function serve() {
  const http = require("http");
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".md": "text/plain; charset=utf-8" };
  const root = fs.realpathSync(HUB);
  const server = http.createServer((req, res) => {
    // Only this machine's own pages: a Host other than 127.0.0.1/localhost is DNS rebinding, and a cross-site
    // request is another site pulling state.js in with <script src>.
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost"].includes(host)) { res.writeHead(403).end(); return; }
    let rel, url;
    try { url = new URL(`http://x${req.url}`); rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "dashboard.html"; }
    catch { res.writeHead(400).end(); return; }
    const focus = /^focus\/([A-Za-z0-9_-]+)$/.exec(rel);
    if (focus) return focusWorker(req, res, focus[1], url.searchParams.get("t"));
    if (req.headers["sec-fetch-site"] === "cross-site") { res.writeHead(403).end(); return; }
    let app = false;
    try { app = readState().runtime === "claude-app"; } catch {}
    if (!app) { res.writeHead(404).end(); return; }
    const type = TYPES[path.extname(rel)];
    // The real path, so a link inside the hub folder cannot serve a file outside it.
    let file = null;
    try { file = fs.realpathSync(path.resolve(HUB, rel)); } catch {}
    let isFile = false;
    try { isFile = !!file && file.startsWith(root + path.sep) && fs.statSync(file).isFile(); } catch {}
    if (!type || !isFile) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res); // a file removed or unreadable mid-request must not end the sync
  });
  server.on("error", e => console.error(new Date().toISOString(), "server:", e.message));
  server.listen(Number(process.env.VERA_PORT) || 0, "127.0.0.1", () => {
    myPort = String(server.address().port);
    fs.writeFileSync(PORT, myPort);
    console.log(`serving http://127.0.0.1:${server.address().port}/dashboard.html`);
  });
}

// errors: this gh run's own list. syncOnce keeps it in live.js until the next run, three cycles later.
async function syncPrs(S, errors) {
  const items = arr(S.lanes).flatMap(l => arr(l.items)).filter(i => i.pr && i.status !== "merged");
  const out = {}, at = new Date().toISOString();
  await Promise.all(items.map(async i => {
    try {
      const args = ["pr", "view", String(i.pr)];
      const repo = i.repo || S.repo; // an item may live in another repo than the hub's
      if (repo) args.push("--repo", repo);
      args.push("--json", "state,statusCheckRollup,mergeStateStatus,reviewDecision,headRefOid");
      const p = await run("gh", args);
      out[i.pr] = { at, state: p.state, merge: p.mergeStateStatus, review: p.reviewDecision || null, head: p.headRefOid, ...ciOf(p.statusCheckRollup) };
    } catch (e) {
      errors.push(errLine(`gh pr view ${i.pr}`, e));
      // The last answer, marked: the page shows it muted with the time it was read, where a missing entry would only drop the CI pill.
      if (prev.prs[i.pr]) out[i.pr] = { ...prev.prs[i.pr], stale: true };
    }
  }));
  return out;
}

function writeLive(live) {
  const tmp = `${LIVE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `window.HUB_LIVE = ${JSON.stringify(live, null, 1)};\n`);
  fs.renameSync(tmp, LIVE); // atomic: the page never reads half a file
}

let prev = { workers: {}, prs: {}, discovered: {}, hub: null }, cycle = 0, serving = false, myPort = "";
let ghErrors = []; // what the last gh run could not read: shown until the next one, not only in the cycle that ran it
// When state.js was last written: the page shows it as how long ago the hub wrote its state, without a field the hub must keep.
// Anything that rewrites the file moves it too (scripts/trimlog.cjs and scripts/archive.cjs on a resume or after a compaction).
const stateAt = () => { try { return iso(fs.statSync(STATE).mtimeMs); } catch { return null; } };
async function syncOnce(withGh) {
  const started = Date.now(), errors = [];
  let S;
  try { S = readHub(); }
  catch (e) { errors.push(`state.js: ${oneLine(e.message, 120)}`); writeLive({ at: new Date().toISOString(), stateAt: stateAt(), ...prev, errors: [...errors, ...ghErrors] }); return null; }
  const readPrs = () => withGh ? syncPrs(S, (ghErrors = [])) : Promise.resolve(prev.prs);
  if (S.runtime === "claude-app") {
    const prs = await readPrs();
    const { workers, vera } = syncAppWorkers(S, errors);
    prev = { workers, prs, discovered: {}, hub: appPending(S, vera) };
    writeLive({ at: new Date().toISOString(), stateAt: stateAt(), cycleMs: Date.now() - started, ...prev, errors: [...errors, ...ghErrors] });
    return S;
  }
  const ids = new Set(arr(S.lanes).flatMap(l => arr(l.items)).map(i => i.id));
  const soft = (what, p) => p.catch(e => { errors.push(errLine(what, e)); return null; });
  const runArgs = S.runId ? ["--run", S.runId, "--json"] : null;
  const [ps, workerList, taskList, inbox, prs] = await Promise.all([
    soft("orca worktree ps", run("orca", ["worktree", "ps", "--agent-wait", "--json", "--limit", "200"])),
    runArgs ? soft("orca worker-list", run("orca", ["orchestration", "worker-list", ...runArgs])) : null,
    runArgs ? soft("orca task-list", run("orca", ["orchestration", "task-list", ...runArgs])) : null,
    S.runId ? soft("orca inbox", run("orca", ["orchestration", "inbox", "--terminal", `run:${S.runId}`, "--limit", String(INBOX_LIMIT), "--json", "--full"])) : null,
    readPrs()
  ]);
  const discovered = workerList && taskList ? discover(S, workerList, taskList, ids) : prev.discovered;
  const workers = await syncWorkers(S, ps, discovered, errors);
  const hub = inbox ? pending(S, inbox, workerList, taskList, ids, discovered) : prev.hub;
  prev = { workers: ps ? workers : prev.workers, prs, discovered, hub };
  const focus = myPort ? { focus: { port: Number(myPort), token: TOKEN } } : {}; // once the page server listens (loop mode)
  writeLive({ at: new Date().toISOString(), stateAt: stateAt(), cycleMs: Date.now() - started, ...prev, ...focus, errors: [...errors, ...ghErrors] });
  return S;
}

function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }
// Is the process sync.pid names a sync? After a reboot the pid may belong to another program, and the sync would never start.
// Without a ps to ask (or when it fails), a live pid counts as the sync, as before.
function isSync(pid) {
  if (!alive(pid)) return false;
  let cmd;
  try { cmd = execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000 }); }
  catch { return true; }
  // This hub's own copy, or one started with a relative path. Another hub's sync (an absolute path to another folder) is not this one.
  return cmd.includes(path.join(HUB, "sync.cjs")) || /(^|\s)(\.\/)?sync\.cjs(\s|$)/.test(cmd);
}
const ownsPid = () => { try { return fs.readFileSync(PID, "utf8").trim() === String(process.pid); } catch { return false; } };

// vera-hubs: one open hub folder per line, in the git common dir of the hub's hubWorktree. scripts/compacted.cjs (the
// plugin's compaction hook) reads it to find the hub of the session's folder. Only the loop keeps it: every cycle it checks
// that the line is still there (another hub's rewrite at the same moment, or a removed file, can drop it) and puts it back.
function registryOf(worktree) {
  const out = execFileSync("git", ["-C", worktree, "rev-parse", "--git-common-dir"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (!out) throw new Error("git printed no common dir");
  return path.join(path.resolve(worktree, out), "vera-hubs");
}
// Is the hub folder closed? A state.js that cannot be read is not: its line stays.
function closedHub(dir) {
  try {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(dir, "state.js"), "utf8"), ctx, { timeout: 1000, microtaskMode: "afterEvaluate" });
    return !!ctx.window.HUB_STATE && ctx.window.HUB_STATE.closed === true;
  } catch { return false; }
}
// Rewrites the list with this hub folder in it or out of it, dropping folders that no longer hold a state.js or are closed.
function keepRegistry(file, add) {
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const keep = [...new Set(lines.map(l => l.trim()).filter(l => l && l !== HUB && fs.existsSync(path.join(l, "state.js")) && !closedHub(l)))];
  if (add) keep.push(HUB);
  if (!keep.length) { fs.rmSync(file, { force: true }); return; }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, keep.join("\n") + "\n");
  fs.renameSync(tmp, file);
}
const registered = new Map(); // hubWorktree → its vera-hubs file, or null when git could not name it (asked once per hubWorktree)
const listed = file => { try { return fs.readFileSync(file, "utf8").split("\n").some(l => l.trim() === HUB); } catch { return false; } };
function register(S) {
  const wt = S.hubWorktree;
  if (typeof wt !== "string" || !wt) return; // no hubWorktree (claude-app, or before references/start.md step 5): nothing to register
  if (registered.has(wt)) { // later cycles: one read, and a silent rewrite only when the line went missing
    const file = registered.get(wt);
    if (file && !listed(file)) { try { keepRegistry(file, true); } catch {} }
    return;
  }
  registered.set(wt, null);
  try { const file = registryOf(wt); registered.set(wt, file); keepRegistry(file, true); }
  catch (e) { console.error(new Date().toISOString(), "vera-hubs:", oneLine(e.stderr || e.message, 120)); }
}
function unregister(S) {
  const files = new Set([...registered.values()].filter(Boolean));
  try { if (typeof S.hubWorktree === "string" && S.hubWorktree) files.add(registryOf(S.hubWorktree)); } catch {}
  for (const file of files) { try { keepRegistry(file, false); } catch {} }
}

if (require.main !== module) {
  module.exports = { notes, pending, discover, parseVera, appPending, transcriptOf, readTranscript, replyState }; // loaded by tests: export the pure functions, start nothing
} else if (process.argv.includes("--wait-reply")) {
  const a = process.argv, at = a.indexOf("--wait-reply"), f = a.indexOf("--from");
  waitForReply(a[at + 1], a.includes("--now"), f > 0 ? Number(a[f + 1]) || 0 : 0);
} else if (process.argv.includes("--wait")) {
  waitForWorkers(process.argv.includes("--now"));
} else if (process.argv.includes("--once")) {
  syncOnce(true).then(() => process.exit(0));
} else if (process.argv.includes("--stop")) {
  // Stops this hub's running sync. A bare kill of the pid in sync.pid could end another program that got the pid after a reboot.
  const other = fs.existsSync(PID) ? Number(fs.readFileSync(PID, "utf8").trim()) : 0;
  if (other && isSync(other)) { process.kill(other, "SIGTERM"); console.log(`stopped sync (pid ${other})`); }
  else console.log("no sync running");
} else {
  const other = fs.existsSync(PID) ? Number(fs.readFileSync(PID, "utf8").trim()) : 0;
  if (other && other !== process.pid && isSync(other)) {
    console.log(`sync already running (pid ${other})`);
    process.exit(0);
  }
  fs.writeFileSync(PID, String(process.pid));
  const stop = () => { try { if (ownsPid()) { fs.unlinkSync(PID); fs.rmSync(PORT, { force: true }); } } catch {} process.exit(0); };
  let missing = 0;
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  // One cycle at a time: the next starts CYCLE_MS after this one started, or right away when it ran longer.
  const loop = async () => {
    const t = Date.now();
    if (!ownsPid()) { // another sync started at the same moment and wrote sync.pid last: it runs, this one leaves
      try { if (myPort && fs.readFileSync(PORT, "utf8").trim() === myPort) fs.rmSync(PORT, { force: true }); } catch {} // only its own port
      process.exit(0);
    }
    // The hub folder was removed. One cycle without state.js is the hub rewriting it, so wait a few before leaving.
    missing = fs.existsSync(STATE) ? 0 : missing + 1;
    if (missing >= MISSING_CYCLES) stop();
    let S = null;
    try { S = await syncOnce(cycle++ % GH_EVERY === 0); } catch (e) { console.error(new Date().toISOString(), e); }
    if (S && S.closed) { unregister(S); stop(); } // the hub set closed: true after the final sweep
    if (S) register(S);
    if (S && !serving) { serving = true; serve(); } // once state.js reads: the pages on the Claude app, "Open session" on Orca
    setTimeout(loop, Math.max(0, CYCLE_MS - (Date.now() - t)));
  };
  loop();
}
