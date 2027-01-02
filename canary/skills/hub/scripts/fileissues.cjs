#!/usr/bin/env node
"use strict";
// Files the issues the developer decided on at a hub's close, each once, and writes their links into that hub's report (handover.md, "Taking over from a closed hub").
//   node <this skill's folder>/scripts/fileissues.cjs <folder of the closed hub> <texts file>
// <texts file> holds [{ n, title, body }]: the number of the follow-up in handover.json there, and the text of its issue. It files what stands in it and nothing else, so name only what the developer decided on.
// An issue is known by its last line, <!-- hand-over <id>, follow-up <n> -->, with the id of handover.taken. Before each one that line is looked for in the repo: a run that was cut short can have filed it and not written its link.
// Each link goes into report.json there before the next issue, and at the end report.cjs and pages.cjs put them all into the report and its page. A second run files nothing twice.
// The repo is the one of the item the follow-up is from, where state.js or archive.js there gives it one, else that of the document. gh asks as the `ghUser` of that state.js, where it names one.
//   filed: <n>: <link>     found: <n>: <link>, it was filed before     failed: <n>: <why>, and the others go on     not shown: <why>, the links stand in report.json alone
// Exit 0; 1 with a failed: or a not shown: line; 2 for a wrong use, or "cannot file: <why>", and then nothing was filed.
const { spawnSync } = require("node:child_process"), fs = require("node:fs"), path = require("node:path");
const { run, writeTemp, rename } = require("./statefile.cjs");

const TOKENS = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"], LOGIN = /^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/;
const said = v => typeof v === "string" && v.trim() !== "", flat = v => String(v).replace(/\s+/g, " ").trim(), list = v => Array.isArray(v) ? v.filter(Boolean) : [];

// texts as in the file, checked by the caller. id names a text in the lines, its n without one. Returns the lines, the failed ones among them.
function fileIssues(dir, texts) {
  const at = name => path.join(dir, name), json = name => { try { return JSON.parse(fs.readFileSync(at(name), "utf8")); } catch (e) { throw Error(`${name} cannot be read: ${flat(e.code || e.message)}`); } }, script = name => { try { return run(fs.readFileSync(at(name), "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw Error(`${name} cannot be read: ${flat(e.code || e.message)}`); } };
  const doc = json("handover.json"), { id } = json("handover.taken"), state = script("state.js").HUB_STATE || {}, old = script("archive.js").HUB_ARCHIVE || {}, lines = [], user = state.ghUser || "";
  if (!/^[0-9a-f]{8}$/.test(id)) throw Error("handover.taken names no id, so nothing tells an issue that was filed already: handover.md, \"Taking over from a closed hub\", step 2, says how to go on");
  if (user && !LOGIN.test(user)) throw Error("ghUser in state.js there is not a GitHub login");
  // No shell is between this and gh, and no line holds a token.
  const ask = (args, input, env) => { const r = spawnSync("gh", args, { encoding: "utf8", input, env, timeout: 60000, killSignal: "SIGKILL", maxBuffer: 1 << 28 }); if (r.error || r.status !== 0) throw Error(r.error ? flat(r.error.code === "ENOENT" ? "gh is not installed" : r.error.message) : flat(r.stderr).slice(0, 300) || `gh ended with ${r.status ?? r.signal}`); return r.stdout.trim(); };
  const { CLICOLOR_FORCE, GH_FORCE_TTY, ...env } = process.env, accounts = {}, as = repo => {
    const host = repo.split("/").length === 3 ? repo.split("/")[0].toLowerCase() : process.env.GH_HOST || "github.com"; if (!user) return env;
    return accounts[host] ||= (bare => ({ ...bare, [host === "github.com" || host.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"]: ask(["auth", "token", "--hostname", host, "--user", user], undefined, bare) }))(Object.fromEntries(Object.entries(env).filter(([k]) => !TOKENS.includes(k))));
  };
  const items = Object.fromEntries([...Object.entries(old.items || {}), ...list(state.lanes).flatMap(l => list(l.items)).map(i => [i.id, { ...old.items?.[i.id], ...i }])]);
  for (const { n, id: called = n, title, body } of texts) try {
    const entry = list(doc.entries).find(e => e.n === n), repo = list(entry?.found).map(f => items[f.item]?.repo).find(said) || doc.repo, mark = `<!-- hand-over ${id}, follow-up ${n} -->`, link = () => { const report = json("report.json"); return [report, list(report.followUps).find(f => f.n === n)]; };
    if (!entry || !link()[1]) throw Error("the document or the report there holds no such follow-up");
    if (!said(repo)) throw Error("the document names no repo");
    let url = link()[1].issue || "", word = "found";
    url ||= JSON.parse(ask(["issue", "list", "--repo", repo, "--state", "all", "--limit", "500", "--json", "url,body"], undefined, as(repo))).find(i => String(i.body).includes(mark))?.url;
    if (!url) { word = "filed"; url = ask(["issue", "create", "--repo", repo, "--title", flat(title), "--body-file", "-"], `${body.trimEnd()}\n\n${mark}\n`, as(repo)).match(/https:\/\/\S+\/issues\/\d+/)?.[0]; }
    if (!url) throw Error("gh gave no link, so look whether it is filed: the next run does");
    const [report, mine] = link(), temps = []; mine.issue = url;
    try { rename(writeTemp(at("report.json"), `${JSON.stringify(report, null, 1)}\n`, temps), at("report.json")); } finally { for (const tmp of temps) fs.rmSync(tmp, { force: true }); }
    lines.push(`${word}: ${called}: ${url}`);
  } catch (e) { lines.push(`failed: ${called}: ${flat(e.message)}`); }
  for (const [name, ...more] of [["report.cjs"], ["pages.cjs", "closing"]]) { const r = spawnSync(process.execPath, [path.join(__dirname, name), dir, ...more], { encoding: "utf8", timeout: 60000, killSignal: "SIGKILL" }); if (r.status !== 0) { lines.push(`not shown: ${flat(r.stdout || r.stderr || r.error?.message).slice(0, 300)}`); break; } }
  return lines;
}
// What is wrong with a text, or "".
const unfit = t => !said(t?.title) ? "title says nothing" : !said(t.body) ? "body says nothing" : "";
module.exports = { fileIssues, unfit };

if (require.main === module) {
  const [dir, file, ...more] = process.argv.slice(2), stop = why => { console.log(why); process.exit(2); };
  if (!dir || !file || more.length) stop("usage: node fileissues.cjs <folder of the closed hub> <texts file>");
  let texts, lines;
  try { texts = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { stop(`cannot file: ${path.basename(file)} cannot be read: ${flat(e.message)}`); }
  const wrong = !Array.isArray(texts) || !texts.length ? "it lists no text" : texts.map((t, i) => unfit(t) || (!Number.isInteger(t.n) ? "n is no number" : texts.findIndex(o => o.n === t.n) < i ? "another text has its n" : "")).map((why, i) => why && `text ${i + 1}: ${why}`).find(Boolean);
  if (wrong) stop(`cannot file: ${wrong}`);
  try { lines = fileIssues(path.resolve(dir), texts); } catch (e) { stop(`cannot file: ${flat(e.message)}`); }
  console.log(lines.join("\n")); process.exitCode = lines.some(l => /^(failed|not shown):/.test(l)) ? 1 : 0;
}
