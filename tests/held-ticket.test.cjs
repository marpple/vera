"use strict";
// One question, one ticket: while an open decision names an item on hold, the item's own ticket (its merge or its walkthrough), which has no
// button that approves under a hold, does not stand beside it in the dashboard's to-do list. The item's card says the words of the hold in its place, without
// sending the developer to the chat for it, and still waits for them; so does its row in a summarized lane. The page is drawn from data (`page.cjs`), in both copies: skills/hub/templates/dashboard.html and
// canary/skills/hub/templates/dashboard.html.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, DASHBOARD, DASHBOARDS } = require("./page.cjs");
const { copies } = require("./channel.cjs");

const HOLD = "until I looked at it", lifts = file => copies("answer-here").some(c => file === `${c.root}${DASHBOARD}`) ? 3 : 0; // the three that lift the hold, or leave it
const item = (id, o = {}) => ({ id, title: `Title ${id}`, status: "ready", phases: 7, base: "main", pr: 7, head: "abc1234", walkthrough: `${id}-w2`, walkApproved: `${id}-w2`, ...o });
const asks = (items, o = {}) => ({ status: "open", text: "Shall I merge it now?", options: ["Merge it", "Wait"], recommend: "Merge it", items, ...o });

// The page's to-do list: for each ticket its id, its kind and its buttons; the count over the list; and how often the page says the words of the hold.
async function list(file, { lang, autonomy, items, decisions }) {
  const p = await draw(file, { state: { lang, autonomy, flowSummary: "One", lanes: [{ name: "Lane", countsAsPr: true, items }], decisions } }), T = p.run("T");
  const html = p.html().replace(/<svg[^>]*>(?:<title>([^<]*)<\/title>)?[\s\S]*?<\/svg>/g, (_, title = "") => title); // a sign as the words it stands for
  const rows = (html.match(/<ol class="todo">([\s\S]*?)<\/ol>/) || ["", ""])[1].split(/<li(?=[ >])/).slice(1).map(li => {
    const [, id, kind] = li.match(/<span class="stub"><b>([^<]*)<\/b><small>([^<]*)<\/small>/);
    return `${id} ${Object.keys(T).find(k => /^k[A-Z]/.test(k) && T[k] === kind)} ${(li.match(/data-ans="\d+" data-opt=/g) || []).length}`;
  });
  const badge = id => html.match(new RegExp(`<div class="node k-(\\w+)" id="i-${id}">`))[1];
  if (rows.length) assert.ok(html.includes(`aria-label="${T.askHead("D")} · ${rows.length}"`), "the count over the list is that of its tickets");
  const says = (text, tag) => ["heldHow", "heldIs"].filter(k => text.includes(`<${tag}>${T[k](HOLD)}</${tag}>`)).join(" "), card = id => html.split(`id="i-${id}"`)[1].split('class="node')[0];
  return { rows, badge, holds: html.split(HOLD).length - 1, onCard: id => says(card(id), "div"), inRow: () => { p.run("SUM.Lane = true; render()"); return says(p.html().split('<div class="sr-l">')[1] || "", "span"); } };
}

for (const file of DASHBOARDS) for (const lang of ["en", "ko"]) for (const autonomy of ["very-low", "low", "medium", "high"])
  test(`${file}, ${lang}, ${autonomy}: an open decision about a held item is its one ticket`, async () => {
    const of = (items, decisions = []) => list(file, { lang, autonomy, items, decisions });
    for (const [status, kind] of [["ready", "kMerge"], ["walk", "kWalk"]]) {
      const held = item("N1", { status, hold: HOLD });
      // No decision: the item's own ticket is the only one that says what waits, with no button that approves.
      const alone = await of([held]);
      assert.deepEqual([alone.rows, alone.badge("N1"), alone.holds], [[`N1 ${kind} ${lifts(file)}`], "you", 1], `${status}: alone`);
      // A decision that names it: one ticket, with its buttons. The words of the hold stand on the card, once, and the card still waits for them.
      for (const items of [["N1"], "N1", ["N9", "N1"]]) {
        const asked = await of([held], [asks(items)]);
        assert.deepEqual([asked.rows, asked.badge("N1"), asked.holds, asked.onCard("N1"), asked.inRow()], [["01 kDec 3"], "you", 1, "heldIs", "heldIs"], `${status}: ${JSON.stringify(items)}`);
      }
      // One about another item, one that names none, and one that is answered or that the hub checks leave the item's ticket.
      for (const d of [asks(["N2"]), asks(undefined), asks(["N1"], { status: "answered", answer: "Wait" }), asks(["N1"], { status: "watching" })]) {
        const other = await of([held, item("N2", { status: "active", pr: undefined })], [d]);
        assert.deepEqual(other.rows, [...(d.status === "open" ? ["01 kDec 3"] : []), `N1 ${kind} ${lifts(file)}`], `${status}: ${d.status} ${d.items}`);
      }
    }
    // An id that is a number, in the item or in the decision, is the same id.
    for (const [id, items] of [[7, ["7"]], ["7", [7]]]) assert.deepEqual((await of([item(id, { hold: HOLD })], [asks(items)])).rows, ["01 kDec 3"], `${typeof id} id`);
    // An item with no ticket of its own says on its card how a hold is lifted, as long as no open decision asks about it.
    for (const [decisions, says] of [[[], "heldHow"], [[asks(["N1"])], "heldIs"]]) {
      const active = await of([item("N1", { status: "active", hold: HOLD })], decisions);
      assert.deepEqual([active.onCard("N1"), active.inRow()], [says, says], `active, ${says}`);
    }
    // Without a hold the merge's ticket carries the approval, so it stands beside a decision that names the item, where the developer approves merges.
    const free = await of([item("N1")], [asks(["N1"])]);
    assert.deepEqual(free.rows, ["01 kDec 3", ...(autonomy === "high" ? [] : ["N1 kMerge 3"])], "no hold");
  });
