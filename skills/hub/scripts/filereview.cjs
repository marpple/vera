"use strict";
// What specreview.cjs and approval.cjs share: one file of the hub folder shown in Plannotator, round after round, for the
// developer to approve or annotate, and their decision read back. Required by those two, never run by the hub. Their
// headers say what each command prints. Plannotator is optional, and this installs nothing.
//   file: the file shown; dir: where its rounds are kept (r<n>.json the decision, r<n>.log, open.json while a page is open,
//   with the hash of the text it shows); what: the review's name in a sentence; inChat: what the hub does without a page;
//   sameText: a decision counts once: a file rewritten since it was first read asks for a new round.
// An approval counts only for the text the page opened with, which r<n>.md keeps. The first read of a decision compares the
// two and keeps the file's hash in r<n>.read, so a later read says the same whatever the hub wrote into the file since.
// drop sets the last round's decision aside: the developer took it back in the chat, and no later read may give it again.
// start, read, stop, and drop resolve { out, code }; start adds opened, { round, pid }, when it opened a new page.
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const pn = require("./plannotator.cjs");

const real = f => { try { return fs.realpathSync(f); } catch { return f; } };

module.exports = ({ hub, file, dir, what, inChat, waitMs, graceMs, sameText = false }) => {
  const openFile = path.join(dir, "open.json");
  const result = n => path.join(dir, `r${n}.json`);
  const logOf = n => path.join(dir, `r${n}.log`);
  const readyOf = n => path.join(dir, `r${n}.ready`);
  const shownOf = n => path.join(dir, `r${n}.md`);
  const readOf = n => path.join(dir, `r${n}.read`);
  const hashOf = f => { try { return crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex"); } catch { return null; } };
  const fileHash = () => hashOf(file);
  // The hash the file had when round n's decision was first read; the first call records it.
  const readHash = n => { try { fs.writeFileSync(readOf(n), String(fileHash()), { flag: "wx" }); } catch { /* read before */ } return fs.readFileSync(readOf(n), "utf8"); };

  function readOpen() {
    try {
      const o = JSON.parse(fs.readFileSync(openFile, "utf8"));
      return Number.isInteger(o.pid) && Number.isInteger(o.round) ? o : null;
    } catch { return null; }
  }

  function decisionOf(n) {
    try {
      const d = JSON.parse(fs.readFileSync(result(n), "utf8"));
      return d && ["approved", "annotated", "dismissed"].includes(d.decision) ? d : null;
    } catch { return null; }
  }

  // A decision the developer made in the page. The page's own Close, and the exit this script asks for, record a plain
  // "dismissed": after this script ends a page, only an approval, notes, or a closed tab came from the developer.
  const theirs = d => d && !(d.decision === "dismissed" && !d.closedBy);

  // Does the page at url show this file? Plannotator's annotate page names its file at /api/plan.
  async function pageShowsFile(url) {
    const r = url ? await pn.ask(url, "/api/plan", "GET") : null;
    if (!r) return null; // it does not answer
    if (r.status !== 200) return false;
    try { return real(JSON.parse(r.body).filePath) === real(file); } catch { return false; }
  }

  // An open round as plannotator.cjs knows it: its command line names this round's result file.
  const session = o => ({ pid: o.pid, mark: result(o.round), url: o.url, shows: () => pageShowsFile(o.url) });
  const isOpen = o => pn.isOpen(session(o));
  const end = o => pn.end(session(o));
  const unsure = async o => await pn.whose(session(o)) === "unsure"; // still there, and not to be seen from here
  const voided = n => { try { return sameText && fs.readFileSync(readOf(n), "utf8") === "void"; } catch { return false; } };

  function nextRound() {
    let n = 0;
    try {
      for (const f of fs.readdirSync(dir)) {
        const m = f.match(/^r(\d+)\.(?:json|log|ready)$/);
        if (m) n = Math.max(n, Number(m[1]));
      }
    } catch { /* no folder yet */ }
    return n + 1;
  }

  // What the developer wrote in the page, whatever became of the decision.
  function feedbackOf(n) {
    const d = decisionOf(n), words = d && typeof d.feedback === "string" ? d.feedback.trim() : "";
    return words ? ["feedback:", words] : [];
  }

  const decidedLine = n => ({ out: `decided: round ${n} has a decision; run read`, code: 0 });

  async function start(title) {
    const bin = pn.find();
    if (!bin) return { out: `skipped: plannotator is not installed; ${inChat}`, code: 0 };

    const open = readOpen();
    if (open) {
      if (decisionOf(open.round)) return decidedLine(open.round);
      if (await isOpen(open)) {
        if (open.spec === fileHash()) return { out: `open: ${open.url} (round ${open.round})`, code: 0 };
        // the file changed since this page opened: end it and show the new text in the next round
        const ended = await end(open);
        if (theirs(decisionOf(open.round))) return decidedLine(open.round);
        if (!ended) return { out: `failed: round ${open.round}'s page shows an older ${path.basename(file)} and did not end when asked; it ends 30 s after its tab is closed`, code: 1 };
      }
      if (await unsure(open)) return { out: `failed: round ${open.round}'s page may still be open, but this command cannot reach it: run it again outside the sandbox`, code: 1 };
      fs.rmSync(openFile, { force: true }); // its session ended without a decision, a reboot for one
    }

    fs.mkdirSync(dir, { recursive: true });
    const n = nextRound();
    const text = fs.readFileSync(file), hash = crypto.createHash("sha1").update(text).digest("hex");
    const args = ["annotate", file, "--gate", "--json", ...(title ? ["--title", title] : []), "--result-file", result(n)];
    fs.writeFileSync(shownOf(n), text); // before the page: an approval of a round with no copy could not be compared
    const log = fs.openSync(logOf(n), "a");
    let child;
    try {
      child = spawn(bin, args, {
        cwd: hub, detached: true, stdio: ["ignore", log, log],
        // the hub opens the page itself, in a tab the developer sees
        env: { ...process.env, PLANNOTATOR_BROWSER: "none", PLANNOTATOR_READY_FILE: readyOf(n) },
      });
    } catch (e) {
      return { out: `failed: plannotator did not start: ${e.message}`, code: 1 };
    } finally {
      fs.closeSync(log);
    }
    const { url, why } = await pn.opened(child, readyOf(n), logOf(n), waitMs);
    if (!url) return { out: `failed: ${why}`, code: 1 };
    fs.writeFileSync(openFile, JSON.stringify({ pid: child.pid, round: n, url, spec: hash }) + "\n");
    return { out: `open: ${url} (round ${n})`, code: 0, opened: { round: n, pid: child.pid } };
  }

  async function read() {
    const open = readOpen();
    const n = open ? open.round : nextRound() - 1;
    if (n < 1) return { out: `decision: none: no ${what} was started in ${hub}`, code: 0 };
    // Before anything else: a round set aside gives no decision, whether its page left one or not.
    if (voided(n)) return { out: [`decision: none (round ${n}): it was set aside for what the developer said in the chat: run start once they are ready for it`, ...feedbackOf(n)].join("\n"), code: 0 };
    let decided = decisionOf(n);
    // Plannotator writes the result file 1.5 s after the developer decides, and only just before it exits, so a page
    // that is still open, or one that has just ended, may hold a decision on its way: wait for it, a little past the
    // session's end.
    if (!decided && open) {
      const until = Date.now() + graceMs;
      let endedAt = null;
      while (!decided && Date.now() < until) {
        if (endedAt === null && !await isOpen(open)) endedAt = Date.now();
        if (endedAt !== null && Date.now() - endedAt > 1000) break;
        await pn.sleep(100);
        decided = decisionOf(n);
      }
    }
    if (decided) {
      if (open) { await end(open); fs.rmSync(openFile, { force: true }); }
      const first = readHash(n);
      if (sameText && first !== String(fileHash())) {
        return { out: `decision: none (round ${n}): its decision was read before, and ${path.basename(file)} holds another text since: run start to show that one`, code: 0 };
      }
      const how = decided.closedBy === "tab" ? ", the page was closed" : "";
      // Only a page that a version before the copies opened has none: without sameText its approval stands, as it did there.
      const shown = hashOf(shownOf(n)), same = shown ? shown === first : !sameText;
      const lines = [decided.decision === "approved" && !same
        ? `decision: changed (round ${n}): ${path.basename(file)} is not the text the page opened with (${shownOf(n)}), so nothing is approved`
        : `decision: ${decided.decision} (round ${n}${how})`];
      return { out: [...lines, ...feedbackOf(n)].join("\n"), code: 0 };
    }
    // A page still open is left open: the developer may be writing notes in it. stop ends it.
    if (open && await isOpen(open)) return { out: `decision: pending (round ${n}): the page is still open, with no decision yet`, code: 0 };
    if (open && await unsure(open)) return { out: `decision: pending (round ${n}): the page's process still runs, but this command cannot reach it: run it again outside the sandbox`, code: 0 };
    fs.rmSync(openFile, { force: true });
    return { out: `decision: none (round ${n}): the session ended without a decision. Its log ends: ${pn.tail(logOf(n))}`, code: 0 };
  }

  async function stop() {
    const open = readOpen();
    if (!open) return { out: `nothing open: no ${what} page is open`, code: 0 };
    // A decision that came first, or that arrives while the page is asked to end, is kept for read.
    if (decisionOf(open.round)) return decidedLine(open.round);
    const ended = await end(open);
    if (theirs(decisionOf(open.round))) return decidedLine(open.round);
    if (!ended && await unsure(open)) return { out: `still open: round ${open.round}'s process runs, but this command cannot reach it: run it again outside the sandbox`, code: 0 };
    const still = !ended && await isOpen(open);
    fs.rmSync(openFile, { force: true });
    if (ended) return { out: `stopped: round ${open.round}`, code: 0 };
    if (still) return { out: `nothing open: round ${open.round} is still open and did not end when asked; it ends 30 s after its tab is closed`, code: 0 };
    return { out: `nothing open: round ${open.round} had already ended`, code: 0 };
  }

  // r<n>.read then holds no hash of any text, so read answers none for this round. A round whose page never gave a
  // decision is ended the same way: the chat has answered it.
  async function drop() {
    const open = readOpen(), n = open ? open.round : nextRound() - 1;
    if (n < 1) return { out: `nothing to void: no ${what} was started in ${hub}`, code: 0 };
    fs.writeFileSync(readOf(n), "void");
    const left = open && !await end(open) && (await isOpen(open) || await unsure(open));
    fs.rmSync(openFile, { force: true });
    return { out: [`voided: round ${n}: read gives no decision until start shows the text again${left ? "; its page did not end: ask the developer to close that tab, since Approve in it does nothing now" : ""}`, ...feedbackOf(n)].join("\n"), code: 0 };
  }

  return { start, read, stop, drop, readOpen, decisionOf, theirs, logOf };
};
