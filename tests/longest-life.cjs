"use strict";
// Not a test: a process that a test starts without VERA_TEST_PID on purpose loads this, by NODE_OPTIONS, and so does what it
// starts. It ends by itself after five minutes, longer than any test needs it, also when nothing else of the test is left.
setTimeout(() => process.kill(process.pid, "SIGKILL"), Number(process.env.VERA_TEST_LIFE_MS) || 300000).unref();
