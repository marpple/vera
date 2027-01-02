// The questions of a page and what answers them: the ticket, the hub's recommendation for one, a group or all that is left, the way back, the draft in this browser, and how all of it is drawn, moves and takes a press.
// pages.cjs puts it into the page's own script. It knows its page by PAGE alone, which the page declares before it:
//   lang, stage, leads   "ko" or "en"; which of the three tabs is this page, from 0; where each tab leads, "" or nothing for nowhere
//   soon                 where there is one: what each tab that leads nowhere says of when its stage opens, or of why it has no page
//   secs, art            the name and the drawing of each section, by its id, in their order
//   groups               the questions in the order they are asked, a list for each group: { n, title, text, why, recommend, options: [{ name, text }], ask, answer, name }. n: its number. name: where there is one, what stands over the question, folded too. ask: it is the developer's own to judge. answer: what was
//                        decided before the page was built, { option, by, note }. words: false where none of their own may stand
//   asks, bulk(e)        the questions this page asks, while the others are to read; whether a press on a group or on all may answer one. The foot of the page names the ones it may not
//   many, seeks          where there are any: how an answer of such a press is named in `by`, which is "recommended" else; whether the page's own button leads to the first question that waits, in place of being dead
//   kind(e), cells(e)    what the stub says under the number; the cells of the brief, each [name, text, a key of MARK, what stands small after the text], the last two where there are any
//   filed(e)             the line of a question that was settled elsewhere and takes no answer, else ""
//   draft                { key, of }: where this browser keeps the draft, and the questions it is about. One that is about others is not taken
//   takes(), given(e)    whether the page takes an answer now; what stands as the answer of a question while it takes none
//   ready()              whether the page has read what it shows. Before that, what another tab decided does not draw it again at once
//   sees()               what else the page is drawn by: once it is other than it was, look() draws the page again
//   draw(), alert()      the page as HTML; what it says beside its own button when something failed
//   door(), read()       where a request goes, { port, token }, and the page's own reading of what the hub says now, which gives both anew
//   go, end()            the name of the page's own button, and what a press on it does once every question is decided. No other press of these here sends anything
//   acts                 what a press on each other button of the page's own does, by its data-do
//   line, grows, anew()  a selector: where the keyboard goes on when what it was on is gone. Where there is one: a selector of a part over the questions that changes its height, and what the page forgets once look() draws it again
// Of the document it takes the elements #app, for what draw() gives, #tabs, for the tabs, and #end, a <dialog> for the window, and it takes VIEW, the display settings, from the part SETTINGS: a page holds all four before this script.
// The page calls begin() once it knows what it shows, and look() whenever that may have changed. A press in its window sends by stands() and post(), and after a request that failed it sets `fail`.
const app = document.getElementById("app"), root = document.documentElement, { asks } = PAGE;
const WORDS = {
  ko: { tabs: ["시작", "개발", "마무리"], loop: "PR마다 워크스루",
    opts: "선택지", own: "덧붙일 말이 있으면 여기에 적고 위의 답을 눌러 주세요", ownName: "덧붙일 말", redo: "답 바꾸기", took: "추천대로", same: "추천과 같음", one: "추천대로", group: "모두 추천대로", every: n => n === 1 ? "남은 1건 추천대로" : `남은 ${n}건 모두 추천대로`, back: "추천대로 답한 것 되돌리기", yours: n => `말씀만 적으신 ${n}건은 직접 정해 주세요`, alone: list => `하나씩 정하실 것: ${list}`, other: n => `그 밖의 ${n}건 추천대로`, first: n => `남은 ${n}건 먼저 정하기`,
    but: name => `추천은 ${name}`, have: (n, all) => `결정 ${n} / ${all}`, wait: n => `정하실 것이 ${n}건 남았습니다`, going: "보내는 중입니다",
    marks: { seen: "재현함", calc: "계산한 값", none: "확인 못 함", fact: "확인한 사실" }, sug: "추천:", why: "추천 이유", tag: "허브 권장" },
  en: { tabs: ["Start", "Development", "Close"], loop: "a walkthrough for each PR",
    opts: "Options", own: "Anything to add? Write it here, then press an answer above", ownName: "Your own words", redo: "Change the answer", took: "as recommended", same: "same as recommended", one: "As recommended", group: "All as recommended", every: n => n === 1 ? "The last one as recommended" : `All ${n} left as recommended`, back: "Take back the answers as recommended", yours: n => `${n} with your own words ${n === 1 ? "is" : "are"} yours to decide`, alone: list => `To decide one by one: ${list}`, other: n => n === 1 ? "The other one as recommended" : `The other ${n} as recommended`, first: n => n === 1 ? "Decide the one left first" : `Decide the ${n} left first`,
    but: name => `recommended: ${name}`, have: (n, all) => `Decided ${n} / ${all}`, wait: n => `${n} decision${n === 1 ? " is" : "s are"} left`, going: "Sending",
    marks: { seen: "Reproduced", calc: "Calculated", none: "Not confirmed", fact: "Fact" }, sug: "Recommended:", why: "Why", tag: "Recommended" },
}[PAGE.lang], MARK = { seen: "g", calc: "w", none: "b", fact: "g" };
// Whatever the data holds is text: it is escaped, `code` alone becomes a tag, and only a web address becomes a link.
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), rich = s => esc(s).replace(/`([^`\n]+)`/g, "<code>$1</code>"), link = (url, name) => /^https?:\/\//.test(url) ? `<a href="${esc(url)}">${esc(name)}</a>` : name && `<span>${esc(name)}</span>`;
const sec = (id, n, body, look = "") => `<section class="sec" id="${id}" aria-label="${PAGE.secs[id]}" style="--k: ${Object.keys(PAGE.art).indexOf(id)}"><div class="rail-h"><i></i><i></i><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${PAGE.art[id]}"/></svg>${PAGE.secs[id]}<b${look}>${n}</b></h2></div><div class="sec-b">${body}</div></section>`;
const band = (name, small, right, act = "") => `<div class="lane-t gb"><b>${name}${small ? `<small>${small}</small>` : ""}</b>${right ? `<span>${right}</span>` : ""}${act}</div>`;
const rows = (list, look = "") => list.map(([s, t, p = [], more = ""]) => `<div class="rw ${look}"><span class="s">${s}</span><div>${t && `<b class="t">${t}</b>`}${p.filter(Boolean).map(x => `<p>${x}</p>`).join("")}${more}</div></div>`).join("");
const told = (text, look = "") => `<p${look} role="alert"${text ? "" : " hidden"}>${text}</p>`; // its place is always there, so that what stands after it is never drawn anew
const stageTab = (i, to, soon) => { const small = !to && soon || (i === 1 ? WORDS.loop : ""), text = `${WORDS.tabs[i]}${small ? `<small>${small}</small>` : ""}`; return to ? `<a href="${to}">${text}</a>` : `<span>${text}</span>`; };
document.getElementById("tabs").innerHTML = WORDS.tabs.map((_, i) => `<li${i === PAGE.stage ? ' class="on" aria-current="step"' : ""}>${stageTab(i, PAGE.leads[i], PAGE.soon?.[i])}</li>`).join("");
root.lang = PAGE.lang;

