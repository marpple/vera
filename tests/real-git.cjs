"use strict";
// Not a test: a test file that starts git often loads this right after git-env.cjs. It puts the folder git keeps its own
// programs in, git itself among them, first on this process's PATH, for the test and for what it starts. On macOS
// /usr/bin/git only looks for that git and starts it, which costs as much CPU again as most of what a test asks of it.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

process.env.PATH = [execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), process.env.PATH].join(path.delimiter);
