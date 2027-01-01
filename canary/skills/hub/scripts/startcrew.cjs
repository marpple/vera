#!/usr/bin/env node
"use strict";
// Writes the two questions of the start page about the workers, as startserve.cjs takes them: which agent they run on, and how many work at once. Each says only what this computer says, and neither reading is made here a second time:
//   node <this skill's folder>/scripts/startcrew.cjs <hub folder> <facts file> ko|en orca|claude-app claude|codex
// <facts file> holds what startfacts.cjs printed, the same that start-page.json gets as `facts`: its `agents` say which agent is ready. How many this computer carries now is what ceiling.cjs of this copy says for the hub folder.
// ko|en and orca|claude-app: lang and runtime of start-page.json. claude|codex: the agent the hub itself runs on, which is what workers run on when nobody names another (references/start.md, "The other defaults").
// Exit 0: a JSON list of two questions, "worker-agent" and "worker-count". What was not read is said in them: an agent of which nothing is known can be chosen and says so, and without a number "Automatic" shows none.
//   Where no agent can work, "worker-agent" has no recommendation, so no press takes one, and the start waits until the developer changed that.
// Exit 2: "cannot ask: <reason>". It writes no file.
const fs = require("node:fs"), { AGENTS, COUNTS, standing, SHUT } = require("./startserve.cjs");

