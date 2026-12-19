const assert = require("node:assert");
const { test } = require("node:test");

const i18n = require("../src/i18n");
const { buildReportJson } = require("../src/domain/report-json");
const { buildReportModel } = require("../src/domain/report-model");

const PERIOD = {
  kind: "range",
  startDate: "2026-12-15",
  endDate: "2026-12-17",
  days: 3,
};

const DATA = {
  defaultIdentityId: "id_default1",
  identities: [
    { id: "id_default1", name: "Alice", email: "alice@example.com", label: "" },
    { id: "id_other123", name: "Bob", email: "", label: "bot" },
  ],
  repoBindings: { "/tmp/p": ["id_default1"] },
};

const PROJECTS = [
  {
    path: "/tmp/p",
    name: "work-report",
    identity: {
      source: "config",
      ids: [],
      authors: [{ name: "Alice", email: "alice@example.com" }],
      exact: true,
    },
  },
];

function makeModel() {
  return buildReportModel({
    period: PERIOD,
    notes: [
      { date: "2026-12-15", createdAt: "2026-12-15T08:00:00+08:00", content: "note-a" },
    ],
    projects: [
      {
        name: "work-report",
        commits: [
          {
            hash: "h1",
            subject: "commit-a",
            committerDate: "2026-12-15T09:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
          {
            hash: "h2",
            subject: "snapshot",
            committerDate: "2026-12-16T10:00:00+08:00",
            tag: "",
            noiseKind: "snapshot",
          },
          {
            hash: "h3",
            subject: "empty",
            committerDate: "2026-12-17T11:00:00+08:00",
            tag: "merge",
            noiseKind: "empty",
          },
        ],
      },
    ],
    folded: [{ kind: "snapshot" }, { kind: "empty" }],
    warnings: [{ code: "IDENTITY_ALL_AUTHORS", params: { path: "/tmp/p" } }],
    degraded: true,
  });
}

test("buildReportJson 输出 schemaVersion 1 的白名单结构", () => {
  const json = buildReportJson({ model: makeModel(), data: DATA, projects: PROJECTS });

  assert.deepStrictEqual(Object.keys(json), [
    "schemaVersion",
    "period",
    "identity",
    "projects",
    "days",
    "stats",
    "warnings",
    "degraded",
  ]);
  assert.strictEqual(json.schemaVersion, 1);
  assert.ok(!("generatedAt" in json));
  assert.deepStrictEqual(json.period, {
    kind: "range",
    startDate: "2026-12-15",
    endDate: "2026-12-17",
    days: 3,
  });
  assert.strictEqual(json.period.title, undefined);
  assert.deepStrictEqual(json.identity, {
    defaultIdentityId: "id_default1",
    identities: [
      { id: "id_default1", name: "Alice", email: "alice@example.com", label: "" },
      { id: "id_other123", name: "Bob", email: "", label: "bot" },
    ],
    repoBindings: { "/tmp/p": ["id_default1"] },
  });
  assert.deepStrictEqual(json.projects, [
    {
      path: "/tmp/p",
      name: "work-report",
      identity: {
        source: "config",
        ids: [],
        authors: [{ name: "Alice", email: "alice@example.com" }],
        exact: true,
      },
    },
  ]);
  assert.strictEqual(json.degraded, true);
});

test("buildReportJson 的 items 恒含噪音并用 noise 标识", () => {
  const json = buildReportJson({ model: makeModel(), data: DATA, projects: PROJECTS });

  assert.deepStrictEqual(
    json.days.map((day) => day.date),
    ["2026-12-15", "2026-12-16", "2026-12-17"],
  );

  const items = json.days.flatMap((day) => day.items);
  const noise = items.filter((item) => item.type === "commit" && item.noise);
  assert.deepStrictEqual(
    noise.map((item) => [item.subject, item.noise]),
    [
      ["snapshot", "snapshot"],
      ["empty", "empty"],
    ],
  );

  const note = items.find((item) => item.type === "note");
  assert.deepStrictEqual(Object.keys(note), ["type", "order", "at", "content"]);
  assert.strictEqual(note.content, "note-a");

  const commit = items.find((item) => item.subject === "commit-a");
  assert.deepStrictEqual(Object.keys(commit), [
    "type",
    "order",
    "at",
    "hash",
    "project",
    "subject",
    "tag",
    "noise",
  ]);
  assert.strictEqual(commit.noise, null);
  assert.strictEqual(commit.project, "work-report");
  assert.strictEqual(commit.hash, "h1");
});

test("buildReportJson 不输出 timelineAt，缺时间笔记 at 保持 0", () => {
  const model = buildReportModel({
    period: PERIOD,
    notes: [{ date: "2026-12-16", content: "no-time" }],
  });
  const json = buildReportJson({ model, data: DATA, projects: PROJECTS });

  const note = json.days[0].items.find((item) => item.type === "note");
  assert.deepStrictEqual(Object.keys(note), ["type", "order", "at", "content"]);
  assert.strictEqual(note.at, 0);
  assert.ok(!JSON.stringify(json).includes("timelineAt"));
});

test("buildReportJson 统计与警告使用稳定编码", () => {
  const json = buildReportJson({ model: makeModel(), data: DATA, projects: PROJECTS });

  assert.deepStrictEqual(json.stats, {
    dayCount: 3,
    noteCount: 1,
    commitCount: 3,
    noiseCount: 2,
    noiseByKind: [
      { kind: "snapshot", count: 1 },
      { kind: "empty", count: 1 },
    ],
  });
  assert.deepStrictEqual(json.warnings, [
    { code: "IDENTITY_ALL_AUTHORS", params: { path: "/tmp/p" } },
  ]);
});

test("空主题提交在 JSON 中 subject 为空串，噪声音义与键集不变", () => {
  const model = buildReportModel({
    period: PERIOD,
    projects: [
      {
        name: "p",
        commits: [
          {
            hash: "h1",
            subject: "",
            committerDate: "2026-12-15T09:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
          {
            hash: "h2",
            subject: "",
            committerDate: "2026-12-16T10:00:00+08:00",
            tag: "",
            noiseKind: "empty",
          },
        ],
      },
    ],
    folded: [{ kind: "empty" }],
  });

  const json = buildReportJson({ model, data: DATA, projects: PROJECTS });
  const items = json.days.flatMap((day) => day.items);
  assert.deepStrictEqual(
    items.map((item) => [item.subject, item.noise]),
    [
      ["", null],
      ["", "empty"],
    ],
  );
  assert.deepStrictEqual(Object.keys(items[0]), [
    "type",
    "order",
    "at",
    "hash",
    "project",
    "subject",
    "tag",
    "noise",
  ]);
  assert.strictEqual(json.stats.noiseCount, 1);

  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const zh = JSON.stringify(buildReportJson({ model, data: DATA, projects: PROJECTS }));
    i18n.setLocale("en");
    const en = JSON.stringify(buildReportJson({ model, data: DATA, projects: PROJECTS }));

    assert.strictEqual(zh, en);
    assert.ok(!/[\u3400-\u9fff]/.test(zh), zh);
  } finally {
    i18n.setLocale(before);
  }
});

test("buildReportJson 与 locale 无关且不含本地化字符串", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const zh = JSON.stringify(buildReportJson({ model: makeModel(), data: DATA, projects: PROJECTS }));
    i18n.setLocale("en");
    const en = JSON.stringify(buildReportJson({ model: makeModel(), data: DATA, projects: PROJECTS }));

    assert.strictEqual(zh, en);
    assert.ok(!/[\u3400-\u9fff]/.test(zh), zh);
  } finally {
    i18n.setLocale(before);
  }
});