// now: the question that is open. busy: a request of the page is out. held: a press that will turn the ticket in a moment. fail: what went wrong with the last request.
let now = 0, busy = false, held = false, fail = "";
// The draft: by the number of a decision, { option, by, note, open, last }. It holds for the questions it was made for. `open`: they are changing it, so it is no answer until they press one again. `last`: the last press on a group
// or on all answered it, and this is how it stood before. The other tabs of the page write the same draft: meet() takes what they decided meanwhile, before every press, so that none goes over it. A browser that keeps nothing has this tab alone.
let said = {}, draft = () => { try { const kept = JSON.parse(localStorage.getItem(PAGE.draft.key)); return kept.asked === PAGE.draft.of && kept.said || {}; } catch { return {}; } };
const meet = () => { said = { ...said, ...draft() }; }, keep = more => { said = { ...said, ...more }; try { localStorage.setItem(PAGE.draft.key, JSON.stringify({ asked: PAGE.draft.of, said })); } catch { draft = () => ({}); } }; meet();
const drop = () => { said = {}; try { if (Object.keys(draft()).length) localStorage.removeItem(PAGE.draft.key); } catch {} }; // once the answers are saved
const answer = e => !PAGE.takes() ? PAGE.given(e) : !said[e.n]?.option ? e.answer : said[e.n].open ? null : said[e.n], left = () => asks.filter(e => !answer(e));
const noted = e => !!said[e.n]?.note?.trim(), worded = () => left().filter(e => PAGE.bulk(e) && noted(e)).length; // words without an answer are the developer's own, and may say the opposite of the recommendation
const free = of => of.filter(e => PAGE.bulk(e) && !answer(e) && !noted(e)), lately = () => asks.filter(e => said[e.n]?.last); // what a press on several would answer, and what the last one did

