window.HUB_WALK = {
 "item": "N1",
 "round": 1,
 "title": "notes snippets prints how many notes that are not archived mention snippets",
 "owner": "devmarpple",
 "worker": "Worker N1",
 "date": "2026-12-31",
 "head": "670b2d6",
 "base": "main",
 "baseSha": "b4e8c17",
 "branch": "feat/notes-snippets",
 "kind": "behaviour",
 "changes": [],
 "afterApproval": false,
 "purpose": {
  "why": "Someone who keeps notes with the word snippets has no command that counts them, so they must count by hand.",
  "after": "Running notes snippets prints how many current notes have the word snippets; notes snippets --json prints the same count as JSON.",
  "spec": [
   {
    "id": "C1",
    "title": "Prints the count",
    "text": "`notes snippets` prints the number of notes that are not archived and have the word `snippets` in their text."
   },
   {
    "id": "C2",
    "title": "JSON output",
    "text": "`notes snippets --json` prints `{\"count\":N}` on one line."
   },
   {
    "id": "C3",
    "title": "Zero with no notes",
    "text": "With no notes or no notes file it prints 0, and it changes and creates no file."
   },
   {
    "id": "C4",
    "title": "Usage errors",
    "text": "Any other argument exits 2 with one `notes:` line that ends with the usage."
   },
   {
    "id": "C5",
    "title": "Help and README",
    "text": "`notes --help` lists the command, and README.md has one line for it under \"Counting commands\"."
   },
   {
    "id": "P1",
    "title": "Count notes, not words",
    "text": "It counts notes, not words: a note counts once however often it holds the word."
   },
   {
    "id": "P2",
    "title": "Word matching",
    "text": "The word is matched as `src/commands/labels.js` matches its word: the text is split on whitespace, characters that are not letters or digits are stripped from both ends of each piece, and what is left is `snippets` in any letter case. So `#Snippets,` counts; `snippet`, `mysnippets` and `snippets-x` do not."
   },
   {
    "id": "P3",
    "title": "Archived notes left out",
    "text": "Archived notes are left out. Done and pinned notes count."
   },
   {
    "id": "P4",
    "title": "Strict arguments",
    "text": "Any argument other than one `--json` is a usage error (exit 2, `Usage: notes snippets [--json]`), checked before the notes file is read."
   },
   {
    "id": "P5",
    "title": "Read-only",
    "text": "The command is read-only: it never saves the notes file, and prints 0 when there are no notes or no notes file."
   }
  ],
  "notHere": []
 },
 "terms": {
  "P2": {
   "name": "the word rule",
   "means": "A word counts when, after stripping punctuation from both ends, it is snippets in any letter case."
  }
 },
 "map": {
  "layers": [
   "bin",
   "command",
   "shared helpers",
   "storage"
  ],
  "nodes": [
   {
    "id": "bin",
    "label": "command table",
    "layer": "bin",
    "file": "bin/notes.js",
    "state": "changed"
   },
   {
    "id": "cmd",
    "label": "snippets command",
    "layer": "command",
    "file": "src/commands/snippets.js",
    "state": "new"
   },
   {
    "id": "count",
    "label": "count flag and count helper",
    "layer": "shared helpers",
    "file": "src/countflag.js",
    "state": "existing"
   },
   {
    "id": "store",
    "label": "notes file store",
    "layer": "storage",
    "file": "src/store.js",
    "state": "existing"
   }
  ],
  "links": [
   {
    "from": "bin",
    "to": "cmd",
    "label": "dispatches the snippets name"
   },
   {
    "from": "cmd",
    "to": "count",
    "label": "checks --json and prints the count"
   },
   {
    "from": "cmd",
    "to": "store",
    "label": "loads the notes, never saves"
   }
  ]
 },
 "flow": [
  {
   "title": "The command reads its arguments and checks them first.",
   "file": "src/commands/snippets.js",
   "line": 21,
   "code": "function run(args) {\n  // Arguments are checked before the file is read, so a usage error exits 2 also when the file is broken.\n  const json = parseCountArgs(args, usage);\n  const { notes } = store.load();",
   "node": "cmd"
  },
  {
   "title": "Notes that are archived are left out, and the rest are counted once each when they have the word.",
   "file": "src/commands/snippets.js",
   "line": 26,
   "code": "  const count = countNotes(notes.filter((note) => note.archived !== true), hasSnippetsWord);\n  printCount(count, json);\n  return 0;",
   "node": "cmd"
  }
 ],
 "edges": [
  {
   "name": "A word with extra letters or punctuation inside",
   "steps": [
    {
     "title": "The word test rejects it.",
     "file": "src/commands/snippets.js",
     "line": 16
    }
   ],
   "step": 2
  },
  {
   "name": "An unknown argument",
   "steps": [
    {
     "title": "The shared check exits 2 with the usage.",
     "file": "src/countflag.js",
     "line": 9
    }
   ]
  }
 ],
 "guide": [
  {
   "title": "The word rule decides which notes count.",
   "text": "Each note is split on whitespace and each piece is stripped of edge punctuation before comparing. This matches the labels command, so both commands agree.",
   "parts": [
    {
     "file": "src/commands/snippets.js",
     "from": 9,
     "to": 17,
     "notes": [
      {
       "line": 12,
       "text": "Edge punctuation is stripped at both ends only, so a word inside stays intact."
      },
      {
       "line": 16,
       "text": "A note has the word when any piece matches after stripping and lowercasing."
      }
     ]
    }
   ]
  },
  {
   "title": "The run function is read-only.",
   "text": "It loads the file and never saves it, and it counts only notes that are not archived.",
   "parts": [
    {
     "file": "src/commands/snippets.js",
     "from": 19,
     "to": 28,
     "notes": [
      {
       "line": 20,
       "text": "Archived notes are excluded; done and pinned notes still count."
      },
      {
       "line": 26,
       "text": "The filter leaves out archived notes; the count is over notes, so each note counts once."
      }
     ]
    }
   ]
  }
 ],
 "design": [
  {
   "decision": "Reuse the labels structure: a separate command file that uses the shared count flag and count helper.",
   "why": "The task asks for the labels model, and the shared helpers already do the work.",
   "rejected": "Extracting a shared word-count helper from labels, which would change another command."
  }
 ],
 "data": [],
 "tests": [
  {
   "spec": [
    "C1",
    "P2"
   ],
   "test": "snippets counts a note whose word is snippets in any letter case, with punctuation around it (T1, C1, P2)",
   "file": "tests/snippets.test.js",
   "line": 18,
   "asserts": "Each case variant and punctuation variant counts once, and each near miss counts 0.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C1",
    "P1"
   ],
   "test": "snippets counts a note once however many times it holds the word (T1, C1, P1)",
   "file": "tests/snippets.test.js",
   "line": 42,
   "asserts": "Three repeats of the word in one note print 1.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C1",
    "P1"
   ],
   "test": "snippets adds up the notes that hold the word and skips the others (T1, C1, P1)",
   "file": "tests/snippets.test.js",
   "line": 50,
   "asserts": "Three notes with the word and one without print 3.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C1",
    "P3"
   ],
   "test": "snippets leaves out archived notes and counts done and pinned ones (T2, C1, P3)",
   "file": "tests/snippets.test.js",
   "line": 58,
   "asserts": "Done and pinned notes count, archived notes do not; the total is 2.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C1",
    "P3"
   ],
   "test": "snippets on a file where every note with the word is archived prints 0 (T2, C1, P3)",
   "file": "tests/snippets.test.js",
   "line": 72,
   "asserts": "When every matching note is archived the output is 0.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C2"
   ],
   "test": "snippets --json prints {\"count\":N} on one line for 0, 1, and many notes (T3, C2, F1)",
   "file": "tests/snippets.test.js",
   "line": 79,
   "asserts": "The JSON output is exactly {\"count\":0}, {\"count\":1} and {\"count\":4} for the three files.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C3",
    "P5"
   ],
   "test": "snippets with no notes or no notes file prints 0 and creates no file (T4, C3, P5)",
   "file": "tests/snippets.test.js",
   "line": 94,
   "asserts": "With no file the output is 0 and the file still does not exist.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C3",
    "P5"
   ],
   "test": "snippets leaves an existing notes file byte for byte unchanged (T4, C3, P5)",
   "file": "tests/snippets.test.js",
   "line": 105,
   "asserts": "The notes file keeps its exact bytes after the run.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C4",
    "P4"
   ],
   "test": "snippets rejects an argument other than --json with exit 2 and one notes: line (T5, C4, P4)",
   "file": "tests/snippets.test.js",
   "line": 120,
   "asserts": "An extra word and an unknown option each exit 2 with one notes: line and the usage.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C4",
    "P4"
   ],
   "test": "snippets rejects a second --json with exit 2 (T5, C4, P4)",
   "file": "tests/snippets.test.js",
   "line": 136,
   "asserts": "A second --json exits 2 with the duplicate option message and the usage.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C4",
    "P4"
   ],
   "test": "snippets checks its arguments before it reads a broken notes file (T5, C4, P4)",
   "file": "tests/snippets.test.js",
   "line": 146,
   "asserts": "A bad argument exits 2 before the broken file is read, and the file is unchanged.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C4",
    "P5"
   ],
   "test": "snippets on a broken notes file exits 1 with one notes: line and leaves the file as it was (T5, C4, P5)",
   "file": "tests/snippets.test.js",
   "line": 156,
   "asserts": "A valid argument on a broken file exits 1 with one notes: line and leaves the file unchanged.",
   "red": "notes: unknown command \"snippets\" (before the command existed)"
  },
  {
   "spec": [
    "C5"
   ],
   "test": "notes --help lists snippets with its summary (T6, C5)",
   "file": "tests/snippets.test.js",
   "line": 168,
   "asserts": "The help output has the snippets line with its summary.",
   "red": "help output lacked the snippets line (assertion at tests/snippets.test.js:172, before the command was added to bin/notes.js)"
  },
  {
   "spec": [
    "C5"
   ],
   "test": "README.md has one line for notes snippets (C5)",
   "file": "tests/snippets.test.js",
   "line": 176,
   "asserts": "README.md has exactly one line starting with the snippets command.",
   "red": "0 !== 1 (assertion at tests/snippets.test.js:179, before the README line was added)"
  }
 ],
 "injections": [
  {
   "broke": "The archived filter was removed.",
   "red": [
    "snippets leaves out archived notes and counts done and pinned ones (T2, C1, P3)",
    "snippets on a file where every note with the word is archived prints 0 (T2, C1, P3)",
    "snippets leaves an existing notes file byte for byte unchanged (T4, C3, P5)"
   ]
  },
  {
   "broke": "Words were counted instead of notes.",
   "red": [
    "snippets counts a note once however many times it holds the word (T1, C1, P1)",
    "snippets adds up the notes that hold the word and skips the others (T1, C1, P1)"
   ]
  },
  {
   "broke": "The stripping of punctuation at the edges was dropped.",
   "red": [
    "snippets counts a note whose word is snippets in any letter case, with punctuation around it (T1, C1, P2)",
    "snippets adds up the notes that hold the word and skips the others (T1, C1, P1)",
    "snippets --json prints {\"count\":N} on one line for 0, 1, and many notes (T3, C2, F1)"
   ]
  },
  {
   "broke": "--json was ignored and the bare number was printed.",
   "red": [
    "snippets --json prints {\"count\":N} on one line for 0, 1, and many notes (T3, C2, F1)",
    "snippets with no notes or no notes file prints 0 and creates no file (T4, C3, P5)",
    "snippets leaves an existing notes file byte for byte unchanged (T4, C3, P5)"
   ]
  },
  {
   "broke": "The arguments were not checked with the shared check.",
   "red": [
    "snippets rejects an argument other than --json with exit 2 and one notes: line (T5, C4, P4)",
    "snippets rejects a second --json with exit 2 (T5, C4, P4)",
    "snippets checks its arguments before it reads a broken notes file (T5, C4, P4)"
   ]
  },
  {
   "broke": "The arguments were checked only after the notes file was loaded.",
   "red": [
    "snippets checks its arguments before it reads a broken notes file (T5, C4, P4)"
   ]
  },
  {
   "broke": "The command saved the notes file after counting.",
   "red": [
    "snippets with no notes or no notes file prints 0 and creates no file (T4, C3, P5)"
   ]
  }
 ],
 "verify": {
  "command": "node --test",
  "summary": "All 1750 tests pass with exit 0, with 0 failing, 0 cancelled and 0 skipped."
 },
 "risks": [
  {
   "area": "personal data",
   "guard": "The command is read-only: it never saves the notes file."
  }
 ],
 "unverified": [],
 "followups": [],
 "files": [
  {
   "path": "README.md",
   "added": 2,
   "removed": 0,
   "role": "one line for the command under Counting commands"
  },
  {
   "path": "bin/notes.js",
   "added": 1,
   "removed": 0,
   "role": "command table entry"
  },
  {
   "path": "src/commands/snippets.js",
   "added": 31,
   "removed": 0,
   "role": "the command"
  },
  {
   "path": "tests/snippets.test.js",
   "added": 180,
   "removed": 0,
   "role": "tests for the command"
  }
 ],
 "qa": [],
 "review": [
  {
   "round": 1,
   "verdict": "PASS",
   "head": "670b2d689d20a3dd672ccf743ef28faee5e9c959",
   "findings": [
    {
     "level": "non-blocking",
     "file": "(hub)/walkthroughs/N1-w1.js",
     "line": 102,
     "what": "the map node \"count flag and count helper\" points at src/countflag.js, but the count itself comes from countNotes in src/lookup.js, which the map does not show — the developer may think src/countflag.js does the counting",
     "fix": ""
    },
    {
     "level": "non-blocking",
     "file": "(hub)/walkthroughs/N1-w1.js",
     "line": 234,
     "what": "the red records (every test's \"red\" says \"notes: unknown command\") cannot be checked from the branch, because the tests and the code are one commit (670b2d6) and no earlier run is kept — the spec asks for a red run made before the code existed",
     "fix": ""
    }
   ]
  }
 ]
};
