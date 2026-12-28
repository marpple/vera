// Keeps true: statefile.cjs is the one reader of a hub's state.js. run() gives the file's window as plain data, hands the
// file no object of this process, and ends at the timeout when the file's code, its promise jobs, a toJSON, or a getter
// loops; topFields() runs nothing and gives the plain values of the top object that the page would read, and leaves a key
// out rather than give a value the page does not hold; trimlog.cjs and archive.cjs answer one file with the same words;
// no other script under scripts/ runs a file.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawnSync } = require("node:child_process");

const HUB = path.join(__dirname, "..", "skills", "hub");
const MODULE = path.join(HUB, "scripts", "statefile.cjs");
const { run, topFields } = require(MODULE);
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "statefile-")); dirs.push(d); return d; };

const KEYS = ["closed", "hubWorktree"];
const top = body => `window.HUB_STATE = {\n${body}\n};\n`;
// topFields gives `want`, and so does the page: what run() gives for the same text.
function reads(src, want) {
  assert.deepStrictEqual(topFields(src, KEYS), want);
  const S = run(src).HUB_STATE;
  assert.deepStrictEqual(Object.fromEntries(KEYS.filter(k => k in S).map(k => [k, S[k]])), want, "the page reads something else");
}
// An Error of this process whose message is a string, never the object the file threw.
const fails = (src, step, message, opts) => assert.throws(() => run(src, opts),
  e => Object.getPrototypeOf(e) === Error.prototype && e.step === step && (message === undefined || e.message === message), src);

test("run gives the file's window and hands the file no object of this process", () => {
  const S = { v: 2, closed: false, lanes: [{ name: "Base", items: [] }], log: ["11:50 · started"] };
  assert.deepStrictEqual(run(`window.HUB_STATE = ${JSON.stringify(S)};\nwindow.HUB_ARCHIVE = { items: {} };\n`), { HUB_STATE: S, HUB_ARCHIVE: { items: {} } });
  // The ways out of a context whose window this process made: through window, through this, and through an error.
  const ways = ["window", "this", "(() => { try { null.x; } catch (e) { return e; } })()"];
  const found = run(`window.HUB_STATE = [${ways.map(w => `${w}.constructor.constructor("return typeof process")()`).join(", ")}];`);
  assert.deepStrictEqual(found, { HUB_STATE: ["undefined", "undefined", "undefined"] });
  fails('window.constructor.constructor("return process")();', "run", "process is not defined");
  fails("window.HUB_STATE = {", "run", "Unexpected end of input");
  fails("throw null;", "run", "it threw a value with no message");
  fails("window.HUB_STATE = { n: 1n };", "copy", "Do not know how to serialize a BigInt");
});

test("run with exact refuses a window that JSON does not give back as it is", () => {
  for (const value of ["undefined", "NaN", "new Date(0)", "[1, , 3]", "() => 1"]) {
    const src = `window.HUB_STATE = { v: 2, at: ${value} };`;
    fails(src, "exact", undefined, { exact: true });
    assert.strictEqual(run(src).HUB_STATE.v, 2, value); // without exact the caller gets what JSON makes of it
  }
  const plain = { a: [1, "x", null, true, { b: {} }] };
  assert.deepStrictEqual(run(`window.HUB_STATE = ${JSON.stringify(plain)};`, { exact: true }), { HUB_STATE: plain });
});

// Each case runs in a process of its own with a limit: a reader that never comes back fails here and cannot hang the run.
const child = args => new Promise(resolve => execFile(process.execPath, args, { timeout: 15000, killSignal: "SIGKILL" },
  (error, stdout) => resolve(error && error.killed ? "never came back" : stdout.trim())));
const print = 'try { require(process.argv[1]).run(process.argv[2]); console.log("it ran"); } catch (e) { console.log(`${e instanceof Error && e.step}: ${e.message}`); }';

