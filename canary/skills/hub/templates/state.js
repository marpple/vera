/* Hub dashboard state. The hub edits ONLY this file; dashboard.html re-reads it every 5 s, and sync.cjs reads it
   to know which workers and PRs to watch (it writes their live activity and CI to live.js, never here).
   After each edit run `node <this skill's folder>/scripts/statecheck.cjs <hub>` (SKILL.md, "Checking state.js"): a syntax
   error makes the page keep its last good screen with a warning, and a pass is saved as state.good.js.
   The renderer ignores fields it does not know, so hub bookkeeping can live here too.
   On a resume and after a compaction, scripts/archive.cjs moves history to archive.js: a merged item keeps only id, title,
   status, phases, pr, repo, and after here, and the answered decisions about merged items and their done worker rows leave
   this file. The page draws both. Never edit archive.js: set a field on the stub here to change it (references/dashboard.md).
   Keep notes in fields, not in comments: archive.cjs writes this file again and keeps only this leading comment. */
window.HUB_STATE = {
  title: "Notification settings",
  owner: "Alex",
  updatedAt: "2026-11-09 14:20",   // local time read from the clock in the command that writes this file, or in one right before the edit that writes it; never a guess (references/dashboard.md, Sentences, rule 7)
  baseSha: "a1b2c3d",
  workerCap: 2,
  workerCapBy: "machine",    // who set workerCap: "machine" (scripts/ceiling.cjs; scripts/startcheck.cjs then also holds a start that the machine does not carry at that moment) or "developer" (a number they named: the machine holds no start). In a state.js from an older version it is absent, and the machine holds none either
  planLimit: 15,             // how many PR items may pass through this hub: startcheck.cjs holds the start that would be one more. It moves only with a CUT-<k> decision (references/staging.md, "Stage review")
  flowSummary: "Base lane → UI lane",   // optional: shown after the Work flow heading
  // project, stage, stages, stageOrder: only in a stage hub (references/staging.md): the project's name, this stage's number, how many stages there are, and their numbers in the order they run, such as [1, 4, 2, 3]. The header shows them.
  repo: "acme/app",          // GitHub owner/name: sync.cjs runs `gh pr view --repo` with it
  // ghUser: only when the repo belongs to another account than gh's active one: that account's login, never a token. sync.cjs and mergecheck.cjs ask GitHub as it (references/start.md, "Another gh account").
  baseBranch: "main",        // the branch this hub's pull requests merge into (references/start.md, "The base branch"); absent or no text = "main"
  runId: "run_xxxxxxxx",     // bookkeeping for resume
  hubWorktree: "",           // the parent workspace in Orca's sidebar, the hub's own or the repo's main one ("" until references/start.md step 5): workers are its children
  hubWorktreeOldName: "",    // the parent's display name before the hub renamed it ("" when the hub renamed nothing): restored at close
  hubWorktreeOldNameMode: "", // the parent's displayNameMode before the rename ("" when the hub renamed nothing)
  lastMsgId: "",             // id of the last Orca message handled: resume handles the inbox messages after it
  runtime: "orca",           // "orca" | "claude-app" (SKILL.md, "Runtime"); absent = "orca". The next three are claude-app only:
  hubSession: "",            // the hub's Claude app session id; workers write their VERA messages into their own transcripts (references/claude-app.md)
  hubOldTitle: "",           // the hub session's title before the hub renamed it: restored at close
  lastMsgAt: "",             // ISO time of the newest worker message handled: sync.cjs marks later ones as not handled yet
  v: 2,                      // layout version: review before walkthrough. A state.js without it is upgraded first (references/upgrade.md)
  protocolFrom: "",          // what scripts/protocolhash.cjs printed when protocol.md was written (references/start.md step 5): a resume writes it again when this changes
  // skill: "/Users/alex/.vera/skills/<plugin>/0.1.0/hub": the copy of this skill that this hub runs from, only when owncopy.cjs printed one (references/own-copy.md). A copy that no open hub names is deleted.
  hashForm: 2,               // the form of reviewedDiff and walkDiff: 2 = templates/diffhash.cjs with the neighbouring lines. A state.js without it holds older hashes: a resume converts them (references/upgrade.md, "From hashes in the old form")
  autonomy: "low",          // "very-low" | "low" | "medium" | "high": what the hub leaves to the developer (SKILL.md); absent or unknown = "low"
  approvals: "",             // "plannotator" | "chat": where the developer approves the spec, the plan, walkthroughs, and merges (references/approvals.md); "" or absent = not asked yet
  lang: "en",                // "ko" or "en": the page's own labels; the hub's sentences follow SKILL.md, "Language"
  // lookAgain: { at: "2026-11-09 17:40", why: "CI of N1's PR" }: only while you wait for something that sends you no message. On Orca sync.cjs wakes you at that local time, once (SKILL.md, "Loop"); remove it when you have looked.
  // closing: { left: 3 }: only at the close, once closing.html is there: how many decisions wait on it for the developer. The hub stays open while it is above 0 (references/cleanup.md, "A hub that waits"). After the answer, beside it: then, session, line, why (references/dashboard.md, "The close in state.js").
  closed: false,             // true after the final sweep: sync.cjs exits, the page shows the run as finished
  // Every sentence in this file is read by the developer: write it by references/dashboard.md.
  // ask: one sentence saying which of the developer's to-dos comes first and why. Empty with no to-do or only one:
  //   with no ticket in the list the page counts it as one to-do, so never write here that nothing is needed.
  //   The page lists the to-dos under it by itself: open decisions, walkthroughs, merge approvals, prompt waits, blocked items.
  ask: "Approve the merge of N1 first. N2 is stacked on it.",
  // needs: what only a human can do and no status shows (a login, a secret). Each becomes a to-do row. Usually empty:
  //   remove a row once it is done or put off.
  needs: [],   // e.g. [{ text: "Put the staging DB secret into the N3 worker's terminal.", how: "Open N3 in the Orca sidebar." }]
  // summary: at most 3 sentences the developer should know now and the cards do not show. Replace them; do not pile them up.
  summary: [
    "The N1 migration only adds a table, so no deploy order is needed.",
    "N3 and N4 start after N2's PR is open."
  ],
  // refs: the documents this run follows, beyond spec.md and protocol.md (the page links those itself).
  //   href: https, or a path inside the hub folder. At most 6.
  refs: [
    { label: "Repo rules", href: "https://github.com/acme/app/blob/main/AGENTS.md" },
    { label: "Notification plan", href: "https://github.com/acme/app/blob/main/docs/notify.md" }
  ],
  workers: [
    // tone: active (item work up to its worker_done, counts toward workerCap) | support (PR open after worker_done: waits for merge,
    //       or is reopened for a rebase or review fixes; does not count) | done (cleaned up; keep the row: archive.cjs moves
    //       it to archive.js later, and the final sweep reads its path in either file)
    { lane: "Base", item: "N2", worktree: "app-notify-n2-rules", state: "Writing the code", tone: "active",
      dispatch: "ctx_xxxxxxxx", path: "/Users/me/orca/workspaces/app/app-notify-n2-rules" },  // dispatch, path: sync.cjs and cleanup use them (claude-app: session in place of dispatch)
    // model, effort, capped (bookkeeping, not rendered): what the hub started this worker with, after any cap (references/worker-model.md)
    { lane: "Base", item: "N1", worktree: "app-notify-n1-table", state: "Waiting for merge OK", tone: "support",
      dispatch: "ctx_yyyyyyyy", path: "/Users/me/orca/workspaces/app/app-notify-n1-table" }
  ],
  lanes: [
    // A lane is a dependency chain: the page draws an arrow from each item to the next.
    // countsAsPr: true for lanes whose items are the owner's PRs (the headline, the stage track and the checkpoint table count only these).
    { name: "Earlier (another owner, merged)", countsAsPr: false, items: [
      { id: "P30", title: "Tidy the user settings table", status: "merged", phases: 8, pr: 30, prUrl: "https://github.com/acme/app/pull/30" }
    ]},
    { name: "Base lane", countsAsPr: true, items: [
      // id: ASCII letters, digits, - and _ only. title: the one-sentence outcome from the plan.
      // status: todo (waiting, normal) | active (worker coding, fixing review findings, or opening the PR)
      //         | review (independent review running) | walk (walkthrough waiting for the developer)
      //         | pr (PR open, CI running) | ready (CI green, or none runs, on the reviewed and approved code: on baseBranch it waits for merge approval)
      //         | merged | blocked (something stops the work)
      // phases: checkpoints reached, 0-8 (red, green, verified, reviewed, walkthrough approved, pr-open, ci-green, merged)
      // done: what this PR does so far, one sentence (from the worker's SUMMARY line; at the merge, what the PR delivered).
      // pr: false: a job without a pull request (references/splitting.md, "Writing the plan into state.js"). It counts as none. An example:
      //   { id: "R1", title: "Read the whole feature against the spec", status: "todo", phases: 0, pr: false, after: ["N4"], ext: "Starts once N4 is merged" }
      // pr, prUrl (https only, rendered as a link), risk (a list of short words, also for one), mergeSha (on a merged card): rendered. base: not shown; an item on baseBranch waits for merge approval. ext: one short sentence on why the item is where it is.
      // after: ids of items in other lanes that must finish first (rendered as links to their cards).
      // waiting: set while the item's worker waits on the hub or the developer ("Decision: <short question>");
      //   rendered as a pill, and the page then does not mark the worker as stopped. Remove it when answered.
      // walkthrough: the latest walkthrough round, "<id>-w<n>". The card and the checkpoint row link to it in every status.
      // walkApproved: the round the developer approved. A later `walkthrough` renders "Changed after OK" until the merge.
      // hold: the developer's words when they asked to wait with the item ("until the demo on Friday"); say it in `ext` too. While it is
      //   set the hub merges nothing of the item and sends its worker nothing that goes on. Remove it when they lift the hold.
      // walkPending / reviewPending: true for an upgraded hub's item that passed that checkpoint's place without it
      //   (rendered: the box late, no merge approval).
      // mergeApproved: the `reviewedDiff` the developer approved the merge of, set before the merge runs. While the two are
      //   equal the page shows that the hub carries on, not a merge approval. Remove it when you ask again or they take it back.
      // repo: only when the item's PR lives in another repo than the hub's (sync.cjs looks it up there).
      // mergeAsked: the `head` your merge approval message was about, written in the edit that goes with that message. The Merge button does not wait
      //   for it: it tells you, after a compaction too, whether a click on the button came after your message.
      // Bookkeeping (not rendered): askId (id of the worker's pending ask or question: reply --id), reply (the text of an answer you are about to send there, until it went out), reviewRound, reviewHead (head sent
      //   to the reviewer), reviewedDiff (changed-lines hash the reviewer passed), walkDiff (changed-lines hash the developer approved),
      //   overruled (["finding — why"]), pendingRebase (a rebase command kept back by a review, a walkthrough, or a `hold`: merging.md, "A held rebase"), branch, head.
      { id: "N1", title: "Add the notification settings table", status: "ready", phases: 7, done: "The table that stores each user's night notification choice is added and 4 tests pass.", base: "main", risk: ["migration"],
        branch: "feat/notify-n1-table", pr: 41, prUrl: "https://github.com/acme/app/pull/41", head: "d4e5f6a",
        reviewRound: 1, reviewHead: "d4e5f6a", reviewedDiff: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c", walkDiff: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c", ext: "The hub merges it when you approve",
        walkthrough: "N1-w1", walkApproved: "N1-w1" },
      { id: "N2", title: "Build the notification rules as a service", status: "active", phases: 2, done: "The function that decides night hours is written and 6 tests pass.", base: "feat/notify-n1-table",
        branch: "feat/notify-n2-rules", waiting: "Decision: night notification default", ext: "Stacked on N1" },
      { id: "N3", title: "Expose the notification settings API", status: "todo", phases: 0, ext: "Starts once N2's PR is open" }
    ]},
    { name: "UI lane", countsAsPr: true, items: [
      { id: "N4", title: "Add the notification settings screen", status: "todo", phases: 0, after: ["N3"], ext: "Starts once N3 is merged" }
    ]}
  ],
  decisions: [
    // status: open (the developer must answer: shown in the to-do list on top) | watching (the hub is checking) | answered
    // id: the spec.md handle. text: the question as you would ask a colleague, then what depends on it.
    // options (2-4) and recommend (one of them): rendered under an open decision. items: ids waiting for the answer.
    // from: the id of the decision this one follows from, when that one's answer opened this question: the talk under its ticket
    //   goes on from the talk under that one (references/dashboard.md, "What you know about a decision"). Leave it out otherwise.
    // unit: only on a CODE-<item id>, the number of the change it asks about (references/code-review.md); without it the row has no button.
    // answer: the developer's choice, once answered. by: "hub" marks one the hub decided alone (listed apart), e.g.
    // { id: "P3", by: "hub", status: "answered", text: "Should the notification text be short?", answer: "Keep it short" }
    // CUT-<k>: a stage review's conclusion (references/staging.md, "Stage review"), with verdict ("base" | "keep" | "move" | "insert"), count, limit,
    //   and for a move or a new stage, to and moved. An answered one keeps items: []. planLimit changes only in the edit that writes one.
    //   seen: true on one with by: "hub", once its sentence left `summary` ("What you decided alone"): the page then has no button under it.
    // STAGE-REVIEW: { id: "STAGE-REVIEW", status: "watching", cut: "CUT-<k>", text: "<what you review>" } while a stage review is under way: cut is the id
    //   its record takes. Remove it when the review is done.
    { id: "Q1", status: "open", text: "Should notifications be off by default from 10 pm to 8 am? N2's default and N4's help text follow this answer.",
      options: ["Off by default", "On by default"], recommend: "Off by default", items: ["N2", "N4"] },
    { id: "P2", status: "answered", text: "Who merges?", answer: "The hub merges once the developer approves" }
  ],
  // Newest first. The page shows the first 5 and folds the rest. On a resume and after a compaction, scripts/trimlog.cjs moves the lines after the 30th to log.md.
  log: [
    "14:20 · CI passed on N1 (#41), so I asked for the merge approval",
    "14:05 · N2 saw its 6 tests fail and started the code",
    "13:55 · The developer approved the N1 walkthrough, and PR #41 is open",
    "13:40 · N1 passed round 1 of the independent review, and I explained its walkthrough",
    "13:30 · Started the workers for N1 and N2"
  ]
};
