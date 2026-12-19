const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const { formatDateKey, resolvePeriod } = require("../src/domain/period");
const support = require("./support");

test("report 命令已注册到 CLI", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["--help"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(/^\s{2}report \[options\] \[period\]\s+生成工作日报\/周报\/月报/m.test(result.stdout), result.stdout);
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
    assert.ok(result.stderr.includes("--no-clipboard"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("report --no-clipboard 不写剪贴板且退出码 0", () => {
  const dir = prepareReportSandbox();
  try {
    breakClipboard(dir);
    const result = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("work-report：补冒烟测试"), result.stdout);
    assert.ok(!result.stdout.includes("已复制"), result.stdout);
    assert.strictEqual(result.stderr, "");
  } finally {
    support.cleanup(dir);
  }
});

test("report 帮助包含区间示例与提交时间说明", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--help"]);
    assert.strictEqual(result.status, 0, result.stderr);
    for (const keyword of ["--since <date>", "--until <date>", "--no-clipboard", "--stdout"]) {
      assert.ok(result.stdout.includes(keyword), `${keyword}\n${result.stdout}`);
    }
    assert.ok(result.stdout.includes("report week"), result.stdout);
    assert.ok(result.stdout.includes("2026-12-01..2026-12-07"), result.stdout);
    assert.ok(result.stdout.includes("按提交者时间过滤，rebase 会把提交归到新日期"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 对子目录与根的重复追踪只统计一次", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.commit(dir, "a.txt", "去重提交");
    const sub = path.join(dir, "packages", "app");
    fs.mkdirSync(sub, { recursive: true });

    support.runCli(dir, ["git", "add"]);
    const meta = support.readMeta(dir);
    meta.gitProjects.push(sub);
    support.writeMeta(dir, meta);

    const result = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    const occurrences = result.stdout.split("去重提交").length - 1;
    assert.strictEqual(occurrences, 1, result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 无身份配置时按全部作者统计并退出码 4", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "Alice", email: "alice@example.com" });
    support.commit(dir, "a.txt", "全部作者提交");
    execFileSync("git", ["config", "--unset", "user.name"], { cwd: dir });
    execFileSync("git", ["config", "--unset", "user.email"], { cwd: dir });

    support.runCli(dir, ["git", "add"]);
    const result = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(result.status, 4, result.stderr);
    assert.ok(result.stdout.includes("全部作者提交"), result.stdout);
    assert.ok(result.stderr.includes("IDENTITY_ALL_AUTHORS"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("report 配置作者名含方括号时仍能匹配提交", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "Alice [Bot]", email: "alice@example.com" });
    support.commit(dir, "a.txt", "正则作者提交");
    execFileSync("git", ["config", "--unset", "user.email"], { cwd: dir });

    support.runCli(dir, ["git", "add"]);
    const result = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("正则作者提交"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 默认日报输出与 2.0.0 保持字符级一致", () => {
  const dir = prepareReportSandbox();
  try {
    const result = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);

    const bar = "=".repeat(40);
    const expected =
      `\n${bar}\n` + `1. 梳理测试范围\r\n2. work-report：补冒烟测试\r\n` + `\n${bar}\n`;
    assert.strictEqual(result.stdout, expected);
  } finally {
    support.cleanup(dir);
  }
});

test("report week 输出周报标题并按日期分组", () => {
  const dir = prepareReportSandbox();
  try {
    const result = support.runCli(dir, ["report", "week", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2} 工作周报$/m, result.stdout);
    assert.match(result.stdout, /^【\d{4}-\d{2}-\d{2}】$/m, result.stdout);
    assert.ok(result.stdout.includes("work-report：补冒烟测试"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 指定区间按提交日期分组，区间外笔记不出现", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
    support.commit(dir, "a.txt", "周二提交", "2026-12-15T12:00:00+08:00");
    support.commit(dir, "b.txt", "周四提交", "2026-12-17T12:00:00+08:00");

    support.runCli(dir, ["git", "add"]);
    support.runCli(dir, ["note", "add", "区间外笔记"]);

    // 笔记落在区间外的日期，用于验证区间过滤
    const meta = support.readMeta(dir);
    meta.notes[0].date = "2026-12-01";
    fs.writeFileSync(path.join(dir, ".data", "meta.json"), JSON.stringify(meta));

    const result = support.runCli(dir, ["report", "2026-12-14..2026-12-20", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.startsWith("2026-12-14 ~ 2026-12-20 工作周报"), result.stdout);
    assert.match(result.stdout, /【2026-12-15】\r?\n1\. work-report：周二提交/, result.stdout);
    assert.match(result.stdout, /【2026-12-17】\r?\n1\. work-report：周四提交/, result.stdout);
    assert.ok(!result.stdout.includes("区间外笔记"), result.stdout);
    assert.ok(
      result.stdout.indexOf("【2026-12-15】") < result.stdout.indexOf("【2026-12-17】"),
      `日期应正序：${result.stdout}`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("report 区间内无数据时给出下一步提示", () => {
  const dir = prepareReportSandbox();
  try {
    const result = support.runCli(dir, ["report", "2020-01-01..2020-01-07", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("2020-01-01 ~ 2020-01-07 暂无工作记录"), result.stdout);
    assert.ok(result.stdout.includes("work-report note add"), result.stdout);
    assert.ok(!result.stdout.includes("已复制"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 位置参数与 --since/--until 互斥，退出码 2", () => {
  const dir = prepareReportSandbox();
  try {
    for (const args of [
      ["report", "week", "--since", "2026-12-01"],
      ["report", "week", "--until", "2026-12-07"],
    ]) {
      const result = support.runCli(dir, args);
      assert.strictEqual(result.status, 2, result.stderr);
      assert.ok(result.stderr.includes("不能同时使用"), result.stderr);
      assert.strictEqual(result.stdout, "");
    }
  } finally {
    support.cleanup(dir);
  }
});

test("report 非法日期与倒序区间退出码 2，不交给 git 猜测", () => {
  const dir = prepareReportSandbox();
  try {
    for (const period of ["2026-02-30", "2026-12-31..2026-12-01", "abc"]) {
      const result = support.runCli(dir, ["report", period]);
      assert.strictEqual(result.status, 2, `${period}\n${result.stderr}`);
      assert.ok(result.stderr.includes("❌"), result.stderr);
      assert.strictEqual(result.stdout, "");
    }
  } finally {
    support.cleanup(dir);
  }
});

test("report --stdout 只输出正文，不加分隔线也不复制", () => {
  const dir = prepareReportSandbox();
  try {
    breakClipboard(dir);
    const result = support.runCli(dir, ["report", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout, "1. 梳理测试范围\r\n2. work-report：补冒烟测试\r\n");
    assert.strictEqual(result.stderr, "");
  } finally {
    support.cleanup(dir);
  }
});

// 冻结守护：固定夹具下的整串 golden，锁住 plain 视图的逐字节输出
test("冻结守护：report / --stdout / week 的输出与常量逐字节一致", () => {
  const dir = prepareReportSandbox();
  try {
    const bar = "=".repeat(40);
    const body = "1. 梳理测试范围\r\n2. work-report：补冒烟测试\r\n";
    const copied = `\n✅ 日报已复制到剪贴板！直接粘贴使用\n`;

    const daily = support.runCli(dir, ["report"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(daily.stdout, `\n${bar}\n${body}\n${bar}\n${copied}`);

    const stdout = support.runCli(dir, ["report", "--stdout"]);
    assert.strictEqual(stdout.status, 0, stdout.stderr);
    assert.strictEqual(stdout.stdout, body);

    const week = support.runCli(dir, ["report", "week"]);
    assert.strictEqual(week.status, 0, week.stderr);
    assert.strictEqual(
      week.stdout,
      `\n${bar}\n${resolvePeriod("week").title}\r\n【${formatDateKey(new Date())}】\r\n${body}\n${bar}\n${copied}`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("冻结守护：VIEW_NAMES 与 renderView 签名未变", () => {
  const views = require("../src/domain/views");
  assert.deepStrictEqual(views.VIEW_NAMES, ["plain", "im", "weekly"]);
  assert.strictEqual(views.DEFAULT_VIEW, "plain");
  assert.strictEqual(views.renderView.length, 2);
});
