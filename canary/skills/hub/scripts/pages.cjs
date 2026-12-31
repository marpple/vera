#!/usr/bin/env node
"use strict";
// Puts a page of the hub folder together from a small template of its own and the parts of the dashboard it looks like, so that the two cannot
// drift and no sheet is kept twice. Each run takes the parts anew from templates/dashboard.html of this copy, never from the hub folder's.
//   node <this skill's folder>/scripts/pages.cjs <hub folder> <page>
// <page> names a template in pages/ of this copy: "closing" is the page of a hub's close. It writes <hub folder>/<page>.html, and no other file.
// A template holds each of these places once, and the script puts the part there:
//   <!--SETTINGS-->   the script vw-first: the developer's display settings, on <html> before anything is drawn
//   <!--SHEETS-->     every <style> sheet of the dashboard, in its order
//   <!--ICONS-->      the svg si-set, the signs the dashboard draws with
//   <!--MARK-->       the strip over the dashboard's header, where a preview says its name and its version
//   <!--DATA-->       { lang, repo, report } as JSON: the language and the repo of state.js, and the whole of <hub folder>/report.json (report.cjs)
// Exit 0: "ok: <page>.html".
// Exit 2: "cannot build: <reason>"; no file changed. Each part that is missing, or there more often than it should be, is named, and so is a place,
//   and what a report.json that report.cjs did not end with "ok:" still lacks.
const fs = require("node:fs");
const path = require("node:path");
const { run, writeTemp, rename } = require("./statefile.cjs");

const SKILL = path.join(__dirname, "..");
// The parts by their place: what each is called, how it begins in the dashboard, and whether there may be several.
const PARTS = {
  SETTINGS: { what: "the script vw-first", is: /^<script id="vw-first"/ },
  SHEETS: { what: "a <style> sheet", is: /^<style\b/, many: true },
  ICONS: { what: "the svg si-set", is: /^<svg id="si-set"/ },
  MARK: { what: "the strip of its channel", is: /^<div id="v[cs]"/ },
};
// What every page needs of report.json: these lists, and in each thing that is left all that a decision shows.
const LISTS = ["items", "other", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"], CELLS = ["title", "text", "when", "leave", "size", "evidence", "mark", "options", "recommend", "why"];
// Whole blocks, so that a tag that only stands in a comment or in a script's text is none.
const BLOCK = /<!--[\s\S]*?-->|<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<div id="v[cs]">[\s\S]*?<\/div>/g;

const cannot = why => { console.log(`cannot build: ${String(why).replace(/\s*\n\s*/g, " ")}`); process.exit(2); };
const read = (...at) => fs.readFileSync(path.join(SKILL, ...at), "utf8");

// The data as the page reads it. No "<" is left in it, so that no text of the hub ends the script it stands in or begins a tag.
function data(hub) {
  let report;
  try { report = JSON.parse(fs.readFileSync(path.join(hub, "report.json"), "utf8")); }
  catch (e) { cannot(e.code === "ENOENT" ? "report.json is not there: run report.cjs first" : `report.json cannot be read (${e.message})`); }
  const open = LISTS.filter(k => !Array.isArray((report || {})[k]));
  for (const e of open.length ? [] : report.followUps) { const none = CELLS.filter(k => !e[k]); if (none.length) open.push(`${none.join(", ")} of follow-up ${e.n}`); }
  if (open.length) cannot(`report.json is not finished (${open.join(", ")}): run report.cjs until it prints ok:`);
  const { lang, repo } = run(fs.readFileSync(path.join(hub, "state.js"), "utf8")).HUB_STATE || {};
  return JSON.stringify({ lang: lang === "en" ? "en" : "ko", repo: repo || "", report }).replace(/[<\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function main() {
  const [dir, page, ...more] = process.argv.slice(2), pages = fs.readdirSync(path.join(SKILL, "pages")).filter(n => n.endsWith(".html")).map(n => n.slice(0, -5));
  if (!dir || dir.startsWith("--") || !page || more.length) cannot("usage: pages.cjs <hub folder> <page>");
  if (!pages.includes(page)) cannot(`there is no page ${page}: pages/ holds ${pages.join(", ")}`);
  const hub = path.resolve(dir), name = `${page}.html`;
  if (!fs.existsSync(path.join(hub, "state.js"))) cannot(`${hub} holds no state.js: give the folder of one hub`);
  const template = read("pages", name), blocks = read("templates", "dashboard.html").match(BLOCK) || [], parts = { DATA: data(hub) }, wrong = [];
  for (const [place, { what, is, many }] of [...Object.entries(PARTS), ["DATA", {}]]) {
    const found = is ? blocks.filter(b => is.test(b)) : [parts.DATA], places = template.split(`<!--${place}-->`).length - 1;
    if (!found.length || (found.length > 1 && !many)) wrong.push(`templates/dashboard.html holds ${what} ${found.length} times`);
    if (places !== 1) wrong.push(`pages/${name} holds the place ${place} ${places} times`);
    parts[place] = found.join("\n");
  }
  if (wrong.length) cannot(wrong.join("; "));
  const temps = [], file = path.join(hub, name);
  try { rename(writeTemp(file, template.replace(/<!--(\w+)-->/g, (place, key) => parts[key] ?? place), temps), file); }
  catch (e) { for (const tmp of temps) fs.rmSync(tmp, { force: true }); throw e; }
  console.log(`ok: ${name}`);
}

try { main(); }
catch (e) { cannot(e.message); }
