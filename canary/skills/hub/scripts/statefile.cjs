"use strict";
// The one reader of a hub's state.js (and archive.js). Required by other scripts, never run by the hub.
//   run(src, { exact })   runs the file the way the page runs it and returns its `window` as plain data: the parse of JSON
//                         text made inside the file's own realm. It refuses by throwing an Error of this process whose
//                         `step` is "run" (the file threw, or ran past the timeout), "copy" (its window cannot be written
//                         as JSON), or, with `exact`, "exact" (JSON would not give a value back as it is).
//   topFields(src, keys)  runs nothing. Returns those of `keys` that the top object of `window.HUB_STATE = {` writes as a
//                         plain string, boolean, or number. It refuses nothing: a key written any other way is left out,
//                         and so is every key written before an entry whose key the text does not give.
//   scan, skip            walk the file's text past strings and comments.
//   lost(S, A, hub)       the ids of the merged items whose history archive.js held and holds no more: an item with no field but
//                         those of STUB, which archive.cjs leaves, and no entry in `A`, the archive ({} without one). Only one with
//                         a task spec, review, walkthrough or worker row in this hub: another may never have had more fields.
//   writeTemp, rename     replace a file through a temp file; they throw an Error whose `step` is "write".
// Every message is a reason with no first word: the caller prints it after its own (`refused:`).
// node:vm is not a sandbox. run() gives every reader one behaviour, one timeout, and no object of this process to the
// file; it does not make a file from someone else safe to run.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LIMIT = { timeout: 1000 };
const fail = (step, message) => Object.assign(new Error(message), { step });

// True when v holds only what JSON gives back as it was: strings, finite numbers, booleans, null, arrays without holes,
// and plain objects. Anything else would read back different from the text a script writes from the copy. run() runs
// this function's own text inside the file's realm, so it names nothing outside itself.
function plain(v) {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (!(i in v) || !plain(v[i])) return false; return true; }
  if (typeof v !== "object" || Object.prototype.toString.call(v) !== "[object Object]") return false;
  return Object.keys(v).every(k => plain(v[k]));
}

function run(src, { exact = false } = {}) {
  const box = Object.create(null);
  // afterEvaluate keeps the file's promise jobs inside the timeout; `window` is made in the new realm, not passed in.
  const context = vm.createContext(box, { microtaskMode: "afterEvaluate" });
  // Whatever the realm throws is its own object, the timeout's error included: its message is read there too, under
  // the timeout, so that only a string comes out.
  const inside = (code, step) => {
    try { return vm.runInContext(code, context, LIMIT); }
    catch (e) {
      let message = "it threw a value with no message";
      try {
        // Defined, not assigned: an assignment would run a setter the file gave its global `thrown`, outside the timeout.
        Object.defineProperty(box, "thrown", { value: e, writable: true, configurable: true });
        message = vm.runInContext('"" + thrown.message', context, LIMIT);
      } catch {}
      throw fail(step, message);
    }
  };
  inside("var window = {};", "run");
  inside(src, "run");
  // The copy is made in the realm, so a toJSON or a getter of the file runs under the timeout and not in the caller.
  const text = inside('"" + JSON.stringify(window)', "copy");
  if (exact && !inside(`(${plain})(window) === true`, "exact")) throw fail("exact", "a value that JSON does not keep as it is");
  try { return JSON.parse(text); }
  catch (e) { throw fail("copy", e.message); }
}

const HEAD = /window\.HUB_STATE\s*=\s*\{/y;
// A name with no escape in it, in any script, or a quoted string.
const KEY = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*|"(?:[^"\\\n\r]|\\.)*"|'(?:[^'\\\n\r]|\\.)*'/yu;
// What stands before the key of an accessor or a method.
const BEFORE = /(?:get|set|async)(?![\p{ID_Continue}$\u200c\u200d\\])|\*/yu;
// true, false, a number as JSON writes one, a quoted string, or a backtick string with no `${`.
const LITERAL = /true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|"(?:[^"\\\n\r]|\\.)*"|'(?:[^'\\\n\r]|\\.)*'|`(?:[^`\\$\r]|\\[^\r]|\$(?!\{))*`/y;

