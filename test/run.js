// 零依赖测试运行器：兼容 package.json 声明的 Node >=16，不使用 Node 18 才稳定的 node:test
const fs = require("fs");
const path = require("path");

const tests = [];

global.test = (name, fn) => {
  tests.push({ name, fn });
};

const testDir = __dirname;
fs.readdirSync(testDir)
  .filter((file) => file.endsWith(".test.js"))
  .sort()
  .forEach((file) => require(path.join(testDir, file)));

(async () => {
  console.log("work-report smoke tests");
  let failed = 0;

  for (const [index, { name, fn }] of tests.entries()) {
    try {
      await fn();
      console.log(`ok ${index + 1} - ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`not ok ${index + 1} - ${name}`);
      console.log(
        String((error && error.message) || error)
          .split("\n")
          .map((line) => `  # ${line}`)
          .join("\n"),
      );
    }
  }

  console.log(`# ${tests.length - failed} passed, ${failed} failed, ${tests.length} total`);
  process.exit(failed === 0 ? 0 : 1);
})();
