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

// The fake plannotator of specreview.test.cjs and approval.test.cjs. The first of them says what it does.
const FAKE_PLANNOTATOR = `#!/usr/bin/env node
"use strict";
const fs = require("fs"), http = require("http"), path = require("path");
const args = process.argv.slice(2);
const mode = process.env.FAKE_PN_MODE || "serve";
const rf = args[args.indexOf("--result-file") + 1];
fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ args, browser: process.env.PLANNOTATOR_BROWSER, ready: process.env.PLANNOTATOR_READY_FILE, cwd: process.cwd(), pid: process.pid }) + "\\n");
process.on("SIGTERM", () => { fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ sigterm: process.pid }) + "\\n"); process.exit(143); });
if (mode === "fail") { console.error("File not found: spec.md"); process.exit(2); }
setTimeout(() => process.exit(0), 300000); // a run cut short, with no test.after, leaves no fake behind for long
setInterval(() => { if (!fs.existsSync(path.dirname(rf))) process.exit(0); }, 30); // its test is over; "silent" waits here
if (mode !== "silent") {
  if (fs.existsSync(rf)) { console.error("Result file already exists: " + rf); process.exit(2); }
  let settled = null;
  const settle = d => {
    if (settled) return;
    settled = d;
    console.log(JSON.stringify(d));
    setTimeout(() => { fs.writeFileSync(rf, JSON.stringify(d)); process.exit(0); }, Number(process.env.FAKE_PN_DELAY || 300));
  };
  const srv = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/exit" && mode !== "deaf") { res.end('{"ok":true}'); settle({ decision: "dismissed" }); }
    else if (req.method === "GET" && req.url === "/api/plan") res.end(JSON.stringify({ plan: "", mode: "annotate", filePath: args[1] }));
    else { res.statusCode = 404; res.end(); }
  });
  srv.listen(0, "127.0.0.1", () => {
    const url = "http://localhost:" + srv.address().port;
    if (process.env.PLANNOTATOR_READY_FILE && !process.env.FAKE_PN_NOREADY) fs.appendFileSync(process.env.PLANNOTATOR_READY_FILE, JSON.stringify({ url, isRemote: false, port: srv.address().port }) + "\\n");
    console.error("Resolved: spec.md\\n\\n  Plannotator session ready: " + (process.env.FAKE_PN_NOREADY ? url : "http://localhost:1"));
  });
  const decide = path.join(path.dirname(rf), "decide.json");
  setInterval(() => {
    if (!fs.existsSync(decide)) return;
    const d = JSON.parse(fs.readFileSync(decide, "utf8"));
    fs.unlinkSync(decide);
    settle(d);
  }, 30);
}
`;

module.exports = { sleep, until, publishDecision, FAKE_PLANNOTATOR };
