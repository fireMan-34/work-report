const assert = require("node:assert");
const { test } = require("node:test");

const { buildReportModel } = require("../src/domain/report-model");

const PERIOD = {
  kind: "range",
  startDate: "2026-12-15",
  endDate: "2026-12-17",
  days: 3,
};

function commit(overrides = {}) {
  return {
    hash: "h1",
    subject: "w1",
    committerDate: "2026-12-15T12:00:00+08:00",
    tag: "",
    noiseKind: null,
    ...overrides,
  };
}

test("笔记缺 createdAt 时 timelineAt 落在当天 00:00，at 保持 0", () => {
  const model = buildReportModel({
    period: PERIOD,
    notes: [
      { date: "2026-12-16", content: "no-time" },
      { date: "2026-12-17", content: "bad-time", createdAt: "not-a-date" },
      { date: "2026-12-15", content: "with-time", createdAt: "2026-12-15T08:00:00+08:00" },
    ],
  });

  const byContent = new Map(model.events.map((event) => [event.content, event]));
  assert.strictEqual(byContent.get("no-time").at, 0);
  assert.strictEqual(byContent.get("no-time").timelineAt, new Date(2026, 11, 16).getTime());
  assert.strictEqual(byContent.get("bad-time").at, 0);
  assert.strictEqual(byContent.get("bad-time").timelineAt, new Date(2026, 11, 17).getTime());
  assert.strictEqual(byContent.get("with-time").timelineAt, byContent.get("with-time").at);
});

test("buildReportModel 只保留区间内日期并按日期升序分组", () => {
  const model = buildReportModel({
    period: PERIOD,
    notes: [
      { date: "2026-12-17", content: "n2" },
      { date: "2026-12-15", content: "n1" },
      { date: "2026-12-01", content: "out" },
    ],
    projects: [
      {
        name: "p",
        commits: [
          commit({ hash: "h1", subject: "w1", committerDate: "2026-12-15T12:00:00+08:00" }),
          commit({ hash: "h2", subject: "w2", committerDate: "2026-12-17T12:00:00+08:00" }),
          commit({ hash: "h3", subject: "out", committerDate: "2026-12-20T12:00:00+08:00" }),
        ],
      },
    ],
  });

  assert.deepStrictEqual(
    model.days.map((day) => day.date),
    ["2026-12-15", "2026-12-17"],
  );
  assert.deepStrictEqual(model.days[0].notes, [{ order: 2, content: "n1" }]);
  assert.deepStrictEqual(model.days[0].commits, [
    { order: 3, title: "p：w1", subject: "w1", tag: "", noiseKind: null },
  ]);
  assert.deepStrictEqual(model.days[1].notes, [{ order: 1, content: "n2" }]);
  assert.deepStrictEqual(model.days[1].commits, [
    { order: 4, title: "p：w2", subject: "w2", tag: "", noiseKind: null },
  ]);
  assert.deepStrictEqual(model.stats, {
    noteCount: 2,
    commitCount: 2,
    dayCount: 2,
    foldedCount: 0,
    foldedByKind: [],
  });
});

test("buildReportModel 默认日报不设提交上界，但笔记仍截止当日", () => {
  const model = buildReportModel({
    period: {
      kind: "day",
      startDate: "2026-12-18",
      endDate: null,
      notesEndDate: "2026-12-18",
      days: 1,
    },
    notes: [
      { date: "2026-12-18", content: "today" },
      { date: "2026-12-19", content: "future-note" },
      { date: "2026-12-17", content: "past-note" },
    ],
    projects: [
      {
        name: "p",
        commits: [
          commit({ hash: "h1", subject: "today", committerDate: "2026-12-18T10:00:00+08:00" }),
          commit({ hash: "h2", subject: "future", committerDate: "2026-12-19T10:00:00+08:00" }),
        ],
      },
    ],
  });

  assert.strictEqual(model.period.endDate, null);
  assert.deepStrictEqual(
    model.days.map((day) => day.date),
    ["2026-12-18", "2026-12-19"],
  );
  assert.deepStrictEqual(model.days[0].notes, [{ order: 1, content: "today" }]);
  assert.deepStrictEqual(model.days[1].notes, []);
  assert.strictEqual(model.days[1].commits[0].title, "p：future");
  assert.strictEqual(model.stats.noteCount, 1);
  assert.strictEqual(model.stats.commitCount, 2);
});

