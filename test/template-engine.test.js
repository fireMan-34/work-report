const assert = require("node:assert");
const { test } = require("node:test");

const { buildReportJson } = require("../src/domain/report-json");
const { buildReportModel } = require("../src/domain/report-model");
const {
  TEMPLATE_SCHEMA,
  TEMPLATE_DATA_KEYS,
  RESERVED_KEYS,
  resolveTemplatePath,
  candidatesFor,
  suggestField,
  validateJsonShape,
  assertJsonShape,
} = require("../src/domain/template/schema");
const { buildTemplateData } = require("../src/domain/template/data");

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

function makeModel(overrides = {}) {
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
    ...overrides,
  });
}

function makeJson(model = makeModel()) {
  return buildReportJson({ model, data: DATA, projects: PROJECTS });
}

function collectPaths(node, prefix, out) {
  if (node.type === "object") {
    if (prefix) out.add(prefix);
    for (const field of node.fields) {
      const path = prefix ? `${prefix}.${field.name}` : field.name;
      collectPaths(field, path, out);
    }
    return;
  }

  if (node.type === "array") {
    out.add(prefix);
    collectPaths(node.element, `${prefix}[]`, out);
    return;
  }

  if (node.type === "union") {
    out.add(prefix);
    for (const variant of node.variants) {
      for (const field of variant.fields) {
        collectPaths(field, `${prefix}.${field.name}`, out);
      }
    }
    return;
  }

  out.add(prefix);
}

function itemVariants() {
  const items = TEMPLATE_SCHEMA.fields
    .find((field) => field.name === "days")
    .element.fields.find((field) => field.name === "items").element;
  const namesOf = (value) =>
    items.variants.find((variant) => variant.value === value).fields.map((field) => field.name);
  return { note: namesOf("note"), commit: namesOf("commit") };
}

test("白名单每个字段都能解析", () => {
  const paths = new Set();
  collectPaths(TEMPLATE_SCHEMA, "", paths);

  assert.ok(paths.has("schemaVersion"));
  assert.ok(paths.has("period.endDate"));
  assert.ok(paths.has("identity.repoBindings"));
  assert.ok(paths.has("days[].items[].content"));
  assert.ok(paths.has("days[].items[].hash"));
  assert.ok(paths.has("stats.noiseByKind[].count"));
  assert.ok(paths.has("warnings[].params"));

  for (const path of paths) {
    const resolved = resolveTemplatePath(path);
    assert.strictEqual(resolved.ok, true, `${path} 解析失败：${resolved.code}`);
  }
});

test("period.endDate 为 string|null，其余必填字段不能为 null", () => {
  const endDate = resolveTemplatePath("period.endDate");
  assert.strictEqual(endDate.ok, true);
  assert.strictEqual(endDate.field.type, "string");
  assert.strictEqual(endDate.field.nullable, true);
  assert.strictEqual(endDate.field.optional, false);

  const startDate = resolveTemplatePath("period.startDate");
  assert.strictEqual(startDate.field.nullable, false);
});

test("保留键出现在任何路径段都拒绝", () => {
  for (const key of RESERVED_KEYS) {
    assert.strictEqual(resolveTemplatePath(key).code, "RESERVED_KEY");
    assert.strictEqual(resolveTemplatePath(`days[].${key}`).code, "RESERVED_KEY");
    assert.strictEqual(resolveTemplatePath(`identity.${key}`).code, "RESERVED_KEY");
  }
});