const stop = why => { console.log(`cannot ask: ${why}`); process.exit(2); };
const [hub, file, lang, runtime, own, ...more] = process.argv.slice(2);
if (!hub || !file || !COUNTS[lang] || !["orca", "claude-app"].includes(runtime) || !AGENTS[own] || more.length) stop("usage: node startcrew.cjs <hub folder> <facts file> ko|en orca|claude-app claude|codex");
let facts; try { facts = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
if (facts?.form !== 1 || typeof facts.agents?.ok !== "boolean") stop("the file does not hold what startfacts.cjs prints");
const MAKER = { claude: "Anthropic", codex: "OpenAI" }, LOGIN = { claude: "`claude auth login`", codex: "`codex login`" };
const T = {
  ko: { agent: { name: "작업자 에이전트", ask: "어떤 에이전트가 작업할까요?", text: "작업자는 PR을 하나씩 맡아 일하고, 여기서 고르신 에이전트로 실행됩니다. 지금 쓸 수 없는 에이전트는 이유와 함께 보이고 고르실 수 없습니다.",
      is: (maker, own) => `${maker}의 코딩 에이전트입니다.${own ? " 이 허브도 쓰고 있습니다." : ""}`, unread: " 지금 쓸 수 있는지는 확인하지 못했습니다.",
      shut: { missing: "설치하고 로그인하신 뒤 허브 채팅에서 새 화면을 달라고 하시면 고르실 수 있습니다.", "signed-out": login => `터미널에서 ${login}을 실행하신 뒤 허브 채팅에서 새 화면을 달라고 하시면 고르실 수 있습니다.`, barred: "Claude 앱에서는 모든 작업자가 Claude Code로 일합니다." },
      why: { own: "허브와 같은 에이전트입니다. 따로 정하지 않으시면 작업자는 허브의 에이전트로 일합니다.", other: "허브의 에이전트는 지금 쓸 수 있다고 확인되지 않았고, 이 에이전트는 확인되었습니다.", unread: "쓸 수 있다고 확인된 에이전트가 없어서, 허브가 지금 실행되고 있는 에이전트를 권합니다.", last: "지금 고르실 수 있는 에이전트는 이것뿐입니다.", none: "지금 일할 수 있는 에이전트가 없어 권할 것이 없습니다. 하나를 쓸 수 있게 하신 뒤 허브 채팅에서 새 화면을 달라고 해 주세요." } },
    count: { name: "작업자 수", ask: "한 번에 최대 몇 명까지 일할까요?", text: "함께 할 수 있는 작업이 적으면 이보다 적게 일합니다. 나중에도 허브 채팅에서 다른 수를 말씀하시면 바뀝니다.",
      auto: "허브가 시작할 때 이 컴퓨터의 여유로 정하고, 작업자를 시작할 때마다 여유를 다시 봅니다. 여유가 줄었으면 더 적게 시작합니다.", named: "허브가 이 수를 낮추지 않습니다.", over: n => ` 지금 이 컴퓨터에 맞는 ${n}명보다 많아서 느려질 수 있습니다.`,
      why: "수를 정하지 않으시면 허브는 이 컴퓨터의 여유를 따릅니다.", cell: n => `지금 ${n}명인 이유`, one: " 여유가 없어도 1명은 일합니다.",
      "the cores": ([cores, least, most]) => `이 컴퓨터의 코어는 ${cores}개입니다. 그 절반으로 하되 적어도 ${least}명, 한 허브에 최대 ${most}명입니다.`, "the memory": ([gb, keep, each]) => `남은 메모리가 ${gb}GB입니다. ${keep}GB는 허브와 직접 쓰실 몫으로 두고, 작업자 1명에 ${each}GB를 잡습니다.`, "the other hubs": ([n, hubs, cores, all]) => `다른 허브 ${hubs}곳에서 작업자 ${n}명이 일하고 있습니다. 코어 ${cores}개에는 모두 합쳐 ${all}명까지 맞습니다.`,
      cause: "무엇이 이 수를 정했는지는 읽지 못했습니다.", memory: ["메모리", "메모리는 읽지 못해 이 수에 넣지 않았습니다."], none: ["지금 인원", "이 컴퓨터에 몇 명이 맞는지 계산하지 못했습니다. 그래서 어느 수가 여유보다 많은지도 알 수 없습니다."] } },
  en: { agent: { name: "Worker agent", ask: "Which agent does the work?", text: "A worker does one pull request at a time and runs on the agent you choose here. One that cannot be used now stands here with the reason and cannot be chosen.",
      is: (maker, own) => `The coding agent of ${maker}.${own ? " This hub runs on it too." : ""}`, unread: " Whether it can be used now could not be read.",
      shut: { missing: "Install it and sign in, then ask for a new page in the hub chat to choose it.", "signed-out": login => `Run ${login} in a terminal, then ask for a new page in the hub chat to choose it.`, barred: "On the Claude app every worker runs on Claude Code." },
      why: { own: "It is the agent the hub runs on, and workers run on that one when you name no other.", other: "The hub's own agent was not found ready, and this one was.", unread: "No agent was found ready, so this is the one the hub itself runs on now.", last: "It is the only agent you can choose now.", none: "No agent can work now, so there is nothing to recommend. Make one ready, then ask for a new page in the hub chat." } },
    count: { name: "How many at once", ask: "How many workers at once, at most?", text: "Fewer work when fewer pieces can be done side by side. Name another number in the hub chat at any time to change it.",
      auto: "The hub works it out from the room on this computer when it starts, and looks at the room again before each worker starts. With less room it starts fewer.", named: "The hub never lowers this number.", over: n => ` It is more than the ${n} that fit this computer now, so the work may slow down.`,
      why: "Without a number from you, the hub follows the room on this computer.", cell: n => `Why ${n} now`, one: " One always works, also without room.",
      "the cores": ([cores, least, most]) => `This computer has ${cores} cores. It is half of them, at least ${least} and at most ${most} for one hub.`, "the memory": ([gb, keep, each]) => `${gb} GB of memory are free. ${keep} GB stay for the hub and for you, and a worker takes ${each} GB.`, "the other hubs": ([n, hubs, cores, all]) => `${n} worker${n === "1" ? " is" : "s are"} at work in ${hubs} other hub${hubs === "1" ? "" : "s"}, and ${cores} cores fit ${all} in all.`,
      cause: "What set this number could not be read.", memory: ["Memory", "The memory could not be read, so it is not part of this number."], none: ["How many now", "How many fit this computer could not be worked out, so which numbers are above it is not known either."] } },
}[lang];
// The agent. Each stands there as startserve.cjs finds it in the facts, which holds the page to the same.
function agent(W = T.agent) {
  const options = Object.entries(AGENTS).map(([id, name]) => { const state = standing(facts, runtime, id), shut = W.shut[state]; return { agent: id, state, name, text: W.is(MAKER[id], id === own) + (shut ? ` ${typeof shut === "string" ? shut : shut(LOGIN[id])}` : state === "unread" ? W.unread : "") }; });
  const open = options.filter(o => !SHUT.includes(o.state)), at = state => open.filter(o => o.state === state), first = list => list.find(o => o.agent === own) || list[0], best = first(at("ready")) || first(open);
  const why = !best ? W.why.none : best.state === "unread" && best.agent === own ? W.why.unread : best.agent === own ? W.why.own : open.length === 1 ? W.why.last : W.why.other;
  return { id: "worker-agent", group: "settings", name: W.name, ask: W.ask, text: W.text, cells: [], options, recommend: best ? best.name : "", why, words: true, bulk: !!best };
}
// What ceiling.cjs says of this computer, and what set it by the line it prints: the numbers in its sentence, whose meaning its cause gives. A cause or a sentence it does not know leaves the number and no reason. No number where it fails.
const NUMBERS = { "the cores": /half of (\d+) cores, at least (\d+) and at most (\d+)/, "the memory": /^([\d.]+) GB .* of which (\d+) GB stay .* takes (\d+) GB/, "the other hubs": /^(\d+) workers? .* in (\d+) other hubs?, and (\d+) cores carry (\d+)/ };
function room() {
  try {
    const { ceiling: now, carries, line } = require("./ceiling.cjs").ceiling(hub), [, by, why] = line.match(/; set by ([a-z ]+): ([^;]*)/) || [];
    return { now, carries, by, numbers: Object.hasOwn(NUMBERS, by) ? why.match(NUMBERS[by])?.slice(1) : undefined, blind: /memory could not be read/.test(line) };
  } catch { return { now: null, carries: null }; }
}
function count(W = T.count) {
  const { now, carries, by, numbers, blind } = room(), cell = ([name, text], mark) => ({ name, text, mark });
  const cells = now === null ? [cell(W.none, "none")] : [cell([W.cell(now), (numbers ? W[by](numbers) : W.cause) + (now === 1 ? W.one : "")], numbers ? "calc" : "none"), ...(blind ? [cell(W.memory, "none")] : [])];
  const options = Object.entries(COUNTS[lang]).map(([n, name]) => n === "auto" ? { count: n, name, text: W.auto } : { count: Number(n), name, text: W.named + (carries !== null && n > carries ? W.over(carries) : "") }).sort((a, b) => (b.count === "auto") - (a.count === "auto"));
  return { id: "worker-count", group: "settings", name: W.name, ask: W.ask, text: W.text, cells, now, carries, options, recommend: COUNTS[lang].auto, why: W.why, words: true, bulk: true };
}
console.log(JSON.stringify([agent(), count()], null, 1));
