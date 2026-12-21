"use strict";
// What the tests that run another process share. Not a test: `node --test` runs only the *.test.cjs files of this folder.
// A test that must see another process reach a state waits for that state with until, never for a fixed time: a slow
// machine then makes the test slower, not red.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Waits until fn() gives a truthy value and returns that value; after ms, throws an error that names what it waited for.
// 8 s by default: under the 30 s that a test gives itself, so a test that waits two or three times fails with this
// message, not with the runner's timeout.
async function until(what, fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(25);
  }
}

// A fake review page polls for the decision and parses it immediately. Never expose a partial file.
function publishDecision(file, decision) {
  const fs = require("node:fs");
  fs.writeFileSync(file + ".tmp", JSON.stringify(decision));
  fs.renameSync(file + ".tmp", file);
}

module.exports = { sleep, until, publishDecision };
