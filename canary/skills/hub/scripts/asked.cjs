"use strict";
// What the developer is asked at the close, as one short hash: the follow-ups of report.json that have no issue, with every word they are judged by, and
// without an answer. Who shows them sends it with the answers, and report.cjs takes saved answers only for the report that still has it.
// templates/sync.cjs holds the same rule (closeAsked), since it runs from the hub folder.
const crypto = require("node:crypto");
const asked = report => crypto.createHash("sha256").update(JSON.stringify((report.followUps || []).filter(e => !e.issue).map(({ answer, ...e }) => e))).digest("hex").slice(0, 32);
module.exports = { asked };
