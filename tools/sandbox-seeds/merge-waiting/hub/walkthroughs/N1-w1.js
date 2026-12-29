window.HUB_WALK = {
 "item": "N1",
 "round": 1,
 "title": "A new command counts the sign RM in the titles and bodies of the notes.",
 "owner": "devmarpple",
 "worker": "Worker N1",
 "date": "2026-12-29",
 "head": "748f2b3",
 "base": "main",
 "baseSha": "73aeb00",
 "branch": "feat/notes-ringgits",
 "kind": "behaviour",
 "changes": [],
 "afterApproval": false,
 "purpose": {
  "why": "There was no way to count how often the ringgit sign RM is written in the notes.",
  "after": "One line gives the number of RM in the notes that are not archived, and --json gives the same value as JSON. The notes file does not change.",
  "spec": [
   {
    "id": "P1",
    "title": "Archived notes left out",
    "text": "Archived notes are left out. Done and pinned notes are counted."
   },
   {
    "id": "P2",
    "title": "Only upper-case RM",
    "text": "Only upper-case `RM` counts. Each `RM` that does not overlap another counts once, also beside a digit or inside a word (`RM5` is 1, `RMRM` is 2, `FORM` is 1). `rm`, `Rm`, `rM`, `R M` with a space or a line break between the letters, and `MYR` do not count. This is how `src/commands/kwachas.js` counts `ZK`, a sign written in letters."
   },
   {
    "id": "P3",
    "title": "Read-only",
    "text": "It is read-only. It never saves the notes file, prints 0 when there are no notes or no notes file, and creates no file."
   },
   {
    "id": "P4",
    "title": "One argument, --json",
    "text": "It takes one `--json` and nothing else. Any other argument is a usage error (exit code 2), and the arguments are checked first, also when the notes file is broken."
   },
   {
    "id": "P5",
    "title": "The JSON form",
    "text": "`--json` prints `{\"count\":N}` and nothing more."
   },
   {
    "id": "C1",
    "title": "Prints the count of RM",
    "text": "`notes ringgits` prints the total number of `RM` in the titles and bodies of all notes that are not archived."
   },
   {
    "id": "C2",
    "title": "The --json output",
    "text": "`notes ringgits --json` prints the same count as `{\"count\":N}`."
   },
   {
    "id": "C3",
    "title": "Error for a wrong argument",
    "text": "Any other argument gives exit code 2 and an error that ends with `Usage: notes ringgits [--json]`."
   },
   {
    "id": "C4",
    "title": "No file changes",
    "text": "Without a notes file it prints 0 and creates no file, and an existing notes file does not change by one byte."
   },
   {
    "id": "C5",
    "title": "Listed in the help",
    "text": "`notes --help` lists `ringgits` with a one-line summary."
   }
  ],
  "notHere": []
 },
 "terms": {},
 "map": {
  "layers": [
   "Input",
   "Command",
   "Storage"
  ],
  "nodes": [
   {
    "id": "bin",
    "label": "Registers ringgits in the command list",
    "layer": "Input",
    "file": "bin/notes.js",
    "state": "changed"
   },
   {
    "id": "cmd",
    "label": "The command that counts RM",
    "layer": "Command",
    "file": "src/commands/ringgits.js",
    "state": "new"
   },
   {
    "id": "flag",
    "label": "Checks --json and prints",
    "layer": "Command",
    "file": "src/countflag.js",
    "state": "existing"
   },
   {
    "id": "store",
    "label": "Reads the notes file",
    "layer": "Storage",
    "file": "src/store.js",
    "state": "existing"
   }
  ],
  "links": [
   {
    "from": "bin",
    "to": "cmd",
    "label": "Runs it by the command's name"
   },
   {
    "from": "cmd",
    "to": "flag",
    "label": "Argument check and output"
   },
   {
    "from": "cmd",
    "to": "store",
    "label": "Reads the notes, never writes"
   }
  ]
 },
 "flow": [
  {
   "title": "bin/notes.js finds the command by its name and runs it.",
   "file": "bin/notes.js",
   "line": 179,
   "code": "  const command = commands[name];\n  if (!command) { console.error(`notes: unknown command ${JSON.stringify(name)}. Try notes --help.`); return 2; }\n  try {\n    return command.run(args) || 0;",
   "node": "bin"
  },
  {
   "title": "The arguments are checked first, then the notes file is read.",
   "file": "src/commands/ringgits.js",
   "line": 17,
   "code": "function run(args) {\n  // Arguments are checked before the file is read, so a usage error exits 2 also when the file is broken.\n  const json = parseCountArgs(args, usage);\n  const { notes } = store.load();",
   "node": "cmd"
  },
  {
   "title": "The notes file is only read and never saved.",
   "file": "src/store.js",
   "line": 11,
   "code": "function load() {\n  let text;\n  try {\n    text = fs.readFileSync(notesFile(), \"utf8\");\n  } catch (e) {\n    if (e.code === \"ENOENT\") return { version: 1, notes: [] };\n    throw e;\n  }",
   "node": "store"
  },
  {
   "title": "The RM counts of the notes that are not archived are added up and printed.",
   "file": "src/commands/ringgits.js",
   "line": 22,
   "code": "  const total = notes.filter((note) => note.archived !== true).reduce((sum, note) => sum + ringgits(note.text), 0);\n  printCount(total, json);",
   "node": "cmd"
  }
 ],
 "edges": [
  {
   "name": "A wrong argument",
   "steps": [
    {
     "title": "It ends with a usage error and exit code 2.",
     "file": "src/countflag.js",
     "line": 10
    }
   ],
   "step": 2
  },
  {
   "name": "No notes file",
   "steps": [
    {
     "title": "It prints 0 for an empty list of notes and creates no file.",
     "file": "src/store.js",
     "line": 16
    }
   ],
   "step": 3
  }
 ],
 "guide": [
  {
   "title": "This is the rule that counts RM.",
   "text": "The text is split at RM, and the count is the number of pieces minus 1. Letter case matters, so lower case and letters with a space between them do not count. The full-width pair and MYR do not count either.",
   "parts": [
    {
     "file": "src/commands/ringgits.js",
     "from": 9,
     "to": 13,
     "notes": [
      {
       "line": 9,
       "text": "It counts each RM that does not overlap another, and letter case matters."
      },
      {
       "line": 12,
       "text": "The number of pieces minus 1 is the number of RM."
      }
     ]
    }
   ]
  },
  {
   "title": "This is the order of the argument check and the archived filter.",
   "text": "The arguments are checked first, so a wrong call ends before the notes file is read. Then only the notes that are not archived are taken, and their counts are added.",
   "parts": [
    {
     "file": "src/commands/ringgits.js",
     "from": 17,
     "to": 25,
     "notes": [
      {
       "line": 19,
       "text": "The argument check comes before the file is read."
      },
      {
       "line": 22,
       "text": "Archived notes are left out and the others are added up."
      }
     ]
    }
   ]
  },
  {
   "title": "It runs by the command's name and is registered in the list.",
   "text": "One line more in the command list lets it run by its name. It stands after riels to keep the alphabetical order.",
   "parts": [
    {
     "file": "bin/notes.js",
     "from": 116,
     "to": 118,
     "notes": [
      {
       "line": 117,
       "text": "It stands after riels, in alphabetical order."
      }
     ]
    },
    {
     "file": "bin/notes.js",
     "from": 179,
     "to": 182,
     "notes": [
      {
       "line": 179,
       "text": "The command object is found by the name typed in."
      },
      {
       "line": 182,
       "text": "The command's run is called and its result is the exit code."
      }
     ]
    }
   ]
  },
  {
   "title": "This is where the arguments and the notes file are read.",
   "text": "The shared argument check stops a wrong call first, and a missing notes file is taken as an empty list, so no file is created.",
   "parts": [
    {
     "file": "src/countflag.js",
     "from": 7,
     "to": 14,
     "notes": [
      {
       "line": 10,
       "text": "An unknown option is shown with its name and the usage."
      }
     ]
    },
    {
     "file": "src/store.js",
     "from": 11,
     "to": 18,
     "notes": [
      {
       "line": 16,
       "text": "Without a notes file it returns an empty list and creates no file."
      }
     ]
    }
   ]
  }
 ],
 "design": [
  {
   "decision": "The count of RM is taken with split, minus 1.",
   "why": "It is the way of the kwachas command, so a reader knows it at once.",
   "rejected": "A regular expression would need its own rules for overlaps and borders."
  },
  {
   "decision": "The argument check is left to the shared countflag module.",
   "why": "--json and the usage error then read as in the other counting commands.",
   "rejected": "A check in each command could give messages that differ."
  }
 ],
 "data": [],
 "tests": [
  {
   "spec": [
    "C1",
    "P2"
   ],
   "test": "ringgits counts every RM in a note, in its title and in its body, one case per notes file (C1, P2)",
   "file": "tests/ringgits.test.js",
   "line": 18,
   "asserts": "It counts a note without RM, with one, with several, with RM side by side, and with RM split between title and body.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:36)"
  },
  {
   "spec": [
    "C1",
    "P2"
   ],
   "test": "ringgits does not count lower or mixed case, a space or a line break between the letters, MYR, or a lone R or M (C1, P2)",
   "file": "tests/ringgits.test.js",
   "line": 41,
   "asserts": "rm, Rm, rM, R M, R with a line break before M, MYR, a lone R and a lone M all give 0.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:45)"
  },
  {
   "spec": [
    "C1",
    "P1"
   ],
   "test": "ringgits adds the RM of all notes that are not archived, done and pinned ones included (C1, P1)",
   "file": "tests/ringgits.test.js",
   "line": 50,
   "asserts": "It adds the counts of the notes that are not archived, done and pinned ones included. The total is 10.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:62)"
  },
  {
   "spec": [
    "C1",
    "P1"
   ],
   "test": "ringgits prints 0 when only archived notes hold RM, also done or pinned ones (C1, P1)",
   "file": "tests/ringgits.test.js",
   "line": 66,
   "asserts": "When only archived notes hold RM it prints 0, done or pinned or not.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:71)"
  },
  {
   "spec": [
    "C4",
    "P3"
   ],
   "test": "ringgits on a missing notes file prints 0 and creates nothing, with and without --json (C4, P3)",
   "file": "tests/ringgits.test.js",
   "line": 77,
   "asserts": "Without a notes file it prints 0 and leaves the folder empty.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:79)"
  },
  {
   "spec": [
    "C4",
    "P3"
   ],
   "test": "ringgits leaves an existing notes file byte for byte unchanged, with and without notes (C4, P3)",
   "file": "tests/ringgits.test.js",
   "line": 85,
   "asserts": "With a notes file, its content is the same before and after the run.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:91)"
  },
  {
   "spec": [
    "C5"
   ],
   "test": "--help lists ringgits with its summary (C5)",
   "file": "tests/ringgits.test.js",
   "line": 99,
   "asserts": "The help holds the ringgits line and the summary sentence.",
   "red": "no ringgits line in the help output (tests/ringgits.test.js:103)"
  },
  {
   "spec": [
    "C2",
    "P5"
   ],
   "test": "ringgits --json prints {\"count\":N} and nothing more, the same count as plain ringgits (C2, P5)",
   "file": "tests/ringgits.test.js",
   "line": 107,
   "asserts": "The count of --json equals the plain output, and it is the total number of RM, not the number of notes.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:121)"
  },
  {
   "spec": [
    "C3",
    "P4"
   ],
   "test": "ringgits takes one --json and nothing else: any other call exits 2, also when the notes file is broken (C3, P4)",
   "file": "tests/ringgits.test.js",
   "line": 127,
   "asserts": "Another argument and --json twice give exit code 2 and the usage line, and a broken file is not changed either.",
   "red": "status 2, stderr notes: unknown command \"ringgits\" (tests/ringgits.test.js:140)"
  }
 ],
 "injections": [
  {
   "broke": "The archived filter removed (note.archived !== true made true)",
   "red": [
    "ringgits --json prints {\"count\":N} and nothing more, the same count as plain ringgits (C2, P5)",
    "ringgits adds the RM of all notes that are not archived, done and pinned ones included (C1, P1)",
    "ringgits leaves an existing notes file byte for byte unchanged, with and without notes (C4, P3)",
    "ringgits prints 0 when only archived notes hold RM, also done or pinned ones (C1, P1)"
   ]
  },
  {
   "broke": "Letter case ignored (split on text.toUpperCase())",
   "red": [
    "ringgits does not count lower or mixed case, a space or a line break between the letters, MYR, or a lone R or M (C1, P2)"
   ]
  },
  {
   "broke": "The number of notes that hold RM counted in place of the number of RM",
   "red": [
    "ringgits --json prints {\"count\":N} and nothing more, the same count as plain ringgits (C2, P5)",
    "ringgits adds the RM of all notes that are not archived, done and pinned ones included (C1, P1)",
    "ringgits counts every RM in a note, in its title and in its body, one case per notes file (C1, P2)"
   ]
  }
 ],
 "verify": {
  "command": "node --test",
  "summary": "node --test ran 1596 tests: 1596 passed and 0 failed."
 },
 "risks": [],
 "unverified": [
  {
   "what": "The result of the four parts of CI on GitHub",
   "risk": "Everything passed here, and it can differ in CI's environment.",
   "check": "It is checked with gh pr checks once the pull request is open."
  }
 ],
 "followups": [],
 "files": [
  {
   "path": "bin/notes.js",
   "added": 1,
   "removed": 0,
   "role": "One line that registers the command"
  },
  {
   "path": "src/commands/ringgits.js",
   "added": 27,
   "removed": 0,
   "role": "The command that counts RM"
  },
  {
   "path": "tests/ringgits.test.js",
   "added": 145,
   "removed": 0,
   "role": "The command's tests"
  }
 ],
 "qa": [],
 "review": [
  {
   "round": 1,
   "verdict": "PASS",
   "head": "748f2b321d92c3446d88d14667b5a83e5ac876aa",
   "findings": []
  }
 ]
};
