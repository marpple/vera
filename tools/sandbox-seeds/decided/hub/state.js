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
  "title": "The notes ringgits command",
  "owner": "devmarpple",
  "updatedAt": "2026-12-29 16:07",
  "baseSha": "8058318",
  "workerCap": 4,
  "planLimit": 15,
  "flowSummary": "One pull request",
  "repo": "marpple/vera-sandbox",
  "baseBranch": "main",
  "runId": "run_1c36fb0ab554",
  "hubWorktree": "/home/dev/orca/workspaces/vera-sandbox/hub-ringgits",
  "hubWorktreeOldName": "hub-ringgits",
  "hubWorktreeOldNameMode": "fixed",
  "lastMsgId": "",
  "runtime": "orca",
  "hubSession": "",
  "hubOldTitle": "",
  "lastMsgAt": "",
  "v": 2,
  "protocolFrom": "1b9fc2e898bdd4f447d1fcbb2c923bbb9ee79cd0",
  "hashForm": 2,
  "autonomy": "low",
  "approvals": "chat",
  "lang": "en",
  "closed": false,
  "ask": "",
  "needs": [],
  "summary": [
    "The work plan comes to this dashboard next.",
    "No code starts before you approve the plan."
  ],
  "refs": [
    {
      "label": "Repo rules",
      "href": "https://github.com/marpple/vera-sandbox/blob/main/AGENTS.md"
    },
    {
      "label": "README",
      "href": "https://github.com/marpple/vera-sandbox/blob/main/README.md"
    },
    {
      "label": "The cedis command, the model",
      "href": "https://github.com/marpple/vera-sandbox/blob/main/src/commands/cedis.js"
    }
  ],
  "workers": [],
  "lanes": [
    {
      "name": "Command",
      "countsAsPr": true,
      "items": [
        {
          "id": "N1",
          "title": "notes ringgits prints the number of RM in the notes that are not archived",
          "status": "todo",
          "phases": 0,
          "base": "main",
          "ext": "Starts once the work plan is approved"
        }
      ]
    }
  ],
  "decisions": [
    {
      "id": "S1",
      "status": "answered",
      "text": "It is one small pull request: run it as a hub?",
      "answer": "It is one small pull request, and I want it run as a hub",
      "items": []
    },
    {
      "id": "S2",
      "status": "answered",
      "text": "In which session does the hub run?",
      "answer": "In this session. It is not handed over to a new tab",
      "items": []
    },
    {
      "id": "S3",
      "status": "answered",
      "text": "Where are questions and approvals taken?",
      "answer": "On the tickets of the dashboard. The chat's question menu and Plannotator are not used",
      "items": []
    },
    {
      "id": "S5",
      "status": "answered",
      "text": "On which model and effort do workers and reviewers run?",
      "answer": "Haiku, low effort",
      "items": []
    },
    {
      "id": "S6",
      "status": "answered",
      "text": "What is the autonomy level?",
      "answer": "low",
      "items": []
    },
    {
      "id": "Q1",
      "status": "answered",
      "text": "Does notes ringgits count archived notes too? The number N1 prints follows this answer.",
      "options": [
        "Archived notes are left out (as cedis does)",
        "Archived notes are counted too (as manats does)"
      ],
      "recommend": "Archived notes are left out (as cedis does)",
      "items": [
        "N1"
      ],
      "answer": "Archived notes are left out (as cedis does)"
    }
  ],
  "log": [
    "16:07 · The answer from the dashboard: archived notes are left out (Q1)",
    "16:05 · Read the repo and the cedis command and opened the question Q1"
  ]
};