// A field for their own words, which every page writes with this: its hint stands beside it once more, for the sheet (.own-w).
const field = (is, name, hint, text) => `<span class="own-w" data-hint="${hint}"><textarea class="own" ${is} rows="1" maxlength="2000" aria-label="${name}" placeholder="${hint}">${esc(text)}</textarea></span>`;
// A question, as a ticket. Its number is the one the hub's question in the chat goes by.
const cell = ([name, text, mark, small]) => `<div><dt>${name}${mark ? ` <span class="cf ${MARK[mark]}">${WORDS.marks[mark]}</span>` : ""}</dt><dd>${rich(text)}${small ? ` <small>${small}</small>` : ""}</dd></div>`;
const ticket = e => { const open = e.n === now, a = answer(e), filed = PAGE.filed(e), take = !a && !filed && PAGE.takes(), { option, note = "" } = said[e.n] || {};
  return `<li class="tn-ask dz${e.ask ? "" : " t2"}${a ? " ans" : ""}${open ? " open" : ""}" data-n="${e.n}"><span class="stub"><b>${e.n}</b><small class="kd">${PAGE.kind(e)}</small></span><div class="request-body"><div class="q"><button type="button" class="ask-q" aria-expanded="${open}">${e.name ? `<b class="nm">${esc(e.name)}</b>` : ""}${rich(e.title)}</button></div>${a ? `<div class="got"><span>${rich(a.option)} <small>${a.by !== "self" ? WORDS.took : a.option === e.recommend ? WORDS.same : rich(WORDS.but(e.recommend))}</small>${a.note ? `<q>${esc(a.note)}</q>` : ""}</span>${PAGE.takes() ? `<button type="button" class="redo" data-do="redo">${WORDS.redo}</button>` : ""}</div>` : `<div class="sug">${WORDS.sug} <b>${rich(e.recommend)}</b></div>${take && !open ? `<button type="button" class="rec-b" data-do="rec">${WORDS.one}</button>` : ""}`}${filed}<p class="what">${rich(e.text)}</p>
<dl class="brief">${PAGE.cells(e).map(cell).join("")}</dl><div class="why"><b>${WORDS.why}</b> <span>${rich(e.why)}</span></div>
${take ? `<div class="opts" role="group" aria-label="${WORDS.opts}">${e.options.map((o, k) => `<button type="button" class="opt${o.name === e.recommend ? " rec" : ""}" data-do="pick" data-k="${k}" aria-pressed="${o.name === option}"><span><span class="on-l">${rich(o.name)}${o.name === e.recommend ? `<i class="tag">${WORDS.tag}</i>` : ""}</span><span class="eff">${rich(o.text)}</span></span></button>`).join("")}</div>
${e.words === false ? "" : field("data-own", WORDS.ownName, WORDS.own, note)}</div></li>` : `<div class="ways" role="list">${e.options.map(o => `<div class="way" role="listitem"><b>${rich(o.name)}</b>${o.name === e.recommend ? ` <i class="way-r">${WORDS.tag}</i>` : ""} <span>${rich(o.text)}</span></div>`).join("")}</div></div></li>`}`; };
// The first question that waits, and a group under its band, whose button takes the recommendation for all of it.
const next = () => PAGE.groups.flat().find(e => left().includes(e))?.n || 0, list = (k, [name, small], all = PAGE.groups[k]) => all.length ? `${band(name, small, "", PAGE.takes() ? `<button type="button" class="rec-b" data-do="group" data-k="${k}"${free(all.filter(e => asks.includes(e))).length ? "" : " disabled"}>${WORDS.group}</button>` : "")}<ol class="todo todo">${all.map(ticket).join("")}</ol>` : "";
// The page's own button, at its foot. The place of the button for all is always there too, so that the page's own never comes to stand on it.
const dock = (n, some = free(asks).length, mine = worded(), alone = left().filter(e => !PAGE.bulk(e)), does = some ? "all" : alone.length === n && lately().length ? "back" : "") => `<footer class="dock"><div><p tabindex="-1">${WORDS.have(`<b data-c="have">${asks.length - n}</b>`, `<b>${asks.length}</b>`)}${mine ? `<small>${WORDS.yours(mine)}</small>` : ""}${alone.length ? `<small>${WORDS.alone(alone.map(e => `${e.n} ${e.name ? esc(e.name) : PAGE.kind(e)}`).join(", "))}</small>` : ""}</p>${told(PAGE.alert())}<span class="rec-w">${does ? `<button type="button" class="rec-b" data-do="${does}"${busy ? " disabled" : ""}>${does === "all" ? alone.length ? WORDS.other(some) : WORDS.every(some) : WORDS.back}</button>` : ""}</span><button type="button" class="big${n && PAGE.seeks ? " seek" : ""}" data-do="end"${n && !PAGE.seeks || busy ? " disabled" : ""}>${busy ? WORDS.going : n ? PAGE.seeks ? WORDS.first(n) : WORDS.wait(n) : PAGE.go}</button></div></footer>`;

