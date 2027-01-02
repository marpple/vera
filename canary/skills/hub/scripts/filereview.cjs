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
//   script, key: what starts the keeper of a page, `node <script> watch <hub> <key> <round> <run>` (pagewatch.cjs).
// start, read, stop, and drop resolve { out, code }.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const pages = require("./pagewatch.cjs");
const pn = require("./plannotator.cjs");

const real = f => { try { return fs.realpathSync(f); } catch { return f; } };

module.exports = ({ hub, file, dir, what, inChat, waitMs, graceMs, script, key = "-", sameText = false }) => {
  const openFile = path.join(dir, "open.json");
  const result = n => path.join(dir, `r${n}.json`);
  const logOf = n => path.join(dir, `r${n}.log`);
  const shownOf = n => path.join(dir, `r${n}.md`);
  const readOf = n => path.join(dir, `r${n}.read`);
  const watchOf = n => path.join(dir, `r${n}.watch`);
  const hashOf = f => { try { return crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex"); } catch { return null; } };
  const fileHash = () => hashOf(file);
  // The hash the file had when round n's decision was first read; the first call records it.
  const readHash = n => { try { fs.writeFileSync(readOf(n), String(fileHash()), { flag: "wx" }); } catch { /* read before */ } return fs.readFileSync(readOf(n), "utf8"); };

  // open.json is there before the page is. Until start adds what the keeper says of it, and for good when start was ended before, that stands in the keeper's own file, in a moment.
  async function readOpen() {
    const o = pages.json(openFile);
    if (!o || !Number.isInteger(o.round)) return null;
    return Number.isInteger(o.pid) || !fs.existsSync(watchOf(o.round)) ? o : { ...o, ...await pages.opened(watchOf(o.round), waitMs) };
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
  const session = o => ({ pid: o.pid, born: o.born, mark: result(o.round), url: o.url, shows: () => pageShowsFile(o.url) });
  const isOpen = o => pn.isOpen(session(o));
  const end = o => pn.end(session(o));
  const unsure = async o => ["unsure", "doubt"].includes(await pn.whose(session(o))); // still there, and not to be seen from here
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

  async function start(title, run) {
    await pages.again(hub);
    const bin = pn.find();
    if (!bin) return { out: `skipped: plannotator is not installed; ${inChat}`, code: 0 };

    const open = await readOpen();
    if (open) {
      if (decisionOf(open.round)) return decidedLine(open.round);
      if (await isOpen(open)) {
        if (fs.existsSync(watchOf(open.round))) pages.own(watchOf(open.round)); // the page is this session's from now on
        if (open.spec === fileHash()) return { out: `open: ${open.url} (round ${open.round})`, code: 0 };
        // the file changed since this page opened: end it and show the new text in the next round
        const ended = await end(open);
        if (theirs(decisionOf(open.round))) return decidedLine(open.round);
        if (!ended) return { out: `failed: round ${open.round}'s page shows an older ${path.basename(file)} and did not end when asked: ask the developer to close ${open.url}; it ends 30 s after that`, code: 1 };
      }
      if (await unsure(open)) return { out: `failed: round ${open.round}'s page may still be open, but ${await pn.unseen(session(open))}`, code: 1 };
      fs.rmSync(openFile, { force: true }); // its session ended without a decision, a reboot for one
    }

    fs.mkdirSync(dir, { recursive: true });
    const n = nextRound();
    const text = fs.readFileSync(file), hash = crypto.createHash("sha1").update(text).digest("hex");
    const args = ["annotate", file, "--gate", "--json", ...(title ? ["--title", title] : []), "--result-file", result(n)];
    fs.writeFileSync(shownOf(n), text); // before the page: an approval of a round with no copy could not be compared
    pages.put(openFile, { round: n, spec: hash });
    const page = await pages.opened(watchOf(n), waitMs, pages.begin(watchOf(n), [script, "watch", hub, key, String(n), run || "-"], { bin, args, cwd: hub, mark: result(n) }));
    if (!page.url) { fs.rmSync(openFile, { force: true }); return { out: `failed: ${page.failed}`, code: 1 }; }
    pages.put(openFile, { pid: page.pid, born: page.born, round: n, url: page.url, spec: hash });
    return { out: `open: ${page.url} (round ${n})`, code: 0 };
  }

  // The keeper's run, detached: it starts the page of round n and stays until the developer decides, closes it, or it ends, and ends it once its hub is gone. wake(wanted)
  // then tells the hub. It is not called once the round is no longer the open one: the hub read the decision, or ended the page.
  const watch = ([n, run, launch], wake) => {
    const ours = () => (pages.json(openFile) || {}).round === Number(n);
    return pages.keep({
      hub, file: watchOf(n), argv: [script, "watch", hub, key, n, run], launch: launch && JSON.parse(launch), waitMs, shows: pageShowsFile, mine: ours, decided: () => decisionOf(n),
      done: why => { if (why && ours() && !theirs(decisionOf(n))) fs.rmSync(openFile, { force: true }); }, // a decision that came first is kept for read
      wake: wake && run !== "-" && (async wanted => {
        if (!theirs(decisionOf(n))) await pn.sleep(1000); // a page the hub ended is no longer the open round in a moment
        if (ours()) await wake(run, () => ours() && wanted());
      }),
    });
  };

  async function read() {
    const open = await readOpen();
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
      const ended = !open || await end(open), left = !ended && (ended === null || !await pn.over(session(open))); if (open) fs.rmSync(openFile, { force: true });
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
      return { out: [lines[0] + (left ? `; its page did not end: ask the developer to close ${open.url}` : ""), ...feedbackOf(n)].join("\n"), code: 0 };
    }
    // A page still open is left open: the developer may be writing notes in it. stop ends it.
    if (open && await isOpen(open)) return { out: `decision: pending (round ${n}): the page is still open, with no decision yet`, code: 0 };
    if (open && await unsure(open)) return { out: `decision: pending (round ${n}): the page's process still runs, but ${await pn.unseen(session(open))}`, code: 0 };
    fs.rmSync(openFile, { force: true });
    return { out: `decision: none (round ${n}): the session ended without a decision. Its log ends: ${pn.tail(logOf(n))}`, code: 0 };
  }

  async function stop() {
    const open = await readOpen();
    if (!open) return { out: `nothing open: no ${what} page is open`, code: 0 };
    // A decision that came first, or that arrives while the page is asked to end, is kept for read.
    if (decisionOf(open.round)) return decidedLine(open.round);
    const ended = await end(open);
    if (theirs(decisionOf(open.round))) return decidedLine(open.round);
    if (!ended && await unsure(open)) return { out: `still open: round ${open.round}'s process runs, but ${await pn.unseen(session(open))}`, code: 0 };
    const still = ended === null || !ended && await isOpen(open);
    fs.rmSync(openFile, { force: true });
    if (ended) return { out: `stopped: round ${open.round}`, code: 0 };
    if (still) return { out: `nothing open: round ${open.round} is still open and did not end when asked: ask the developer to close ${open.url}; it ends 30 s after that`, code: 0 };
    return { out: `nothing open: round ${open.round} had already ended`, code: 0 };
  }

  // r<n>.read then holds no hash of any text, so read answers none for this round. A round whose page never gave a
  // decision is ended the same way: the chat has answered it.
  async function drop() {
    const open = await readOpen(), n = open ? open.round : nextRound() - 1;
    if (n < 1) return { out: `nothing to void: no ${what} was started in ${hub}`, code: 0 };
    fs.writeFileSync(readOf(n), "void");
    const ended = !open || await end(open), left = !ended && (ended === null || await isOpen(open) || await unsure(open));
    fs.rmSync(openFile, { force: true });
    return { out: [`voided: round ${n}: read gives no decision until start shows the text again${left ? `; its page did not end: ask the developer to close that tab, ${open.url}, since Approve in it does nothing now` : ""}`, ...feedbackOf(n)].join("\n"), code: 0 };
  }

  return { start, read, stop, drop, watch };
};
