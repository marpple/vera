"use strict";
// Runs every case of walkthrough.test.cjs on the packaged Canary.
process.env.VERA_TEST_HUB = "canary/skills/hub";
require("./git-env.cjs");
require("./walkthrough.test.cjs");
