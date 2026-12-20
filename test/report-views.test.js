const assert = require("node:assert");
const { test } = require("node:test");

const { formatDateKey, resolvePeriod } = require("../src/domain/period");
const { renderRangeReport, renderReport } = require("../src/domain/render");
const {
  buildFoldedHint,
  toDailyReportInput,
  toRangeReportInput,
} = require("../src/domain/views/plain");
const { buildReportModel } = require("../src/domain/report-model");
const { renderIm } = require("../src/domain/views/im");
const { renderWeekly } = require("../src/domain/views/weekly");
const { weeklySummary } = require("../src/domain/views/labels");
const { getLocale, setLocale } = require("../src/i18n");
const support = require("./support");

const RANGE = "2026-12-15..2026-12-17";

test("im 中缺 createdAt 的笔记落在自己日期最前", () => {
  const model = buildReportModel({
    period: { kind: "range", startDate: "2026-12-15", endDate: "2026-12-17", days: 3 },
    notes: [
      { date: "2026-12-16", content: "missing" },
      { date: "2026-12-15", content: "day15", createdAt: "2026-12-15T08:00:00+08:00" },
      { date: "2026-12-17", content: "day17", createdAt: "2026-12-17T08:00:00+08:00" },
    ],
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "c16",
            committerDate: "2026-12-16T10:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });

  const lines = renderIm(model).split("\r\n");
  assert.deepStrictEqual(lines.slice(1, 5), ["- day15", "- missing", "- [p] c16", "- day17"]);
});

test("weekly 摘要英文处理 0/1/2 单复数，中文逐字节不变", () => {
  const previous = getLocale();
  try {
    setLocale("zh-CN");
    assert.strictEqual(
      weeklySummary({ days: 0, notes: 0, commits: 0 }),
      "共 0 天有记录：0 条笔记，0 条提交",
    );
    assert.strictEqual(
      weeklySummary({ days: 1, notes: 1, commits: 1 }),
      "共 1 天有记录：1 条笔记，1 条提交",
    );
    assert.strictEqual(
      weeklySummary({ days: 2, notes: 2, commits: 3 }),
      "共 2 天有记录：2 条笔记，3 条提交",
    );

    setLocale("en");
    assert.strictEqual(
      weeklySummary({ days: 0, notes: 0, commits: 0 }),
      "0 days with records: 0 notes, 0 commits",
    );
    assert.strictEqual(
      weeklySummary({ days: 1, notes: 1, commits: 1 }),
      "1 day with records: 1 note, 1 commit",
    );
    assert.strictEqual(
      weeklySummary({ days: 2, notes: 2, commits: 3 }),
      "2 days with records: 2 notes, 3 commits",
    );
  } finally {
    setLocale(previous);
  }
});

function modelOf({ period, days, foldedByKind = [], degraded = false }) {
  const noteCount = days.reduce((sum, day) => sum + day.notes.length, 0);
  const commitCount = days.reduce((sum, day) => sum + day.commits.length, 0);
  const foldedCount = foldedByKind.reduce((sum, item) => sum + item.count, 0);
  return {
    period,
    days,
    stats: {
      noteCount,
      commitCount,
      dayCount: days.length,
      foldedCount,
      foldedByKind,
    },
    warnings: [],
    degraded,
  };
}

function day(date, notes = [], commits = []) {
  return { date, notes, commits };
}

const DAY_PERIOD = {
  kind: "day",
  startDate: "2026-12-15",
  endDate: "2026-12-15",
  days: 1,
};

test("plain 冻结：单日笔记加提交", () => {
  const model = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [
          { order: 1, content: "A" },
          { order: 2, content: "B" },
        ],
        [{ order: 3, title: "C", tag: "", noiseKind: null }],
      ),
    ],
  });

  assert.strictEqual(renderReport(toDailyReportInput(model)), "1. A\r\n2. B\r\n3. C\r\n");
});

