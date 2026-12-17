#!/usr/bin/env node
const { program } = require("./src/cli/program");

program.parseAsync().catch((error) => {
  console.error(`❌ ${(error && error.message) || error}`);
  if (process.env.WORK_REPORT_DEBUG === "1" && error && error.stack) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
