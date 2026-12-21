"use strict";
// Observe dispatch order without serializing the real asynchronous commands.
const fs = require("node:fs");
const child = require("node:child_process");
const execFile = child.execFile;
child.execFile = function (cmd, args, ...rest) {
  const launched = execFile.call(this, cmd, args, ...rest);
  if (cmd === process.env.VERA_NOTIFY) fs.appendFileSync(process.env.FAKE_NOTIFY_RECORD + ".sent", args.join("|") + "\n");
  return launched;
};