test("a file that loops, or queues promise jobs forever, ends at the timeout", async () => {
  const late = "Script execution timed out after 1000ms";
  const jobs = "(function again() { Promise.resolve().then(again); })();\nwindow.HUB_STATE = { log: [] };\n";
  const toJSON = "window.HUB_STATE = { log: [], toJSON() { for (;;) {} } };\n";
  const files = [
    ["for (;;) {}", `run: ${late}`],
    [jobs, `run: ${late}`],
    [toJSON, `copy: ${late}`],
    ["window.HUB_STATE = { log: [], get closed() { for (;;) {} } };", `copy: ${late}`],
    ["throw { get message() { for (;;) {} } };", "run: it threw a value with no message"]
  ];
  assert.deepStrictEqual(await Promise.all(files.map(([src]) => child(["-e", print, MODULE, src]))), files.map(f => f[1]));
  // One behaviour for every reader: the two scripts refuse such a file, and with the same words.
  for (const [src, why] of [[jobs, `state.js does not run (${late})`], [toJSON, `HUB_STATE cannot be copied as JSON (${late})`]]) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "state.js"), src);
    const said = await Promise.all(["trimlog.cjs", "archive.cjs"].map(s => child([path.join(HUB, "scripts", s), dir])));
    assert.deepStrictEqual(said, [`refused: ${why}`, `refused: ${why}`], src);
  }
});

test("topFields reads closed and hubWorktree from the template and from a file archive.cjs wrote", () => {
  const template = fs.readFileSync(path.join(HUB, "templates", "state.js"), "utf8");
  reads(template, { closed: false, hubWorktree: "" });
  reads("\uFEFF" + template.replace(/\n/g, "\r\n"), { closed: false, hubWorktree: "" });
  const dir = tmp(), where = path.join(dir, "작업 폴더", 'vera\'s "hub"');
  const S = { v: 2, hubWorktree: where, closed: true, decisions: [], workers: [], log: [],
    lanes: [{ name: "Base", items: [{ id: "M1", title: "Title M1", status: "merged", done: "What M1 delivered." }] }] };
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S, null, 2)};\n`);
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f));
  const r = spawnSync(process.execPath, [path.join(HUB, "scripts", "archive.cjs"), dir], { encoding: "utf8", timeout: 20000 });
  assert.strictEqual(r.stdout, "ok: moved 1 item, 0 decisions, and 0 worker rows to archive.js\n");
  reads(fs.readFileSync(path.join(dir, "state.js"), "utf8"), { closed: true, hubWorktree: where });
});

test("a key in a comment, in a string, or in a nested object is not read", () => {
  const elsewhere = [
    '  title: "closed: true, hubWorktree: \\"/string\\"",   // closed: true, hubWorktree: "/comment"',
    '  /* closed: true,\n     hubWorktree: "/block" */',
    '  lanes: [{ closed: true, hubWorktree: "/array" }],',
    '  meta: { closed: true, hubWorktree: "/object" },',
    "  log: ['12:00 · set closed: true', `hubWorktree: \"/log\"`]"
  ].join("\n");
  reads(top(elsewhere + ',\n  closed: false, // closed: true\n  hubWorktree: "/real" /* hubWorktree: "/after" */'), { closed: false, hubWorktree: "/real" });
  reads('// closed: true, hubWorktree: "/above"\n' + top(elsewhere), {});
});

test("a value that is not a plain literal is left out", () => {
  const got = body => topFields(top(body), KEYS);
  assert.deepStrictEqual(got('closed: true,\n  hubWorktree: "/a" + "/b"'), { closed: true });
  assert.deepStrictEqual(got("closed: !0,\n  hubWorktree: `/a/${1}`"), {});
  assert.deepStrictEqual(got('closed: null, hubWorktree: ["/a"]'), {});
  assert.deepStrictEqual(got("closed: 010, hubWorktree: 1n"), {});
  assert.deepStrictEqual(got('closed, hubWorktree() { return "/a"; }'), {});
  reads(top("closed: 0, hubWorktree: -1.5e3"), { closed: 0, hubWorktree: -1500 }); // a number is plain
  // The top object is the one written after `window.HUB_STATE =`, at the start of the file: nothing else is read.
  assert.deepStrictEqual(topFields("var S = { closed: true };\nwindow.HUB_STATE = S;\n", KEYS), {});
  assert.deepStrictEqual(topFields('window.HUB_STATE = Object.assign({ closed: true }, { hubWorktree: "/a" });\n', KEYS), {});
});

