"use strict";
// Runs every case of answers.test.cjs on the packaged Canary.
process.env.VERA_TEST_HUB = "canary/skills/hub";
require("./git-env.cjs");
require("./answers.test.cjs");