test("plain 冻结：单日仅笔记保留尾部空行", () => {
  const model = modelOf({
    period: DAY_PERIOD,
    days: [day("2026-12-15", [{ order: 1, content: "A" }])],
  });

  assert.strictEqual(renderReport(toDailyReportInput(model)), "1. A\r\n\r\n");
});

test("plain 冻结：单日仅提交", () => {
  const model = modelOf({
    period: DAY_PERIOD,
    days: [day("2026-12-15", [], [{ order: 1, title: "C", tag: "", noiseKind: null }])],
  });

  assert.strictEqual(renderReport(toDailyReportInput(model)), "1. C\r\n");
});

test("plain 冻结：区间两天每天从 1 重新编号", () => {
  const model = modelOf({
    period: { kind: "range", startDate: "2026-12-15", endDate: "2026-12-17", days: 3 },
    days: [
      day(
        "2026-12-15",
        [{ order: 1, content: "n1" }],
        [
          { order: 2, title: "w1", tag: "", noiseKind: null },
          { order: 3, title: "w2", tag: "", noiseKind: null },
        ],
      ),
      day("2026-12-17", [], [{ order: 4, title: "w3", tag: "", noiseKind: null }]),
    ],
  });

  assert.strictEqual(
    renderRangeReport(toRangeReportInput(model, "T")),
    "T\r\n【2026-12-15】\r\n1. n1\r\n2. w1\r\n3. w2\r\n【2026-12-17】\r\n1. w3\r\n",
  );
});

test("plain 默认日报保留晚于今天的提交", () => {
  const model = modelOf({
    period: { kind: "day", startDate: "2026-12-18", endDate: null, days: 1 },
    days: [
      day(
        "2026-12-18",
        [{ order: 1, content: "n" }],
        [{ order: 2, title: "w", tag: "", noiseKind: null }],
      ),
      day("2026-12-19", [], [{ order: 3, title: "future", tag: "", noiseKind: null }]),
    ],
  });

  assert.strictEqual(
    renderReport(toDailyReportInput(model)),
    "1. n\r\n2. w\r\n3. future\r\n",
  );
});

test("plain 默认日报按采集顺序输出跨项目的未来提交", () => {
  const model = modelOf({
    period: { kind: "day", startDate: "2026-12-18", endDate: null, days: 1 },
    days: [
      day(
        "2026-12-18",
        [],
        [
          { order: 1, title: "p1-today", tag: "", noiseKind: null },
          { order: 3, title: "p2-today", tag: "", noiseKind: null },
        ],
      ),
      day("2026-12-19", [], [{ order: 2, title: "p1-future", tag: "", noiseKind: null }]),
    ],
  });

  assert.strictEqual(
    renderReport(toDailyReportInput(model)),
    "1. p1-today\r\n2. p1-future\r\n3. p2-today\r\n",
  );
});

test("plain 不排序，模型内顺序即输出顺序", () => {
  const model = modelOf({
    period: { kind: "range", startDate: "2026-12-17", endDate: "2026-12-17", days: 1 },
    days: [
      day(
        "2026-12-17",
        [
          { order: 1, content: "z" },
          { order: 2, content: "a" },
        ],
        [{ order: 3, title: "z", tag: "", noiseKind: null }],
      ),
    ],
  });

  assert.strictEqual(
    renderRangeReport(toRangeReportInput(model, "T")),
    "T\r\n【2026-12-17】\r\n1. z\r\n2. a\r\n3. z\r\n",
  );
});

test("plain 通过 labels 渲染合并标签", () => {
  const model = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [],
        [
          { order: 1, title: "m1", tag: "merge", noiseKind: null },
          { order: 2, title: "m2", tag: "merge-conflict", noiseKind: null },
        ],
      ),
    ],
  });

  assert.strictEqual(
    renderReport(toDailyReportInput(model)),
    "1. m1（合并）\r\n2. m2（可能含冲突解决的合并）\r\n",
  );
});

