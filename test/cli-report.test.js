const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const support = require("./support");

test("report 命令已注册到 CLI", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["--help"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(/^\s{2}report \[options\]\s+生成今日工作日志/m.test(result.stdout), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 空数据时不碰剪贴板并给出下一步提示", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("今日暂无工作记录"), result.stdout);
    assert.ok(result.stdout.includes("work-report note add"), result.stdout);
    assert.ok(!result.stdout.includes("已复制"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 空数据不输出分隔线与多余空行", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes("===="), result.stdout);
    assert.deepStrictEqual(result.stdout.split("\n"), [
      "📝 今日暂无工作记录",
      '下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目',
      "",
    ]);
  } finally {
    support.cleanup(dir);
  }
});

test("report 汇总当日笔记与当日 Git 提交", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
    support.commit(dir, "a.txt", "补冒烟测试");

    support.runCli(dir, ["git", "add"]);
    support.runCli(dir, ["note", "add", "梳理测试范围"]);

    const result = support.runCli(dir, ["report"]);
    assert.strictEqual(result.status, 0, result.stderr);

    const noteLine = "1. 梳理测试范围";
    const commitLine = "2. work-report：补冒烟测试";
    assert.ok(result.stdout.includes(noteLine), result.stdout);
    assert.ok(result.stdout.includes(commitLine), result.stdout);
    assert.ok(
      result.stdout.indexOf(noteLine) < result.stdout.indexOf(commitLine),
      `笔记应在提交之前：${result.stdout}`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("report 跳过不可用项目且不影响其他项目", () => {
  const dir = support.createSandbox();
  const missingRoot = support.createTempDir();
  const notRepo = path.join(missingRoot, "not-a-repo");
  try {
    fs.mkdirSync(notRepo);
    support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
    support.commit(dir, "a.txt", "补冒烟测试");

    support.runCli(dir, ["git", "add"]);
    support.runCli(dir, ["note", "add", "梳理测试范围"]);

    const meta = support.readMeta(dir);
    meta.gitProjects.push(path.join(missingRoot, "missing-project"));
    meta.gitProjects.push(notRepo);
    fs.writeFileSync(path.join(dir, ".data", "meta.json"), JSON.stringify(meta));

    const result = support.runCli(dir, ["report"]);
    assert.strictEqual(result.status, 4, result.stderr);
    assert.ok(result.stdout.includes("work-report：补冒烟测试"), result.stdout);
    assert.ok(result.stdout.includes("日报已复制到剪贴板"), result.stdout);
    assert.ok(result.stderr.includes("missing-project"), result.stderr);
    assert.ok(result.stderr.includes("not-a-repo"), result.stderr);
  } finally {
    support.cleanup(dir);
    support.cleanup(missingRoot);
  }
});

function prepareReportSandbox() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
  support.commit(dir, "a.txt", "补冒烟测试");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "梳理测试范围"]);
  return dir;
}

function breakClipboard(dir) {
  fs.writeFileSync(
    path.join(dir, "node_modules", "clipboardy", "index.js"),
    "module.exports = { write: async () => { throw new Error('剪贴板不可用'); } };\n",
  );
}

test("report 剪贴板失败时仍输出日报并退出码 4", () => {
  const dir = prepareReportSandbox();
  try {
    breakClipboard(dir);
    const result = support.runCli(dir, ["report"]);
    assert.strictEqual(result.status, 4, result.stderr);
    assert.ok(result.stdout.includes("work-report：补冒烟测试"), result.stdout);
    assert.ok(!result.stdout.includes("已复制"), result.stdout);
    assert.ok(result.stderr.includes("剪贴板不可用"), result.stderr);
    assert.ok(result.stderr.includes("--no-copy"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("report --no-copy 不写剪贴板且退出码 0", () => {
  const dir = prepareReportSandbox();
  try {
    breakClipboard(dir);
    const result = support.runCli(dir, ["report", "--no-copy"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("work-report：补冒烟测试"), result.stdout);
    assert.ok(!result.stdout.includes("已复制"), result.stdout);
    assert.strictEqual(result.stderr, "");
  } finally {
    support.cleanup(dir);
  }
});
