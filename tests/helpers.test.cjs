"use strict";
// helpers.cjs, atEnd: a test's cleanup steps all run, the one given last first, whatever one of them does. With t.after a
// step that throws keeps the steps after it from running: a process one of them was to end lives on, and a test file with a
// live process does not end. A hung CI job ran for more than two hours that way (#428).
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { atEnd, until } = require("./helpers.cjs");

// What node:test gives a test as `t`, as far as atEnd uses it: `end` runs the hooks, in their order, as the runner does.
const fakeT = () => { const hooks = []; return { after: fn => hooks.push(fn), hooks, end: async () => { for (const fn of hooks) await fn(); } }; };

test("the steps of a test run from the last given to the first, as one hook of the test", async () => {
  const t = fakeT(), ran = [];
  atEnd(t, () => ran.push("the folder is removed"));
  atEnd(t, async () => { await new Promise(r => setImmediate(r)); ran.push("the process is ended"); });
  assert.strictEqual(t.hooks.length, 1, "one hook for all of them");
  await t.end();
  assert.deepStrictEqual(ran, ["the process is ended", "the folder is removed"], "a step that waits is awaited before the next");
  const other = fakeT();
  atEnd(other, () => ran.push("another test's"));
  assert.strictEqual(other.hooks.length, 1, "each test has its own steps");
  await other.end();
  assert.deepStrictEqual(ran.slice(2), ["another test's"]);
});

test("a step that throws keeps no other step from running, and the test fails with the first error", async () => {
  const t = fakeT(), ran = [];
  atEnd(t, () => ran.push("first given"));
  atEnd(t, () => { ran.push("throws"); throw new Error("ENOTEMPTY: directory not empty"); });
  atEnd(t, async () => { ran.push("rejects"); throw new Error("timed out"); });
  atEnd(t, () => ran.push("last given"));
  await assert.rejects(t.end(), /^Error: timed out$/, "the first step that failed, in the order they ran");
  assert.deepStrictEqual(ran, ["last given", "rejects", "throws", "first given"]);
});

test("a step given while the steps run still runs, and one given after them is refused", async () => {
  const t = fakeT(), ran = [];
  atEnd(t, () => { ran.push("first"); atEnd(t, () => ran.push("given meanwhile")); });
  atEnd(t, () => Promise.reject(undefined)); // a failure without a value is one too
  await assert.rejects(t.end(), e => e === undefined);
  assert.deepStrictEqual(ran, ["first", "given meanwhile"]);
  assert.throws(() => atEnd(t, () => ran.push("late")), /^Error: atEnd: the test's cleanup already ran, so this step would never run$/);
  assert.deepStrictEqual(ran, ["first", "given meanwhile"]);
});

// The case of #428 in a real run: the removal of a folder is given before the step that ends a process, and it fails.
// The file's own test fails, as it should, and the command returns because nothing of it is left.
test("a test file whose removal fails still ends its process, so the run returns", async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "at-end-"))), pid = path.join(dir, "pid");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = `"use strict";
const test = require("node:test"), fs = require("node:fs"), { spawn } = require("node:child_process");
const { atEnd } = require(${JSON.stringify(path.join(__dirname, "helpers.cjs"))});
test("a removal that fails", t => {
  atEnd(t, () => { throw new Error("ENOTEMPTY: directory not empty"); });
  const kid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "ignore" });
  fs.writeFileSync(${JSON.stringify(pid)}, String(kid.pid));
  atEnd(t, () => kid.kill("SIGKILL"));
});
`;
  fs.writeFileSync(path.join(dir, "a.test.cjs"), file);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // a run of its own, not a part of this one
  let run;
  try { execFileSync(process.execPath, ["--test", "--test-reporter=tap", path.join(dir, "a.test.cjs")], { env, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }); assert.fail("the file's test passed"); }
  catch (e) { run = e; }
  assert.notStrictEqual(run.code, "ETIMEDOUT", "the run returned by itself, within the time the child would have kept it");
  assert.strictEqual(run.status, 1);
  assert.match(run.stdout, /^not ok 1 - a removal that fails$/m);
  assert.match(run.stdout, /failureType: 'hookFailed'[\s\S]*ENOTEMPTY: directory not empty/);
  const kid = Number(fs.readFileSync(pid, "utf8"));
  await until("the process the later step was to end to be gone", () => { try { process.kill(kid, 0); return false; } catch (e) { return e.code === "ESRCH"; } }, 5000);
});
