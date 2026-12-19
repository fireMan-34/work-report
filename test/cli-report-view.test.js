const assert = require("node:assert");
const { test } = require("node:test");

const support = require("./support");

const REMOTE = "https://github.com/fireMan-34/work-report.git";

function replaceNotes(dir, notes) {
  const meta = support.readMeta(dir);
  meta.notes = notes.map((note, index) => ({
    id: 1000 + index,
    createdAt: note.createdAt,
    date: note.date,
    time: "09:00:00",
    content: note.content,
  }));
  support.writeMeta(dir, meta);
}

function prepareDaily() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: REMOTE });
  support.commit(dir, "a.txt", "补冒烟测试");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "梳理测试范围"]);
  return dir;
}

function prepareTimeline() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: REMOTE });
  support.commit(dir, "a.txt", "commit-a", "2026-12-16T10:00:00+08:00");
  support.commit(dir, "b.txt", "commit-b", "2026-12-16T12:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "note-a"]);
  support.runCli(dir, ["note", "add", "note-b"]);
  replaceNotes(dir, [
    { createdAt: "2026-12-16T09:00:00+08:00", date: "2026-12-16", content: "note-a" },
    { createdAt: "2026-12-16T11:00:00+08:00", date: "2026-12-16", content: "note-b" },
  ]);
  return dir;
}

function prepareWeekly() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: REMOTE });
  support.commit(dir, "a.txt", "w1", "2026-12-15T10:00:00+08:00");
  support.commit(dir, "b.txt", "w2", "2026-12-15T12:00:00+08:00");
  support.commit(dir, "c.txt", "w3", "2026-12-17T09:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "n1"]);
  support.runCli(dir, ["note", "add", "n2"]);
  replaceNotes(dir, [
    { createdAt: "2026-12-15T09:00:00+08:00", date: "2026-12-15", content: "n1" },
    { createdAt: "2026-12-17T08:00:00+08:00", date: "2026-12-17", content: "n2" },
  ]);
  return dir;
}

test("默认视图与 --view plain 逐字节相同", () => {
  const dir = prepareDaily();
  try {
    const pairs = [
      [
        ["report", "--stdout"],
        ["report", "--view", "plain", "--stdout"],
      ],
      [
        ["report", "--no-clipboard"],
        ["report", "--view", "plain", "--no-clipboard"],
      ],
      [
        ["report", "week", "--stdout"],
        ["report", "week", "--view", "plain", "--stdout"],
      ],
    ];

    for (const [leftArgs, rightArgs] of pairs) {
      const left = support.runCli(dir, leftArgs);
      const right = support.runCli(dir, rightArgs);
      assert.strictEqual(left.status, right.status);
      assert.strictEqual(left.stdout, right.stdout);
      assert.strictEqual(left.stderr, right.stderr);
    }
  } finally {
    support.cleanup(dir);
  }
});