test("a key written twice gives the later value, and a single-quoted or backtick string is read", () => {
  reads(top('closed: false,\n  hubWorktree: "/old",\n  "closed": true,\n  \'hubWorktree\': "/new"'), { closed: true, hubWorktree: "/new" });
  assert.deepStrictEqual(topFields(top("closed: true,\n  closed: !1"), KEYS), {}, "the later value is the one that counts, plain or not");
  reads(top("hubWorktree: '/it\\'s \"here\"/작업 폴더\\\\x'"), { hubWorktree: '/it\'s "here"/작업 폴더\\x' });
  reads(top("hubWorktree: `/a \\`b\\` \"c\"/\\u00e9 $d\n e`"), { hubWorktree: '/a `b` "c"/é $d\n e' });
});

// run() reads the message of what the file threw inside the file's realm, where the file may have made a global named
// `thrown` of its own. Handing the value in must run none of the file's code: that would be outside the timeout.
test("a global setter named thrown cannot hang run", async () => {
  const boom = '\nthrow new Error("boom");';
  const files = [
    ['globalThis.__defineSetter__("thrown", () => { for (;;) {} });' + boom, "run: boom"],
    ['Object.defineProperty(globalThis, "thrown", { configurable: true, get() { for (;;) {} } });' + boom, "run: boom"],
    // One the file made final cannot be replaced: the message is not read, and nothing is run to try.
    ['Object.defineProperty(globalThis, "thrown", { set() { for (;;) {} } });' + boom, "run: it threw a value with no message"]
  ];
  assert.deepStrictEqual(await Promise.all(files.map(([src]) => child(["-e", print, MODULE, src]))), files.map(f => f[1]));
});

// Two entries for one key: the page holds the later one. When that one is not `key: <literal>`, the earlier value is
// not what the page holds either, so the key is left out. When the text does not say which key an entry sets, it may be
// any of them, and every key read so far is left out.
const FIRST = 'closed: false,\n  hubWorktree: "/old",\n  ';
for (const [what, later, want] of [
  ["a getter", "get closed() { return true; }", { hubWorktree: "/old" }],
  ["a spread", "...{ closed: true }", {}],
  ["a computed key", '["closed"]: true', {}],
  ["an escaped name", "clos\\u0065d: true", {}]
]) {
  test(`a key is left out when a later entry for it is ${what}`, () => {
    const src = top(FIRST + later);
    assert.strictEqual(run(src).HUB_STATE.closed, true, "the page reads the later entry");
    assert.deepStrictEqual(topFields(src, KEYS), want);
  });
}

test("a setter or a method leaves its key out, and an entry after one that may be any key is read", () => {
  const got = body => topFields(top(body), KEYS);
  for (const later of ["set closed(v) {}", "async closed() {}", "*closed() {}", "async * closed() {}", "get /* a */ closed() { return 1; }", 'get "closed"() { return 1; }'])
    assert.deepStrictEqual(got(FIRST + later), { hubWorktree: "/old" }, later);
  for (const later of ['get ["closed"]() { return 1; }', "'\\x63losed': true", "...{}"]) assert.deepStrictEqual(got(FIRST + later), {}, later);
  assert.deepStrictEqual(got(FIRST + '...{ closed: true },\n  closed: false'), { closed: false });
});

test("get, set, and async are names like any other, and so is a name in another script", () => {
  reads(top('closed: true,\n  get: 1,\n  set() {},\n  async: 0,\n  hubWorktree: "/a",'), { closed: true, hubWorktree: "/a" });
  assert.deepStrictEqual(topFields(top('closed: true,\n  get,\n  hubWorktree: "/a"'), KEYS), { closed: true, hubWorktree: "/a" });
  reads(top('closed: true,\n  hubWorktree: "/a",\n  닫힘: 1,\n  closedé: 2'), { closed: true, hubWorktree: "/a" });
});

// The compaction hook reads the state.js of every folder a list names, so it runs none of them. A script that starts
// to run one shows up here.
test("no script under scripts/ requires node:vm but statefile.cjs", () => {
  const scripts = path.join(HUB, "scripts");
  const uses = fs.readdirSync(scripts).filter(f => /["'`](?:node:)?vm["'`]/.test(fs.readFileSync(path.join(scripts, f), "utf8")));
  assert.deepStrictEqual(uses, ["statefile.cjs"]);
});