test("plain 在 --show-noise 前后只差噪音项与折叠提示", () => {
  const hidden = modelOf({
    period: { kind: "range", startDate: "2026-12-16", endDate: "2026-12-16", days: 1 },
    days: [
      day("2026-12-16", [], [{ order: 1, title: "w1", tag: "", noiseKind: null }]),
    ],
  });
  const shown = modelOf({
    period: { kind: "range", startDate: "2026-12-16", endDate: "2026-12-16", days: 1 },
    days: [
      day(
        "2026-12-16",
        [],
        [
          { order: 1, title: "w1", tag: "", noiseKind: null },
          { order: 2, title: "snap", tag: "", noiseKind: "snapshot" },
        ],
      ),
    ],
    foldedByKind: [{ kind: "snapshot", count: 1 }],
  });

  const hiddenText = renderRangeReport(toRangeReportInput(hidden, "T"));
  const shownText = renderRangeReport(toRangeReportInput(shown, "T"));
  assert.strictEqual(hiddenText, "T\r\n【2026-12-16】\r\n1. w1\r\n");
  assert.strictEqual(shownText, "T\r\n【2026-12-16】\r\n1. w1\r\n2. snap（自动快照）\r\n");
  assert.strictEqual(
    buildFoldedHint(shown),
    "已折叠 1 条噪音：自动快照 1（用 work-report report --show-noise 查看）",
  );
  assert.strictEqual(
    buildFoldedHint(
      modelOf({
        period: DAY_PERIOD,
        days: [],
        foldedByKind: [
          { kind: "snapshot", count: 1 },
          { kind: "empty", count: 1 },
        ],
      }),
    ),
    "已折叠 2 条噪音：自动快照 1、空提交 1（用 work-report report --show-noise 查看）",
  );
});

function prepareDaily() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
  support.commit(dir, "a.txt", "补冒烟测试");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "梳理测试范围"]);
  return dir;
}

function prepareNoisy() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, {
    author: "traeagent",
    remote: "https://github.com/fireMan-34/work-report.git",
  });
  support.commit(dir, "a.txt", "真实工作提交", "2026-12-16T10:00:00+08:00");
  support.commit(dir, "b.txt", "feat: update workspace", "2026-12-16T12:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  return dir;
}

test("report --stdout 与默认分隔线包装保持字符级输出", () => {
  const dir = prepareDaily();
  try {
    const body = "1. 梳理测试范围\r\n2. work-report：补冒烟测试\r\n";

    const stdoutResult = support.runCli(dir, ["report", "--stdout"]);
    assert.strictEqual(stdoutResult.status, 0, stdoutResult.stderr);
    assert.strictEqual(stdoutResult.stdout, body);
    assert.strictEqual(stdoutResult.stderr, "");

    const wrapped = support.runCli(dir, ["report", "--no-clipboard"]);
    assert.strictEqual(wrapped.status, 0, wrapped.stderr);
    const bar = "=".repeat(40);
    assert.strictEqual(wrapped.stdout, `\n${bar}\n${body}\n${bar}\n`);
  } finally {
    support.cleanup(dir);
  }
});