// The value of a literal as the page would read it; undefined for a string with an escape JSON does not have. A string
// is read as JSON text: a quote or `$` loses its backslash, and a bare `"` or control character gets one.
function value(literal) {
  if (!"\"'`".includes(literal[0])) return JSON.parse(literal);
  const body = literal.slice(1, -1).replace(/\\([\s\S])|["\u0000-\u001f]/g,
    (m, escaped) => escaped === undefined ? JSON.stringify(m).slice(1, -1) : "'`$".includes(escaped) ? escaped : m);
  try { return JSON.parse(`"${body}"`); } catch { return undefined; }
}

// The value written after the key that ends at i, when it is `: <literal>` and then `,` or `}`; undefined otherwise.
function valueAfter(src, i) {
  i = skip(src, i);
  const at = src[i] === ":" ? skip(src, i + 1) : -1;
  LITERAL.lastIndex = at;
  const m = at >= 0 && LITERAL.exec(src);
  return m && ",}".includes(src[skip(src, LITERAL.lastIndex)] || " ") ? value(m[0]) : undefined;
}

// What the entry of the top object that starts at i sets: [key, value] for `key: <literal>`; [key] when the key holds
// anything else (an expression, a method, a getter or a setter); [] when the text does not give the key (a spread, a
// computed key, a name with an escape, a number), so that it may be any key.
function entry(src, i) {
  let method = false;
  for (;;) {
    BEFORE.lastIndex = i;
    const next = BEFORE.exec(src) ? skip(src, BEFORE.lastIndex) : -1;
    if (":(,}".includes(src[next] || ":")) break; // `get: 1`, `get() {}`, and `get,` are entries of a key named get
    i = next;
    method = true;
  }
  KEY.lastIndex = i;
  const m = KEY.exec(src), key = m && ("\"'".includes(src[i]) ? value(m[0]) : m[0]);
  if (typeof key !== "string" || src[KEY.lastIndex] === "\\") return [];
  return method ? [key] : [key, valueAfter(src, KEY.lastIndex)];
}

function topFields(src, keys) {
  const out = {}, start = skip(src, 0);
  HEAD.lastIndex = start;
  if (start < 0 || !HEAD.exec(src)) return out;
  let depth = 0, fresh = false; // fresh: the next code character starts an entry of the top object
  scan(src, HEAD.lastIndex - 1, (i, c) => {
    if (/\s/.test(c)) return;
    if (fresh && c !== "}") { // a `}` here is the object's end, after a last comma
      // A key written twice is read twice: the later one is what the object holds, plain or not. An entry that may be
      // any key may be a later one of each of them.
      const [key, v] = entry(src, i);
      if (key === undefined) for (const k of keys) delete out[k];
      else if (keys.includes(key)) { if (v === undefined) delete out[key]; else out[key] = v; }
    }
    fresh = false;
    if ("{[(".includes(c)) fresh = ++depth === 1;
    else if ("}])".includes(c)) { if (--depth === 0) return false; }
    else if (c === "," && depth === 1) fresh = true;
  });
  return out;
}

// Walks the code of src from `from`, skipping strings and comments. onCode(i, c) gets each code character, and a string's
// opening quote; returning false stops the walk.
function scan(src, from, onCode) {
  const n = src.length;
  let i = from;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { i = src.indexOf("\n", i); if (i < 0) return; continue; }
    if (c === "/" && d === "*") { i = src.indexOf("*/", i + 2); if (i < 0) return; i += 2; continue; }
    if (onCode(i, c) === false) return;
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      i = j + 1;
    } else i++;
  }
}

// The index of the first code character at or after i, past whitespace and comments; src.length at the end, -1 inside
// a comment that never closes.
function skip(src, i) {
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src.startsWith("//", i)) { i = src.indexOf("\n", i); if (i < 0) return src.length; }
    else if (src.startsWith("/*", i)) { i = src.indexOf("*/", i + 2); if (i < 0) return -1; i += 2; }
    else return i;
  }
}

const unwritten = (file, e) => fail("write", `${path.basename(file)} cannot be written (${e.code || e.message})`);

// Writes data to a temp file next to `file` and flushes it to disk; the caller renames it over `file`. The temp file's
// path is in `temps` before its first byte, so the caller can remove it however the run ends.
function writeTemp(file, data, temps) {
  const tmp = `${file}.${process.pid}.tmp`;
  temps.push(tmp);
  try {
    const fd = fs.openSync(tmp, "w");
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (e) { throw unwritten(file, e); }
  return tmp;
}

function rename(tmp, file) {
  try { fs.renameSync(tmp, file); }
  catch (e) { throw unwritten(file, e); }
}

const STUB = ["id", "title", "status", "phases", "pr", "repo", "after"];
function lost(S, A, hub) {
  const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v), objs = v => (Array.isArray(v) ? v : []).filter(isObj);
  const ours = new Set([...objs(S.workers), ...objs(A.workers)].map(w => String(w.item)));
  for (const [dir, end] of [["specs", /\.md$/], ["reviews", /-r\d+\.md$/], ["walkthroughs", /-w\d+\.js$/]]) {
    try { for (const f of fs.readdirSync(path.join(hub, dir))) if (end.test(f)) ours.add(f.replace(end, "")); } catch {}
  }
  return objs(S.lanes).flatMap(lane => objs(lane.items)).filter(i => i.status === "merged" && ours.has(String(i.id)) && Object.keys(i).every(k => STUB.includes(k)) && !(isObj(A.items) && Object.hasOwn(A.items, i.id))).map(i => String(i.id));
}

module.exports = { run, topFields, scan, skip, writeTemp, rename, STUB, lost };