test("report week 不自动切换视图，仍默认 plain", () => {
  const dir = prepareDaily();
  try {
    const result = support.runCli(dir, ["report", "week", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2} 工作周报\r\n【/);
    assert.ok(!result.stdout.includes("天有记录"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("im 视图输出单日标题、全局时间线与行格式", () => {
  const dir = prepareTimeline();
  try {
    const result = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "im",
      "--stdout",
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(
      result.stdout,
      "12-16 工作日报\r\n" +
        "- note-a\r\n" +
        "- [work-report] commit-a\r\n" +
        "- note-b\r\n" +
        "- [work-report] commit-b\r\n",
    );

    const range = support.runCli(dir, [
      "report",
      "2026-12-15..2026-12-17",
      "--view",
      "im",
      "--stdout",
    ]);
    assert.strictEqual(range.status, 0, range.stderr);
    assert.ok(range.stdout.startsWith("12-15 ~ 12-17 工作记录\r\n"), range.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("im 视图仅在 --show-noise 时输出去噪标签", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "traeagent", remote: REMOTE });
    support.commit(dir, "snap.txt", "feat: update workspace", "2026-12-16T10:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const shown = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "im",
      "--stdout",
      "--show-noise",
    ]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.ok(
      shown.stdout.includes("- [work-report] feat: update workspace（自动快照）"),
      shown.stdout,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("weekly 视图输出摘要、按天分段且每天从 1 重新编号", () => {
  const dir = prepareWeekly();
  try {
    const result = support.runCli(dir, [
      "report",
      "2026-12-15..2026-12-17",
      "--view",
      "weekly",
      "--stdout",
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(
      result.stdout,
      "2026-12-15 ~ 2026-12-17 工作报告\r\n" +
        "共 2 天有记录：2 条笔记，3 条提交\r\n" +
        "12-15 周二\r\n" +
        "1. n1\r\n" +
        "2. w1\r\n" +
        "3. w2\r\n" +
        "12-17 周四\r\n" +
        "1. n2\r\n" +
        "2. w3\r\n",
    );

    const single = support.runCli(dir, [
      "report",
      "2026-12-15",
      "--view",
      "weekly",
      "--stdout",
    ]);
    assert.strictEqual(single.status, 0, single.stderr);
    assert.ok(single.stdout.startsWith("2026-12-15 工作日报\r\n"), single.stdout);
    assert.ok(single.stdout.includes("共 1 天有记录：1 条笔记，2 条提交"), single.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("三种视图的空态一致：无标题、无分隔线、不碰剪贴板", () => {
  const dir = support.createSandbox();
  try {
    const expected =
      "📝 今日暂无工作记录\n" +
      '下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目\n';

    for (const view of ["plain", "im", "weekly"]) {
      const result = support.runCli(dir, ["report", "--view", view]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.strictEqual(result.stdout, expected, view);
      assert.strictEqual(result.stderr, "", view);
      assert.ok(!result.stdout.includes("===="), view);
      assert.ok(!result.stdout.includes("已复制"), view);
    }
  } finally {
    support.cleanup(dir);
  }
});

test("--view 非法值输出到 stderr 并退出 2", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--view", "bogus"]);
    assert.strictEqual(result.status, 2);
    assert.strictEqual(result.stdout, "");
    assert.ok(result.stderr.includes("不支持的视图"), result.stderr);
    assert.ok(result.stderr.includes("bogus"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

function prepareEmptySubject() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: REMOTE });
  support.commitEmptySubject(dir, "a.txt", "2026-12-16T10:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  return dir;
}

test("真实空主题提交在三种视图中可识别，--show-noise 与 --no-classify 不改变结果", () => {
  const dir = prepareEmptySubject();
  try {
    const plainArgs = ["report", "2026-12-16", "--view", "plain", "--stdout"];
    const plain = support.runCli(dir, plainArgs);
    assert.strictEqual(plain.status, 0, plain.stderr);
    assert.strictEqual(
      plain.stdout,
      "2026-12-16 工作日报\r\n【2026-12-16】\r\n1. work-report：（无主题）\r\n",
    );

    const im = support.runCli(dir, ["report", "2026-12-16", "--view", "im", "--stdout"]);
    assert.strictEqual(im.status, 0, im.stderr);
    assert.strictEqual(im.stdout, "12-16 工作日报\r\n- [work-report] （无主题）\r\n");

    const weekly = support.runCli(dir, ["report", "2026-12-16", "--view", "weekly", "--stdout"]);
    assert.strictEqual(weekly.status, 0, weekly.stderr);
    assert.strictEqual(
      weekly.stdout,
      "2026-12-16 工作日报\r\n" +
        "共 1 天有记录：0 条笔记，1 条提交\r\n" +
        "12-16 周三\r\n" +
        "1. （无主题）\r\n",
    );

    const shown = support.runCli(dir, [...plainArgs, "--show-noise"]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.strictEqual(shown.stdout, plain.stdout);
    assert.strictEqual(shown.stderr, "");

    const raw = support.runCli(dir, [...plainArgs, "--no-classify"]);
    assert.strictEqual(raw.status, 0, raw.stderr);
    assert.strictEqual(raw.stdout, plain.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 下空主题占位在三种视图中为（No subject）", () => {
  const dir = prepareEmptySubject();
  try {
    const plain = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "plain",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(plain.status, 0, plain.stderr);
    assert.strictEqual(
      plain.stdout,
      "2026-12-16 Daily Report\r\n[2026-12-16]\r\n1. work-report：（No subject）\r\n",
    );

    const im = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "im",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(im.status, 0, im.stderr);
    assert.strictEqual(im.stdout, "12-16 Daily Report\r\n- [work-report] （No subject）\r\n");

    const weekly = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "weekly",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(weekly.status, 0, weekly.stderr);
    assert.strictEqual(
      weekly.stdout,
      "2026-12-16 Daily Report\r\n" +
        "1 day with records: 0 notes, 1 commit\r\n" +
        "12-16 Wed\r\n" +
        "1. （No subject）\r\n",
    );
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 下 im 与 weekly 文案完整", () => {
  const dir = prepareTimeline();
  try {
    const im = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "im",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(im.status, 0, im.stderr);
    assert.strictEqual(
      im.stdout,
      "12-16 Daily Report\r\n" +
        "- note-a\r\n" +
        "- [work-report] commit-a\r\n" +
        "- note-b\r\n" +
        "- [work-report] commit-b\r\n",
    );

    const weekly = support.runCli(dir, [
      "report",
      "2026-12-16",
      "--view",
      "weekly",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(weekly.status, 0, weekly.stderr);
    assert.strictEqual(
      weekly.stdout,
      "2026-12-16 Daily Report\r\n" +
        "1 day with records: 2 notes, 2 commits\r\n" +
        "12-16 Wed\r\n" +
        "1. note-a\r\n" +
        "2. note-b\r\n" +
        "3. commit-a\r\n" +
        "4. commit-b\r\n",
    );
    assert.ok(!weekly.stdout.includes("report."), weekly.stdout);
  } finally {
    support.cleanup(dir);
  }
});