test("非法路径语法、运算符、函数调用与空格全部拒绝", () => {
  const rejected = {
    "../period": "SYNTAX",
    ".period": "SYNTAX",
    "period.": "SYNTAX",
    "period..endDate": "SYNTAX",
    "period. endDate": "SYNTAX",
    "days[].items[].content ": "SYNTAX",
    "days[0]": "SYNTAX",
    "period.startDate + 1": "SYNTAX",
    "stats.dayCount*2": "SYNTAX",
    "days.map(x)": "SYNTAX",
    "period||identity": "SYNTAX",
    "days.length": "EXPECTED_INDEX",
    "days[][]": "NOT_ARRAY",
    "period[].kind": "NOT_ARRAY",
    "period.kind.value": "NOT_OBJECT",
    "noSuchRoot": "UNKNOWN_FIELD",
  };

  for (const [path, code] of Object.entries(rejected)) {
    const resolved = resolveTemplatePath(path);
    assert.strictEqual(resolved.ok, false, `${path} 不应解析成功`);
    assert.strictEqual(resolved.code, code, `${path} 错误码不符`);
  }
});

test("动态键映射只允许整体访问，下钻报 OPEN_MAP", () => {
  assert.strictEqual(resolveTemplatePath("warnings[].params").ok, true);
  assert.strictEqual(resolveTemplatePath("warnings[].code").ok, true);
  assert.strictEqual(resolveTemplatePath("warnings[].params.path").code, "OPEN_MAP");
  assert.strictEqual(resolveTemplatePath("identity.repoBindings").ok, true);
  assert.strictEqual(resolveTemplatePath("identity.repoBindings.key").code, "OPEN_MAP");
  assert.deepStrictEqual(candidatesFor("warnings[].params"), []);
});

test("days[].items[] 为联合类型，两侧字段 optional 且可静态访问", () => {
  const variants = itemVariants();
  assert.deepStrictEqual(variants.note, ["type", "order", "at", "content"]);
  assert.deepStrictEqual(variants.commit, [
    "type",
    "order",
    "at",
    "hash",
    "project",
    "subject",
    "tag",
    "noise",
  ]);
  assert.ok(!variants.note.includes("hash"));
  assert.ok(!variants.commit.includes("content"));

  for (const name of new Set([...variants.note, ...variants.commit])) {
    const resolved = resolveTemplatePath(`days[].items[].${name}`);
    assert.strictEqual(resolved.ok, true, name);
    assert.strictEqual(resolved.field.optional, true, name);
  }
});

test("拼写建议同根前缀优先且不误报", () => {
  assert.strictEqual(suggestField("periiod"), "period");
  assert.strictEqual(suggestField("stat.noiseCount"), "stats");

  const typo = resolveTemplatePath("days[].itemz[].content");
  assert.strictEqual(typo.code, "UNKNOWN_FIELD");
  assert.strictEqual(typo.suggestion, "items");

  assert.strictEqual(suggestField("days[].zzz"), null);
  assert.strictEqual(suggestField("xyz"), null);
  assert.strictEqual(suggestField("period.kind"), null);
});

test("候选集按所在容器返回字段名", () => {
  assert.deepStrictEqual(candidatesFor("days[]"), ["date", "items"]);
  assert.deepStrictEqual(candidatesFor("days[].items[]"), [
    "type",
    "order",
    "at",
    "content",
    "hash",
    "project",
    "subject",
    "tag",
    "noise",
  ]);
  assert.deepStrictEqual(candidatesFor("period"), ["kind", "startDate", "endDate", "days"]);
  assert.deepStrictEqual(candidatesFor("noSuchRoot"), []);
});

test("buildReportJson 输出 100% 通过 schema 校验，键集等于模板键去掉保留键", () => {
  const json = makeJson();
  assert.deepStrictEqual(validateJsonShape(json), []);
  assert.strictEqual(assertJsonShape(json), true);

  const expected = TEMPLATE_DATA_KEYS.filter((key) => !RESERVED_KEYS.includes(key));
  assert.deepStrictEqual(Object.keys(json), expected);

  const withExtra = { ...json, generatedAt: "2026-12-17" };
  assert.throws(() => assertJsonShape(withExtra), /generatedAt/);
});

