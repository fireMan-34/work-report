// 旧版零依赖测试运行器
// 迁移到 node:test 后本文件仅作过渡保留，被 node --test 发现时直接跳过，批次 2 删除
if (process.env.NODE_TEST_CONTEXT) {
  return;
}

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
