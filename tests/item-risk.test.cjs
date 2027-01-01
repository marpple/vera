"use strict";
// The risks of an item on its card, in both copies of the dashboard drawn from data (page.cjs): a pill for each entry of the list the hub's steps write,
// one for a `risk` that is a single text, and none for any other value. None of them may take the other cards off the page, wherever the item stands:
// in state.js, or in archive.js, which nobody edits after the move.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, DASHBOARDS } = require("./page.cjs");

// Each value of the field, undefined for an item without it, and the pills it gives.
const FORMS = [[["migration", "auth"], ["migration", "auth"]], [["migration"], ["migration"]], [[], []], [undefined, []], [null, []], ["", []], ["migration", ["migration"]], ["a <b> & c", ["a &lt;b&gt; &amp; c"]],
  [{ migration: true }, []], [5, []], [true, []], [[null, "auth", { a: 1 }, 5, ""], ["auth"]]];
const having = (item, risk) => risk === undefined ? item : { ...item, risk };
const card = (html, id) => (html.match(new RegExp(`<div class="node [^>]*id="i-${id}">[\\s\\S]*?(?=<div class="node |</section>)`)) || [""])[0];
const pills = html => [...html.matchAll(/<span class="pill watch">([^<]*)<\/span>/g)].map(m => m[1]);

for (const file of DASHBOARDS) {
  const page = async (items, archived) => (await draw(file, { state: { lanes: [{ name: "Lane", countsAsPr: true, items }] }, more: archived ? { "archive.js": ["HUB_ARCHIVE", { items: archived, decisions: [], workers: [] }] } : {} })).html();
  const around = (html, why) => { for (const id of ["A1", "A3"]) assert.ok(card(html, id).includes(`Title ${id}`), `${why}: the card of ${id} is gone`); };
  const item = (id, o = {}) => ({ id, title: `Title ${id}`, status: "todo", phases: 0, ...o });

  test(`${file}: a card shows the risks of a list and of a single text, and no other value takes a card off the page`, async () => {
    for (const [risk, want] of FORMS) {
      const why = JSON.stringify(risk) || "no risk", html = await page([item("A1"), having(item("A2"), risk), item("A3")]);
      around(html, why);
      assert.deepEqual(pills(card(html, "A2")), want, why);
    }
  });

  test(`${file}: a merged item keeps them after archive.cjs moved its fields`, async () => {
    for (const [risk, want] of FORMS) {
      const why = `archived, ${JSON.stringify(risk) || "no risk"}`, html = await page([item("A1"), { id: "A2", title: "Title A2", status: "merged" }, item("A3")], { A2: having({ phases: 8, pr: 2 }, risk) });
      around(html, why);
      assert.deepEqual(pills(card(html, "A2")), want, why);
    }
  });
}