test("report --show-noise 前后差异与折叠提示保持不变", () => {
  const dir = prepareNoisy();
  try {
    const hidden = support.runCli(dir, ["report", RANGE, "--stdout"]);
    assert.strictEqual(hidden.status, 0, hidden.stderr);
    assert.ok(hidden.stdout.includes("work-report：真实工作提交"), hidden.stdout);
    assert.ok(!hidden.stdout.includes("自动快照"), hidden.stdout);
    assert.strictEqual(
      hidden.stderr,
      "已折叠 1 条噪音：自动快照 1（用 work-report report --show-noise 查看）\n",
    );

    const shown = support.runCli(dir, ["report", RANGE, "--stdout", "--show-noise"]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.ok(
      shown.stdout.includes("work-report：feat: update workspace（自动快照）"),
      shown.stdout,
    );
    assert.strictEqual(shown.stderr, "");
  } finally {
    support.cleanup(dir);
  }
});

function pad(value) {
  return String(value).padStart(2, "0");
}

// 构造带显式时区的本地“明天”时间，避免 CI 使用 UTC 时跨日误判
function localTomorrowAt(hour) {
  const date = new Date();
  date.setHours(hour, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const zone = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:00:00${zone}`;
}

test("默认 report 保留明天的提交，指定今天时不包含", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
    support.commit(dir, "future.txt", "明日提交", localTomorrowAt(12));
    support.runCli(dir, ["git", "add"]);
    support.runCli(dir, ["note", "add", "今日笔记"]);

    const daily = support.runCli(dir, ["report", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(daily.stdout, "1. 今日笔记\r\n2. work-report：明日提交\r\n");

    const today = formatDateKey(new Date());
    const scoped = support.runCli(dir, ["report", today, "--stdout"]);
    assert.strictEqual(scoped.status, 0, scoped.stderr);
    assert.strictEqual(
      scoped.stdout,
      `${today} 工作日报\r\n【${today}】\r\n1. 今日笔记\r\n`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("plain 空主题：单日与区间提交补「（无主题）」占位", () => {
  const single = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [],
        [{ order: 1, title: "p：", subject: "", tag: "", noiseKind: null }],
      ),
    ],
  });
  assert.strictEqual(renderReport(toDailyReportInput(single)), "1. p：（无主题）\r\n");

  const range = modelOf({
    period: { kind: "range", startDate: "2026-12-15", endDate: "2026-12-17", days: 3 },
    days: [
      day(
        "2026-12-15",
        [{ order: 1, content: "n1" }],
        [{ order: 2, title: "p：", subject: "", tag: "", noiseKind: null }],
      ),
      day("2026-12-17", [], [{ order: 3, title: "q：", subject: "", tag: "", noiseKind: null }]),
    ],
  });
  assert.strictEqual(
    renderRangeReport(toRangeReportInput(range, "T")),
    "T\r\n【2026-12-15】\r\n1. n1\r\n2. p：（无主题）\r\n【2026-12-17】\r\n1. q：（无主题）\r\n",
  );
});

test("plain 空主题：合并与空提交只输出既有标签，不叠加占位", () => {
  const merged = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [],
        [{ order: 1, title: "p：", subject: "", tag: "merge", noiseKind: null }],
      ),
    ],
  });
  assert.strictEqual(renderReport(toDailyReportInput(merged)), "1. p：（合并）\r\n");

  const empty = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [],
        [{ order: 1, title: "p：", subject: "", tag: "", noiseKind: "empty" }],
      ),
    ],
  });
  assert.strictEqual(renderReport(toDailyReportInput(empty)), "1. p：（空提交）\r\n");
});

test("plain 空主题：en 占位为（No subject）", () => {
  const previous = getLocale();
  try {
    setLocale("en");
    const model = modelOf({
      period: DAY_PERIOD,
      days: [
        day(
          "2026-12-15",
          [],
          [{ order: 1, title: "p：", subject: "", tag: "", noiseKind: null }],
        ),
      ],
    });
    assert.strictEqual(renderReport(toDailyReportInput(model)), "1. p：（No subject）\r\n");
  } finally {
    setLocale(previous);
  }
});

test("im 与 weekly 空主题：行内补占位", () => {
  const model = buildReportModel({
    period: { kind: "day", startDate: "2026-12-15", endDate: "2026-12-15", days: 1 },
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "",
            committerDate: "2026-12-15T10:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });

  assert.strictEqual(renderIm(model), "12-15 工作日报\r\n- [p] （无主题）\r\n");
  assert.strictEqual(
    renderWeekly({ model, title: "T" }),
    "T\r\n共 1 天有记录：0 条笔记，1 条提交\r\n12-15 周二\r\n1. （无主题）\r\n",
  );
});

test("report week 输出不变，--view 非法值退出 2", () => {
  const dir = prepareDaily();
  try {
    const week = resolvePeriod("week");
    const expected =
      `${week.title}\r\n【${formatDateKey(new Date())}】\r\n` +
      "1. 梳理测试范围\r\n2. work-report：补冒烟测试\r\n";

    const result = support.runCli(dir, ["report", "week", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout, expected);
    assert.strictEqual(result.stderr, "");

    const unsupported = support.runCli(dir, ["report", "week", "--view", "bogus"]);
    assert.strictEqual(unsupported.status, 2);
    assert.strictEqual(unsupported.stdout, "");
    assert.ok(unsupported.stderr.includes("不支持的视图"), unsupported.stderr);
  } finally {
    support.cleanup(dir);
  }
});

const S1 = "第一行\n- 子项一\n- 子项二";
const S2 = "首行\n  - 子级符号";
const S3 = "- 首行列表符";
const S4 = "A\n\n- B\n- C";
const S5 = "尾空格  \n下一行\t";
const S6 = "CRLF\r\n- X";

test("plain 日报：笔记续行按编号宽度缩进，S1–S6", () => {
  const model = modelOf({
    period: DAY_PERIOD,
    days: [
      day(
        "2026-12-15",
        [
          { order: 1, content: S1 },
          { order: 2, content: S2 },
          { order: 3, content: S3 },
          { order: 4, content: S4 },
          { order: 5, content: S5 },
          { order: 6, content: S6 },
        ],
        [{ order: 7, title: "C", tag: "", noiseKind: null }],
      ),
    ],
  });

  assert.strictEqual(
    renderReport(toDailyReportInput(model)),
    "1. 第一行\n   - 子项一\n   - 子项二\r\n" +
      "2. 首行\n     - 子级符号\r\n" +
      "3. - 首行列表符\r\n" +
      "4. A\n\n   - B\n   - C\r\n" +
      "5. 尾空格  \n   下一行\t\r\n" +
      "6. CRLF\n   - X\r\n" +
      "7. C\r\n",
  );
});

test("plain 日报：第 10 项起前缀宽度 4", () => {
  const notes = Array.from({ length: 10 }, (_, i) => ({
    order: i + 1,
    content: `笔记${i + 1}\n续行${i + 1}`,
  }));
  const model = modelOf({ period: DAY_PERIOD, days: [day("2026-12-15", notes)] });
  const lines = renderReport(toDailyReportInput(model)).split("\r\n");

  assert.strictEqual(lines[0], "1. 笔记1\n   续行1");
  assert.strictEqual(lines[8], "9. 笔记9\n   续行9");
  assert.strictEqual(lines[9], "10. 笔记10\n    续行10");
  assert.strictEqual(lines[10], "");
});

test("plain 区间：笔记续行缩进，提交行不动", () => {
  const model = modelOf({
    period: { kind: "range", startDate: "2026-12-15", endDate: "2026-12-17", days: 3 },
    days: [
      day(
        "2026-12-15",
        [
          { order: 1, content: S1 },
          { order: 2, content: S4 },
        ],
        [{ order: 3, title: "w1", tag: "", noiseKind: null }],
      ),
      day("2026-12-17", [{ order: 4, content: S3 }]),
    ],
  });

  assert.strictEqual(
    renderRangeReport(toRangeReportInput(model, "T")),
    "T\r\n【2026-12-15】\r\n" +
      "1. 第一行\n   - 子项一\n   - 子项二\r\n" +
      "2. A\n\n   - B\n   - C\r\n" +
      "3. w1\r\n" +
      "【2026-12-17】\r\n" +
      "1. - 首行列表符\r\n",
  );
});

test("im 视图：笔记续行缩进 2，提交行不动", () => {
  const model = buildReportModel({
    period: { kind: "day", startDate: "2026-12-15", endDate: "2026-12-15", days: 1 },
    notes: [
      { date: "2026-12-15", content: S1, createdAt: "2026-12-15T08:00:00+08:00" },
      { date: "2026-12-15", content: S3, createdAt: "2026-12-15T09:00:00+08:00" },
      { date: "2026-12-15", content: S5, createdAt: "2026-12-15T11:00:00+08:00" },
    ],
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "c",
            committerDate: "2026-12-15T10:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });

  assert.strictEqual(
    renderIm(model),
    "12-15 工作日报\r\n" +
      "- 第一行\n  - 子项一\n  - 子项二\r\n" +
      "- - 首行列表符\r\n" +
      "- [p] c\r\n" +
      "- 尾空格  \n  下一行\t\r\n",
  );
});

test("weekly 视图：笔记续行按编号宽度缩进，提交行不动", () => {
  const model = buildReportModel({
    period: { kind: "day", startDate: "2026-12-15", endDate: "2026-12-15", days: 1 },
    notes: [
      { date: "2026-12-15", content: S2, createdAt: "2026-12-15T08:00:00+08:00" },
      { date: "2026-12-15", content: S6, createdAt: "2026-12-15T09:00:00+08:00" },
    ],
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "c",
            committerDate: "2026-12-15T10:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });

  assert.strictEqual(
    renderWeekly({ model, title: "T" }),
    "T\r\n共 1 天有记录：2 条笔记，1 条提交\r\n12-15 周二\r\n" +
      "1. 首行\n     - 子级符号\r\n" +
      "2. CRLF\n   - X\r\n" +
      "3. c\r\n",
  );
});

test("plain 区间：S2/S5/S6 续行缩进与提交行原样", () => {
  const model = modelOf({
    period: { kind: "range", startDate: "2026-12-15", endDate: "2026-12-17", days: 3 },
    days: [
      day(
        "2026-12-15",
        [
          { order: 1, content: S2 },
          { order: 2, content: S5 },
        ],
        [{ order: 3, title: "w1", tag: "", noiseKind: null }],
      ),
      day("2026-12-17", [{ order: 4, content: S6 }]),
    ],
  });

  assert.strictEqual(
    renderRangeReport(toRangeReportInput(model, "T")),
    "T\r\n【2026-12-15】\r\n" +
      "1. 首行\n     - 子级符号\r\n" +
      "2. 尾空格  \n   下一行\t\r\n" +
      "3. w1\r\n" +
      "【2026-12-17】\r\n" +
      "1. CRLF\n   - X\r\n",
  );
});

const MATRIX = [S1, S2, S3, S4, S5, S6];

function multilineModel() {
  return buildReportModel({
    period: { kind: "day", startDate: "2026-12-15", endDate: "2026-12-15", days: 1 },
    notes: MATRIX.map((content, index) => ({
      date: "2026-12-15",
      content,
      createdAt: `2026-12-15T08:0${index}:00+08:00`,
    })),
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "c",
            committerDate: "2026-12-15T12:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });
}

test("im 视图：S1–S6 全量续行缩进 2，提交行不动", () => {
  assert.strictEqual(
    renderIm(multilineModel()),
    "12-15 工作日报\r\n" +
      "- 第一行\n  - 子项一\n  - 子项二\r\n" +
      "- 首行\n    - 子级符号\r\n" +
      "- - 首行列表符\r\n" +
      "- A\n\n  - B\n  - C\r\n" +
      "- 尾空格  \n  下一行\t\r\n" +
      "- CRLF\n  - X\r\n" +
      "- [p] c\r\n",
  );
});

test("weekly 视图：S1–S6 全量续行按编号宽度缩进，提交行不动", () => {
  assert.strictEqual(
    renderWeekly({ model: multilineModel(), title: "T" }),
    "T\r\n共 1 天有记录：6 条笔记，1 条提交\r\n12-15 周二\r\n" +
      "1. 第一行\n   - 子项一\n   - 子项二\r\n" +
      "2. 首行\n     - 子级符号\r\n" +
      "3. - 首行列表符\r\n" +
      "4. A\n\n   - B\n   - C\r\n" +
      "5. 尾空格  \n   下一行\t\r\n" +
      "6. CRLF\n   - X\r\n" +
      "7. c\r\n",
  );
});