test("buildReportModel order 按采集顺序全局自增", () => {
  const model = buildReportModel({
    period: PERIOD,
    notes: [
      { date: "2026-12-17", content: "n2" },
      { date: "2026-12-15", content: "n1" },
    ],
    projects: [
      {
        name: "a",
        commits: [commit({ hash: "h1", committerDate: "2026-12-15T09:00:00+08:00" })],
      },
      {
        name: "b",
        commits: [commit({ hash: "h2", committerDate: "2026-12-17T09:00:00+08:00" })],
      },
    ],
  });

  const orders = model.days.flatMap((day) => [
    ...day.notes.map((note) => note.order),
    ...day.commits.map((item) => item.order),
  ]);
  assert.deepStrictEqual(orders, [2, 3, 1, 4]);
  assert.strictEqual(model.days[0].notes[0].order, 2);
  assert.strictEqual(model.days[1].notes[0].order, 1);
});

test("buildReportModel 保留 tag 与 noiseKind 编码", () => {
  const model = buildReportModel({
    period: PERIOD,
    projects: [
      {
        name: "p",
        commits: [
          commit({ hash: "h1", tag: "merge" }),
          commit({ hash: "h2", tag: "merge-conflict", noiseKind: "snapshot" }),
        ],
      },
    ],
  });

  assert.strictEqual(model.days[0].commits[0].tag, "merge");
  assert.strictEqual(model.days[0].commits[0].noiseKind, null);
  assert.strictEqual(model.days[0].commits[1].tag, "merge-conflict");
  assert.strictEqual(model.days[0].commits[1].noiseKind, "snapshot");
});

test("buildReportModel 空主题提交进入模型，title 为「p：」且 subject 保持空串", () => {
  const model = buildReportModel({
    period: PERIOD,
    projects: [
      {
        name: "p",
        commits: [commit({ hash: "h1", subject: "", committerDate: "2026-12-15T12:00:00+08:00" })],
      },
    ],
  });

  assert.deepStrictEqual(model.days[0].commits, [
    { order: 1, title: "p：", subject: "", tag: "", noiseKind: null },
  ]);
  assert.strictEqual(model.events[0].subject, "");
  assert.strictEqual(model.events[0].title, "p：");
});

test("buildReportModel 跳过无法解析的提交时间", () => {
  const model = buildReportModel({
    period: PERIOD,
    projects: [
      {
        name: "p",
        commits: [
          commit({ hash: "h1", committerDate: "not-a-date" }),
          commit({ hash: "h2", committerDate: "", subject: "w2" }),
        ],
      },
    ],
  });

  assert.deepStrictEqual(model.days, []);
  assert.strictEqual(model.stats.commitCount, 0);
});

test("buildReportModel 按首次出现顺序汇总折叠类型", () => {
  const model = buildReportModel({
    period: PERIOD,
    folded: [
      { kind: "snapshot", label: "自动快照" },
      { kind: "empty", label: "空提交" },
      { kind: "snapshot", label: "自动快照" },
    ],
  });

  assert.deepStrictEqual(model.stats.foldedByKind, [
    { kind: "snapshot", count: 2 },
    { kind: "empty", count: 1 },
  ]);
  assert.strictEqual(model.stats.foldedCount, 3);
});

test("buildReportModel 透传 warnings 与 degraded", () => {
  const warnings = [{ code: "IDENTITY_ALL_AUTHORS", params: { path: "/tmp/repo" } }];
  const model = buildReportModel({ period: PERIOD, warnings, degraded: true });

  assert.deepStrictEqual(model.warnings, warnings);
  assert.notStrictEqual(model.warnings, warnings);
  assert.strictEqual(model.degraded, true);
});

test("buildReportModel 空采集结果返回空模型", () => {
  const model = buildReportModel({ period: PERIOD });

  assert.deepStrictEqual(model.days, []);
  assert.deepStrictEqual(model.stats, {
    noteCount: 0,
    commitCount: 0,
    dayCount: 0,
    foldedCount: 0,
    foldedByKind: [],
  });
  assert.deepStrictEqual(model.warnings, []);
  assert.strictEqual(model.degraded, false);
});

test("buildReportModel 不生成任何本地化字符串", () => {
  const model = buildReportModel({
    period: PERIOD,
    notes: [{ date: "2026-12-15", content: "A" }],
    projects: [{ name: "p", commits: [commit({ subject: "B", tag: "merge" })] }],
    folded: [{ kind: "snapshot" }],
    warnings: [{ code: "IDENTITY_ALL_AUTHORS", params: { path: "/repo" } }],
  });

  assert.strictEqual(model.period.title, undefined);
  assert.ok(!/[\u3400-\u9fff]/.test(JSON.stringify(model)), JSON.stringify(model));
});
