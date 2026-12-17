const assert = require("node:assert");
const { test } = require("node:test");

const support = require("./support");

const REMOTE = "https://github.com/fireMan-34/work-report.git";

function prepareReportSandbox() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: REMOTE });
  support.commit(dir, "a.txt", "补冒烟测试");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "梳理测试范围"]);
  return dir;
}

test("--lang en 时 report 帮助为英文", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--help", "--lang", "en"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(
      result.stdout.includes("Generate a daily, weekly or monthly report"),
      result.stdout,
    );
    assert.ok(result.stdout.includes("Examples:"), result.stdout);
    assert.ok(!result.stdout.includes("生成工作日报"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时周报标题与日期分区为英文格式", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { remote: REMOTE });
    support.commit(dir, "a.txt", "Tuesday work", "2026-12-15T12:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, [
      "report",
      "2026-12-14..2026-12-20",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /^2026-12-14 ~ 2026-12-20 Weekly Report$/m, result.stdout);
    assert.match(result.stdout, /^\[2026-12-15\]$/m, result.stdout);
    assert.ok(result.stdout.includes("1. work-report：Tuesday work"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时空态提示为英文", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--lang", "en"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("No work records for today"), result.stdout);
    assert.ok(result.stdout.includes("work-report note add"), result.stdout);
    assert.ok(!result.stdout.includes("今日暂无工作记录"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时噪音标签与折叠提示为英文", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "traeagent", remote: REMOTE });
    support.commit(dir, "a.txt", "Real work", "2026-12-16T10:00:00+08:00");
    support.commit(dir, "b.txt", "feat: update workspace", "2026-12-16T12:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, [
      "report",
      "2026-12-01..2026-12-20",
      "--no-clipboard",
      "--lang",
      "en",
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("Real work"), result.stdout);
    assert.ok(
      result.stdout.includes("Folded 1 noise item: Auto snapshot 1"),
      result.stdout,
    );
    assert.ok(!result.stdout.includes("自动快照"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时复制成功提示为英文", () => {
  const dir = prepareReportSandbox();
  try {
    const result = support.runCli(dir, ["report", "--lang", "en"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("Report copied to the clipboard"), result.stdout);
    assert.ok(!result.stdout.includes("日报已复制"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang zh-CN 覆盖 WORK_REPORT_LANG=en", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--lang", "zh-CN"], {
      WORK_REPORT_LANG: "en",
    });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("今日暂无工作记录"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("非法 --lang 以退出码 2 结束且不输出报告", () => {
  const dir = prepareReportSandbox();
  try {
    const result = support.runCli(dir, ["report", "--lang", "fr"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("不支持的语言"), result.stderr);
    assert.strictEqual(result.stdout, "");
  } finally {
    support.cleanup(dir);
  }
});
