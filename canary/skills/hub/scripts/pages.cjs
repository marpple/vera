#!/usr/bin/env node
"use strict";
// Puts a page of the hub folder together from a small template of its own, the parts of the dashboard it looks like, and the parts that several
// pages share, so that no two of them drift and nothing is kept twice. Each run takes the parts anew from templates/dashboard.html and pages/ of
// this copy, never from the hub folder.
//   node <this skill's folder>/scripts/pages.cjs <hub folder> <page>
// <page> names a template, an .html file in pages/ of this copy: "closing" is the page of a hub's close. It writes <hub folder>/<page>.html, and no
// other file. Every other file in pages/ is a part and no page.
// A template holds each of these places once, and the script puts the part there:
//   <!--SETTINGS-->        the script vw-first: the developer's display settings, on <html> before anything is drawn
//   <!--SHEETS-->          every <style> sheet of the dashboard, in its order
//   <!--TICKET_SHEET-->    pages/ticket.css, inside the template's own <style>: what a page with questions adds to those sheets
//   <!--NOTICE-->          pages/icons.txt: the licence of the icons, which goes wherever they go
//   <!--ICONS-->           the svg si-set, the signs the dashboard draws with
//   <!--MARK-->            the strip over the dashboard's header, where a preview says its name and its version
//   <!--TICKET_SCRIPT-->   pages/ticket.js, inside the template's own <script> and after its PAGE: the questions of a page and what answers them. Its head says what it takes from the page
//   <!--DATA <files>-->    one JSON object of what the page needs of the hub folder. The place names the files, or none, and the page gets of each:
//                          state.js: lang and repo, the hub's language and its repo
//                          start-page.json: lang, asked and start, the hash of what the start asks and the whole of the file (startserve.cjs, of the experiment start-page), with links, the link of each issue by the id of its question, dashboard, whether the folder holds one, and answer, what was answered to it
//                          a name that ends in .html: there, whether the folder holds that page, which it need not
//                          report.json: asked and report, the hash of what the page asks (asked.cjs), and the whole of the file (report.cjs)
// Exit 0: "ok: <page>.html". For "closing" one more line where a decision is left and state.js of an open hub has no `closing`: what to write there. Without it the dashboard does not lead to the page.
// Exit 2: "cannot build: <reason>"; no file changed. Each part that is missing, or there more often than it should be, is named, and so is a place,
//   a file the page needs and the folder does not hold, and each field that the hub has still to write in report.json. Whether what it wrote still fits its records is for report.cjs to say.
const fs = require("node:fs");
const path = require("node:path");
const { run, writeTemp, rename } = require("./statefile.cjs"), { asked } = require("./asked.cjs");

const SKILL = path.join(__dirname, "..");
// The parts by their place: a file of pages/, or what the part is called, how it begins in the dashboard, and whether there may be several.
const PARTS = {
  SETTINGS: { what: "the script vw-first", is: /^<script id="vw-first"/ },
  SHEETS: { what: "a <style> sheet", is: /^<style\b/, many: true },
  TICKET_SHEET: { file: "ticket.css" },
  NOTICE: { file: "icons.txt" },
  ICONS: { what: "the svg si-set", is: /^<svg id="si-set"/ },
  MARK: { what: "the strip of its channel", is: /^<div id="v[cs]"/ },
  TICKET_SCRIPT: { file: "ticket.js" },
};
// A place, with the files it names.
const PLACE = /<!--(\w+)((?: [\w.-]+)*)-->/g;
// The files of the hub folder a page may need, and what is said where one is not there.
const NEEDS = { "state.js": hub => `${hub} holds no state.js: give the folder of one hub`, "report.json": () => "report.json is not there: run report.cjs first", "start-page.json": () => "start-page.json is not there: write what is asked into it first" };
// What report.cjs asks the hub for, and so what a finished report.json holds: the lead, the time of the run, these lists, and in each entry these fields.
const said = v => typeof v === "string" && v.trim() !== "", words = (...of) => Object.fromEntries(of.map(k => [k, said])), one = (...of) => v => of.includes(v);
const LISTS = {
  items: {}, other: {}, care: words("title", "text"), settled: words("why"), alone: words("why"), noCi: {}, specChanges: {}, offBaseline: {}, kept: {},
  followUps: { ...words("title", "text"), group: one("bug", "old", "more", "put"), ...words("when", "leave", "size", "evidence"), mark: one("seen", "calc", "none", "fact"), undo: one(true, false), options: v => Array.isArray(v) && v.length > 1 && new Set(v.map(o => o.name)).size === v.length && v.every(o => said(o.name) && said(o.text) && o.does) && v.some(o => o.does === "later"), recommend: (v, e) => (e.options || []).some(o => o.name === v), why: said },
  checks: { ...words("title", "text"), ok: one(true, false) }, stalls: { item: v => typeof v === "string", ...words("title", "text"), minutes: v => v > 0 },
};
// Whole blocks, so that a tag that only stands in a comment or in a script's text is none.
const BLOCK = /<!--[\s\S]*?-->|<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<div id="v[cs]">[\s\S]*?<\/div>/g;

const cannot = why => { console.log(`cannot build: ${String(why).replace(/\s*\n\s*/g, " ")}`); process.exit(2); };
const read = (...at) => fs.readFileSync(path.join(SKILL, ...at), "utf8");