// Motion goes by the dashboard's curve, lengths and setting: "None", or a system that asks for less, moves nothing, and "Some" moves what was pressed, without a glide of the page or a count that runs.
const EASE = "cubic-bezier(.2, .7, .2, 1)", motion = () => VIEW.of("motion"), high = e => e.getBoundingClientRect().height, size = e => parseFloat(getComputedStyle(e.querySelector(".q")).fontSize);
let end = null, seen = "", quiet = 0, down = null, key = null;
const win = document.getElementById("end"), sees = () => JSON.stringify([PAGE.sees(), PAGE.takes() ? said : 0]);
// A press counts only for what the developer could read as it began: for a moment after the page was drawn, by them or by the hub, none does, as on the dashboard after a fold. Else the second click of a double click, or a second
// Enter, would answer the next decision or send. A key that is held presses once. quiet: until when; down and key: when the press of a pointer or of a key that is under way began. A click is judged by its own alone: a pointer's has a `detail`, a key's comes before the key is up
// again, and one of assistive technology has neither. A press that gives no click, such as the right button or a finger that scrolls, leaves nothing behind. A tab answers nothing, so it always counts. It stands before every other listener.
for (const type of ["pointerdown", "pointercancel", "contextmenu", "keydown", "keyup", "click"]) document.addEventListener(type, e => {
  if (type.startsWith("key")) { if (!["Enter", " "].includes(e.key)) return; if (type === "keyup") setTimeout(() => { key = null; }); else if (e.target.closest("button, a")) { if (e.repeat) e.preventDefault(); else key = e.timeStamp; } return; }
  if (type !== "click") { down = type === "pointerdown" ? e.timeStamp : null; return; }
  if (((e.detail > 0 ? down : key) ?? e.timeStamp) < quiet && !e.target.closest("#tabs a")) { e.preventDefault(); e.stopImmediatePropagation(); }
  down = key = null;
}, true);
// The window is over the page, so a press that began before it opened or shut counts on neither.
document.addEventListener("close", () => { quiet = performance.now() + 800; }, true);
// The page's own button: before every question is decided it does nothing, or leads to the first that is not.
function ask() {
  if (!PAGE.takes() || busy || held || left().length && !PAGE.seeks) return;
  meet(); if (seen !== sees()) return look(); // another tab changed an answer, which is to be read here first
  if (left().length) return turn(() => { now = next(); }, onward);
  PAGE.end();
}
// The window over the page. What it holds starts with its name in a <b>, where the keyboard goes.
function show(html) {
  app.querySelector(".big")?.focus({ preventScroll: true }); // where the keyboard goes on once the window is shut, also in a browser that gives a pressed button no focus
  win.innerHTML = html; win.showModal(); win.querySelector("b").focus(); quiet = performance.now() + 800;
}
// What the window showed is what is sent, or nothing: whether it still stands. Else the page shows what changed. The window shuts.
function stands() {
  meet(); const same = seen === sees(); win.close();
  if (same && PAGE.takes() && !busy && !left().length) return true;
  look(); return false;
}
// One request of the page. "": it was saved, else why not, "net" where nothing came back. can: whether the page could send it again, and has: whether it is saved all the same.
async function post(body, can, has) {
  const { port, token } = PAGE.door();
  let why = "net";
  busy = true; fail = ""; draw();
  try {
    const r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(12000), body: JSON.stringify({ token, ...body }) });
    const reason = (await r.json().catch(() => ({}))).why;
    why = r.status === 201 ? "" : r.status === 403 && !["host", "origin"].includes(reason) ? "token" : reason || "net";
  } catch {}
  try { if (why) await PAGE.read(); } finally { busy = false; }
  if (why === "token" && PAGE.door()?.token === token) why = "net"; // it is the server's own, so another press would be refused as well
  return ["net", "token"].includes(why) && !can() ? has() ? "" : "lost" : why; // no button is left to press again: it arrived and the reply did not, or nobody can tell
}
// Draws the page as it is now, and anew only what is other than it was: all else stays the same element, with its place, the focus, the words in its field and a motion that runs. was() gets each ticket that changes, as it stood.
function draw(was = () => {}) {
  if (end) end();
  seen = sees(); quiet = performance.now() + 800;
  if (!app.firstChild) { app.innerHTML = PAGE.draw(); return; }
  const next = document.createElement("template"), put = (from, to) => {
    const old = [...from.childNodes], now = [...to.childNodes];
    now.forEach((n, i) => {
      const o = old[i];
      if (!o) from.append(n);
      else if (o.isEqualNode(n)) return;
      else if (o.nodeName !== n.nodeName) o.replaceWith(n);
      else if (o.nodeType !== 1) o.data = n.data;
      else {
        if (o.matches(".dz")) was(o);
        for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
        for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
        put(o, n);
      }
    });
    for (const o of old.slice(now.length)) o.remove();
  };
  next.innerHTML = PAGE.draw(); put(app, next.content);
}
// A count runs to its new value. It is set at the end in any case, since a window that is not shown draws no frames. A later run of the same count ends an earlier one.
function roll(e, from) {
  const to = Number(e.textContent), t0 = performance.now(), run = e.run = {}, put = v => { if (e.run === run) e.textContent = v; }, step = t => { const p = Math.min(1, Math.max(0, (t - t0) / 360)); put(Math.round(from + (to - from) * (1 - (1 - p) ** 3))); if (p < 1 && e.run === run) requestAnimationFrame(step); };
  if (from === to) return;
  step(t0); setTimeout(put, 420, to);
}
// The stub of a ticket that was just answered turns over from the colour it had, and its check comes in.
function flip(stub, had) {
  stub.animate([had, { ...had, transform: "rotateY(90deg)", offset: .5 }], { duration: 360 });
  stub.animate([{ transform: "scale(0)", easing: EASE }, { transform: "scale(1.18)", easing: EASE, offset: .6 }], { duration: 220, delay: 220, fill: "backwards", pseudoElement: "::after" });
}
// change() changes what is open or decided, and the page is drawn again. Each ticket that is other than it was goes from the height it had to its new one: what it held fades, then what it holds now comes in, and its
// question grows or shrinks to its new size, so that no word is drawn twice. One that was answered turns its stub over. where() then names what to bring into sight (`to`) and where the keyboard goes on (`focus`). `still`: nothing moves.
function turn(change, where, still = motion() === "off") {
  const y = scrollY, was = new Map(), counts = new Map(), foot = still ? null : app.querySelector(".dock"), all = () => [...app.querySelectorAll(".dz")].filter(e => !e.closest(".ghost")), moves = [], over = [];
  const read = [...all(), ...app.querySelectorAll(".sec")].find(e => e.getBoundingClientRect().bottom > 60), place = () => read ? read.getBoundingClientRect().top + scrollY : 0, stood = place(); // what the developer looks at, which stays where it is when something over it gets shorter
  if (!still) for (const e of all()) was.set(e, { look: e.className, high: high(e), size: size(e), tone: getComputedStyle(e.querySelector(".stub")).backgroundColor });
  if (!still && motion() === "high") for (const e of app.querySelectorAll("[data-c]")) counts.set(e.dataset.c, Number(e.textContent));
  const part = PAGE.grows && app.querySelector(PAGE.grows), tall = part ? high(part) : 0, above = !part || part.getBoundingClientRect().top < 0; // above: the part over the questions is out of sight, and what they look at stays where it is
  change(); draw(e => { if (!still) was.get(e).copy = e.cloneNode(true); });
  const grown = above ? 0 : high(part) - tall;
  const { to, focus } = where();
  if (focus) app.querySelector(focus)?.focus({ preventScroll: true });
  const el = to && app.querySelector(to), b = el && el.getBoundingClientRect(), top = b && b.top + scrollY - 60, low = b && b.bottom + scrollY - innerHeight + 30 + (app.querySelector(".dock")?.offsetHeight || 0), at = !b || top >= y && low <= y ? null : Math.max(0, top < y ? top : Math.min(top, low)); // where the page has to stand to show it, by the layout it ends with
  const lay = (e, look, into) => { const g = document.createElement(into === app ? "div" : "ol"); g.className = look; g.inert = true; g.append(...e); into.append(g); over.push(g); return g; }, fade = (e, from, to, delay) => moves.push(e.animate([{ opacity: from }, { opacity: to }], { duration: 120, delay, easing: "linear", fill: "both" }));
  for (const [e, now] of still ? [] : all().map(e => [e, high(e)])) {
    const o = was.get(e), same = o.look === e.className;
    if (same && Math.abs(o.high - now) < 1) continue;
    moves.push(e.animate([o.high, now].map(px => ({ height: `${px}px`, overflow: "clip" })), { duration: 260, easing: EASE, fill: "both" }));
    if (same) continue;
    const q = e.querySelector(".q"), rest = [...e.querySelectorAll(":scope > .request-body > :not(.q)")].filter(x => x.getClientRects().length);
    moves.push(q.animate([{ transform: `scale(${o.size / size(e)})`, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }], { duration: 260, easing: EASE, fill: "both" }));
    for (const x of rest) fade(x, 0, 1, 120);
    o.copy.style.height = `${o.high}px`; fade(lay([o.copy], "todo todo ghost", e), 1, 0, 0);
    if (e.classList.contains("ans") && !/ ans\b/.test(o.look)) flip(e.querySelector(".stub"), { backgroundColor: o.tone, color: "var(--on-solid)", easing: EASE });
  }
  if (foot && !app.querySelector(".dock")) moves.push(lay(foot.childNodes, "dock ghost", app).animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 220, easing: EASE, fill: "both" }));
  for (const e of app.querySelectorAll("[data-c]")) if (counts.has(e.dataset.c)) roll(e, counts.get(e.dataset.c));
  scrollTo({ top: y + place() - stood - grown, behavior: "instant" }); // also where it stands there: a glide to where an earlier press led ends
  if (Math.abs(grown) > 1 && (!still || motion() === "high")) part.animate([tall, tall + grown].map(px => ({ height: `${px}px`, overflow: "clip" })), { duration: 260, easing: EASE });
  const go = () => scrollTo({ top: at, behavior: motion() === "high" ? "smooth" : "instant" }), short = at !== null && moves.length && at > root.scrollHeight - innerHeight; // the page is not yet as long as it will be
  if (at !== null) go();
  if (!moves.length) return;
  const stop = end = () => { if (end !== stop) return; end = null; for (const m of moves) m.cancel(); for (const g of over) g.remove(); if (short) go(); };
  Promise.all(moves.map(m => m.finished)).then(stop, () => {}); setTimeout(stop, 420); // a window that draws no frames ends no animation
}
const of = n => `[data-n="${n}"]`, quest = n => `${of(n)} .ask-q`, onward = () => now ? { to: of(now), focus: quest(now) } : { focus: ".dock p" }; // after an answer: the next decision, or the count right before the button at the foot, so that no press on an answer reaches the button
const goOn = () => { if (!now || answer(PAGE.groups.flat().find(e => e.n === now))) now = next(); }; // the open question stays open until it is decided
function act(b, n) {
  const what = b.dataset.do, e = asks.find(x => x.n === n), was = now;
  if (what === "end") return ask();
  if (what === "stay") return win.close();
  if (PAGE.acts[what]) return PAGE.acts[what](b.dataset.k);
  if (!PAGE.takes() || busy || held) return;
  meet(); fail = "";
  const own = more => ({ [n]: { note: "", ...e.answer, ...said[n], last: undefined, ...more } }), rec = { by: "recommended", open: false };
  // Where nothing new opened, the keyboard goes on at the question that was answered, or at the first of the group, and the page stands still.
  const several = (more, at) => turn(() => { keep(more); goOn(); }, () => now && now === was && at ? { focus: quest(at) } : onward());
  if (what === "back") return several(Object.fromEntries(lately().map(e => [e.n, { ...said[e.n].last, note: said[e.n].note }])));
  if (what === "all" || what === "group") {
    const all = what === "all" ? asks : PAGE.groups[b.dataset.k], on = free(asks.filter(e => all.includes(e)));
    return several(Object.fromEntries([...lately().map(e => [e.n, { ...said[e.n], last: undefined }]), ...on.map(e => [e.n, { note: "", ...said[e.n], ...rec, by: PAGE.many || rec.by, option: e.recommend, last: { ...said[e.n], last: undefined } }])]), what === "group" && all[0].n);
  }
  if (!e) return;
  if (what === "rec") return several(own({ ...rec, option: e.recommend }), n);
  if (what === "redo") return turn(() => { keep(own({ open: true })); now = n; }, () => ({ to: of(n), focus: `${of(n)} [aria-pressed="true"]` }));
  const go = () => { held = false; turn(() => { meet(); keep(own({ option: e.options[b.dataset.k].name, by: "self", open: false })); now = next(); }, onward); };
  b.classList.add("go"); // the chosen row fills first, as on the dashboard, and then the ticket turns
  if (motion() === "off") go(); else { held = true; setTimeout(go, 220); }
}
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-do]"), t = ev.target.closest(".dz"), n = t && Number(t.dataset.n);
  if (b) act(b, n);
  else if (t && !held && !ev.target.closest("a") && (n !== now || ev.target.closest(".ask-q"))) turn(() => { now = n === now ? 0 : n; }, () => ({ to: now && of(now), focus: quest(n) }));
});
// Words that begin or end change what a press on several would answer: the buttons say so at once, and a press right after still counts.
document.addEventListener("input", ev => {
  if (!ev.target.closest("[data-own]")) return;
  meet(); const n = Number(ev.target.closest(".dz").dataset.n), same = seen === sees(), before = worded(), until = quiet;
  keep({ [n]: { ...said[n], note: ev.target.value } });
  if (!same || worded() !== before) { draw(); if (same) quiet = until; } else seen = sees(); // not the same: another tab decided something in this very moment
});
// Draws the page again once what it shows is other than it was, and not before.
function look() {
  meet();
  if (busy || held || seen === sees()) return;
  if (win?.open) win.close(); // it showed what is over
  const here = () => app.contains(document.activeElement), had = here(), top = !scrollY && !had;
  turn(() => { fail = ""; PAGE.anew?.(); goOn(); }, () => ({ focus: had && !here() && PAGE.line }), true);
  if (top) scrollTo({ top: 0, behavior: "instant" }); // nobody pressed or scrolled: the tabs over the page stay in sight
  for (const own of app.querySelectorAll("[data-own]")) { const note = said[own.closest(".dz").dataset.n]?.note || ""; if (own.value !== note) own.value = note; } // typed in another tab
}
// A choice of view and motion made on a dashboard in another tab holds here too, and so does what another tab of this page decided.
for (const type of ["storage", "focus", "pageshow"]) addEventListener(type, () => { if (VIEW.take()) VIEW.put(); if (PAGE.ready()) look(); });
VIEW.less.addEventListener("change", VIEW.put);
// The page as it opens, by the dashboard's own sheet: the header comes down and the sections rise in turn.
function begin() {
  now = next(); draw();
  if (motion() !== "off") { app.classList.add("boot"); setTimeout(() => app.classList.remove("boot"), 1600); }
}