test("schema 校验能识别联合类型混用与非空约束", () => {
  const json = makeJson();
  const note = json.days.flatMap((day) => day.items).find((item) => item.type === "note");
  const commit = json.days.flatMap((day) => day.items).find((item) => item.type === "commit");

  const noteWithHash = JSON.parse(JSON.stringify(json));
  noteWithHash.days
    .flatMap((day) => day.items)
    .find((item) => item.type === "note").hash = note.hash;
  assert.ok(validateJsonShape(noteWithHash).some((error) => error.includes("hash")));

  const commitWithContent = JSON.parse(JSON.stringify(json));
  commitWithContent.days
    .flatMap((day) => day.items)
    .find((item) => item.type === "commit").content = note.content;
  assert.ok(validateJsonShape(commitWithContent).some((error) => error.includes("content")));

  const nullEndDate = JSON.parse(JSON.stringify(json));
  nullEndDate.period.endDate = null;
  assert.deepStrictEqual(validateJsonShape(nullEndDate), []);

  const missingEndDate = JSON.parse(JSON.stringify(json));
  delete missingEndDate.period.endDate;
  assert.ok(validateJsonShape(missingEndDate).some((error) => error.includes("endDate")));
});

test("buildTemplateData 键序固定，与 --json 的差异恰为两个保留键", () => {
  const model = makeModel();
  const json = makeJson(model);
  const template = buildTemplateData(
    { model, data: DATA, projects: PROJECTS },
    { templateName: "daily", templateVersion: 1 },
  );

  assert.deepStrictEqual(Object.keys(template), TEMPLATE_DATA_KEYS);
  assert.deepStrictEqual(Object.keys(template), [
    "schemaVersion",
    "period",
    "identity",
    "projects",
    "days",
    "stats",
    "warnings",
    "degraded",
    "templateName",
    "templateVersion",
  ]);

  const extra = Object.keys(template).filter((key) => !(key in json));
  assert.deepStrictEqual(extra, ["templateName", "templateVersion"]);
  assert.strictEqual(template.templateName, "daily");
  assert.strictEqual(template.templateVersion, 1);

  for (const key of Object.keys(json)) {
    assert.deepStrictEqual(template[key], json[key], key);
  }

  assert.deepStrictEqual(validateJsonShape(template), [
    "$.templateName 不在白名单内",
    "$.templateVersion 不在白名单内",
  ]);
  assert.strictEqual(assertJsonShape(template, { allowReserved: true }), true);
});

test("buildTemplateData 原样透传字段值，不做格式化", () => {
  const model = makeModel({
    notes: [
      {
        date: "2026-12-15",
        createdAt: "2026-12-15T08:00:00+08:00",
        content: "  两端有空格 | 1,234  ",
      },
    ],
    projects: [
      {
        name: "work-report",
        commits: [
          {
            hash: "h1",
            subject: "fix: 编号 1234,567",
            committerDate: "2026-12-15T09:00:00+08:00",
            tag: "",
            noiseKind: null,
          },
        ],
      },
    ],
  });
  const template = buildTemplateData({ model, data: DATA, projects: PROJECTS }, {});

  const note = template.days[0].items.find((item) => item.type === "note");
  const commit = template.days[0].items.find((item) => item.type === "commit");
  assert.strictEqual(note.content, "  两端有空格 | 1,234  ");
  assert.strictEqual(commit.subject, "fix: 编号 1234,567");
  assert.strictEqual(template.period.startDate, "2026-12-15");
  assert.strictEqual(template.stats.noteCount, 1);
});

test("根键与 item 字段名不冲突", () => {
  const variants = itemVariants();
  const itemNames = new Set([...variants.note, ...variants.commit]);
  for (const key of TEMPLATE_DATA_KEYS) {
    assert.ok(!itemNames.has(key), `根键 ${key} 与 item 字段重名`);
  }
  assert.strictEqual(new Set(TEMPLATE_DATA_KEYS).size, TEMPLATE_DATA_KEYS.length);
});