const page = file => file.endsWith(".html");
// The data as the page reads it, of the files it needs. No "<" is left in it, so that no text of the hub ends the script it stands in or begins a tag.
function data(hub, needs) {
  const { lang, repo, project } = needs.includes("state.js") ? run(fs.readFileSync(path.join(hub, "state.js"), "utf8")).HUB_STATE || {} : {};
  const all = { ...(needs.includes("state.js") && { lang: lang === "en" ? "en" : "ko", repo: repo || "" }), ...(needs.includes("report.json") && reported(hub, project)), ...(needs.includes("start-page.json") && starting(hub)) }, pages = needs.filter(page);
  if (pages.length) all.there = Object.fromEntries(pages.map(name => [name, fs.existsSync(path.join(hub, name))]));
  return JSON.stringify(all).replace(/[<\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
// The questions of a start: in start-page.json, and after the developer answered in the chat in start-page.chat.json alone (startsteps.cjs --chat). The page then takes no answer to them, and can still take the approval of the work plan, which goes to sync.cjs.
const asks = hub => ["start-page.json", "start-page.chat.json"].find(name => fs.existsSync(path.join(hub, name))) || "start-page.json";
// What a start asks and shows, as its own script reads it. That script is there only with the page that needs it.
function starting(hub) {
  const { load, answerTo } = require("./startserve.cjs"), { data: start, wrong, asked } = load(path.join(hub, asks(hub)));
  if (wrong.length) cannot(`${asks(hub)} does not fit: ${wrong.join("; ")}`);
  // What a closed hub handed over and has its issue by now: the page shows each link, also of one that was filed after the questions were written.
  const links = start.questions.some(q => q.of) ? Object.fromEntries(require("./startleft.cjs").handed(hub).all.filter(e => e.url).map(e => [e.id, e.url])) : undefined;
  return { lang: start.lang, asked, start: { ...start, links }, dashboard: fs.existsSync(path.join(hub, "dashboard.html")), answer: answerTo(asked) };
}
// A finished report. project: the hub is a stage of one, and its report says what comes next.
function reported(hub, project) {
  let report;
  try { report = JSON.parse(fs.readFileSync(path.join(hub, "report.json"), "utf8")); }
  catch (e) { cannot(`report.json cannot be read (${e.message})`); }
  const r = report || {}, timed = typeof r.span?.began === "string" && (typeof r.span.merged === "string" || ![].concat(r.items || []).some(i => i.pr));
  const open = [!said(r.lead) && "lead", !timed && "span", project && typeof r.next !== "string" && "next"].filter(Boolean);
  for (const [key, fields] of Object.entries(LISTS)) {
    if (!Array.isArray(r[key])) open.push(key);
    else r[key].forEach((e, i) => { const none = Object.keys(fields).filter(f => !fields[f](e[f], e)); if (none.length) open.push(`${none.join(", ")} of ${key} ${i + 1}`); });
  }
  if (open.length) cannot(`report.json is not finished (${open.join(", ")}): run report.cjs until it prints ok:`);
  return { asked: asked(report), report };
}

// How many decisions of the page wait for the developer while nothing in state.js says so.
function unsaid(hub) {
  const state = run(fs.readFileSync(path.join(hub, "state.js"), "utf8")).HUB_STATE || {}, { followUps } = JSON.parse(fs.readFileSync(path.join(hub, "report.json"), "utf8"));
  return state.closed === true || state.closing ? 0 : followUps.filter(e => !e.issue && !e.answer).length;
}

function main() {
  const [dir, want, ...more] = process.argv.slice(2), all = fs.readdirSync(path.join(SKILL, "pages")), pages = all.filter(n => n.endsWith(".html")).map(n => n.slice(0, -5));
  if (!dir || dir.startsWith("--") || !want || more.length) cannot("usage: pages.cjs <hub folder> <page>");
  if (!pages.includes(want)) cannot(`${all.some(n => !n.endsWith(".html") && [n, path.parse(n).name].includes(want)) ? `${want} is a part that pages take, and no page` : `there is no page ${want}`}: pages/ holds ${pages.join(", ")}`);
  const hub = path.resolve(dir), name = `${want}.html`, template = read("pages", name), places = [...template.matchAll(PLACE)];
  const needs = places.filter(([, place]) => place === "DATA").flatMap(([, , files]) => files.split(" ").slice(1)), other = needs.filter(file => !NEEDS[file] && !page(file)), none = needs.find(file => !page(file) && !fs.existsSync(path.join(hub, file === "start-page.json" ? asks(hub) : file)));
  if (other.length) cannot(`pages/${name} needs ${other.join(", ")}, and this script reads only ${Object.keys(NEEDS).join(", ")}`);
  if (none) cannot(NEEDS[none](hub));
  const blocks = read("templates", "dashboard.html").match(BLOCK) || [], parts = { DATA: data(hub, needs) }, wrong = [];
  for (const [place, { file, what, is, many }] of [...Object.entries(PARTS), ["DATA", {}]]) {
    const found = is ? blocks.filter(b => is.test(b)) : file ? all.filter(n => n === file).map(n => read("pages", n).trimEnd()) : [parts.DATA], times = places.filter(m => m[1] === place).length;
    if (file && !found.length) wrong.push(`pages/${file} is not there`);
    else if (!found.length || (found.length > 1 && !many)) wrong.push(`templates/dashboard.html holds ${what} ${found.length} times`);
    if (times !== 1) wrong.push(`pages/${name} holds the place ${place} ${times} times`);
    parts[place] = found.join("\n");
  }
  if (wrong.length) cannot(wrong.join("; "));
  const temps = [], file = path.join(hub, name);
  try { rename(writeTemp(file, template.replace(PLACE, (place, key) => parts[key] ?? place), temps), file); }
  catch (e) { for (const tmp of temps) fs.rmSync(tmp, { force: true }); throw e; }
  console.log(`ok: ${name}`);
  const left = want === "closing" ? unsaid(hub) : 0;
  if (left) console.log(`write closing: { left: ${left} } into state.js: without it the dashboard does not lead to this page`);
}

try { main(); }
catch (e) { cannot(e.message); }
