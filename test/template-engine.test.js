const assert = require("node:assert");
const { test } = require("node:test");

const i18n = require("../src/i18n");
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
const {
  MAX_DEPTH,
  parseTemplate,
  collectDiagnostics,
  collectSelection,
  validateTemplate,
  renderTemplate,
} = require("../src/domain/template/engine");
const { selectTemplateData } = require("../src/domain/template/prune");
const { serializeTemplateData } = require("../src/domain/template/serialize");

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
  assert.deepStrictEqual(candidatesFor("days[]"), ["date", "weekday", "displayDate", "items"]);
  assert.deepStrictEqual(candidatesFor("months[]"), ["month", "displayMonth", "days"]);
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

test("buildReportJson 输出 100% 通过 schema 校验，键集等于模板键去掉保留键与 months", () => {
  const json = makeJson();
  assert.deepStrictEqual(validateJsonShape(json), []);
  assert.strictEqual(assertJsonShape(json), true);

  // months 与 days 展示字段都是模板专属，不进入 --json
  const expected = TEMPLATE_DATA_KEYS.filter(
    (key) => !RESERVED_KEYS.includes(key) && key !== "months",
  );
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

test("buildTemplateData 键序固定，与 --json 的差异为展示字段、months 与两个保留键", () => {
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
    "months",
    "stats",
    "warnings",
    "degraded",
    "templateName",
    "templateVersion",
  ]);

  const extra = Object.keys(template).filter((key) => !(key in json));
  assert.deepStrictEqual(extra, ["months", "templateName", "templateVersion"]);
  assert.strictEqual(template.templateName, "daily");
  assert.strictEqual(template.templateVersion, 1);

  // days 只比 --json 多两个展示字段，items 与其余键值同源
  for (const day of template.days) {
    assert.deepStrictEqual(Object.keys(day), ["date", "weekday", "displayDate", "items"]);
  }
  assert.deepStrictEqual(
    template.days.map(({ weekday, displayDate, ...day }) => day),
    json.days,
  );
  for (const key of Object.keys(json)) {
    if (key === "days") continue;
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

test("days 与 months 的展示字段随 locale 变化", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const zh = buildTemplateData({ model: makeModel(), data: DATA, projects: PROJECTS }, {});
    assert.deepStrictEqual([zh.days[0].weekday, zh.days[0].displayDate], ["周二", "12月15日"]);
    assert.deepStrictEqual(Object.keys(zh.months[0]), ["month", "displayMonth", "days"]);
    assert.deepStrictEqual(
      [zh.months[0].month, zh.months[0].displayMonth],
      ["2026-12", "2026年12月"],
    );

    i18n.setLocale("en");
    const en = buildTemplateData({ model: makeModel(), data: DATA, projects: PROJECTS }, {});
    assert.deepStrictEqual([en.days[0].weekday, en.days[0].displayDate], ["Tue", "Dec 15"]);
    assert.strictEqual(en.months[0].displayMonth, "December 2026");
  } finally {
    i18n.setLocale(before);
  }
});

test("months 按月分组，月内保持日期顺序且与 days 同构", () => {
  const model = makeModel({
    period: { kind: "range", startDate: "2026-11-30", endDate: "2026-12-16", days: 3 },
    notes: [
      { date: "2026-11-30", createdAt: "2026-11-30T08:00:00+08:00", content: "note-nov" },
      { date: "2026-12-01", createdAt: "2026-12-01T08:00:00+08:00", content: "note-dec" },
    ],
    projects: [],
    folded: [],
    warnings: [],
    degraded: false,
  });
  const template = buildTemplateData({ model, data: DATA, projects: [] }, {});

  assert.deepStrictEqual(
    template.months.map((month) => month.month),
    ["2026-11", "2026-12"],
  );
  assert.deepStrictEqual(
    template.months.map((month) => month.days.map((day) => day.date)),
    [["2026-11-30"], ["2026-12-01"]],
  );
  assert.deepStrictEqual(
    template.months.flatMap((month) => month.days),
    template.days,
  );
  for (const month of template.months) {
    for (const day of month.days) {
      assert.deepStrictEqual(Object.keys(day), ["date", "weekday", "displayDate", "items"]);
    }
  }
});

test("非法日期展示字段降级为空串且不抛错", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const model = makeModel({
      period: { kind: "range", startDate: "2026-02-01", endDate: "2026-03-01", days: 1 },
      notes: [{ date: "2026-02-31", createdAt: "", content: "bad-date" }],
      projects: [],
      folded: [],
      warnings: [],
      degraded: false,
    });
    const template = buildTemplateData({ model, data: DATA, projects: [] }, {});

    assert.strictEqual(template.days[0].date, "2026-02-31");
    assert.strictEqual(template.days[0].weekday, "");
    assert.strictEqual(template.days[0].displayDate, "");
    assert.deepStrictEqual(
      [template.months[0].month, template.months[0].displayMonth],
      ["2026-02", "2026年2月"],
    );
  } finally {
    i18n.setLocale(before);
  }
});

test("根键与 item 字段名不冲突", () => {
  const variants = itemVariants();
  const itemNames = new Set([...variants.note, ...variants.commit]);
  for (const key of TEMPLATE_DATA_KEYS) {
    assert.ok(!itemNames.has(key), `根键 ${key} 与 item 字段重名`);
  }
  assert.strictEqual(new Set(TEMPLATE_DATA_KEYS).size, TEMPLATE_DATA_KEYS.length);
});

const PAYLOAD = {
  schemaVersion: 1,
  period: { kind: "range", startDate: "2026-12-15", endDate: null, days: 2 },
  identity: { defaultIdentityId: null, identities: [], repoBindings: {} },
  projects: [],
  days: [
    {
      date: "2026-12-15",
      items: [
        { type: "note", order: 1, at: 0, content: "note-a" },
        { type: "commit", order: 2, at: 0, hash: "h1", project: "p", subject: "fix", tag: "", noise: null },
      ],
    },
    { date: "2026-12-16", items: [] },
  ],
  stats: { dayCount: 2, noteCount: 1, commitCount: 1, noiseCount: 0, noiseByKind: [] },
  warnings: [{ code: "X", params: { a: 1 } }],
  degraded: false,
};

function codes(result) {
  return result.diagnostics.map((item) => item.code);
}

test("五种结构、嵌套作用域与文件头元数据", () => {
  const source = [
    "{{!@version 2}}",
    "{{!@description demo}}",
    "{{period.startDate}}",
    "{{#each days}}[{{date}}:{{#each items}}{{type}};{{/each}}]{{/each}}",
    "{{#if degraded}}D{{else}}N{{/if}}",
    '{{#i18n "period.title.day" date=period.startDate}}',
    "{{! hidden }}",
  ].join("\n");
  const result = validateTemplate(source, { hasMessage: i18n.hasMessage });
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(result.ast.version, 2);
  assert.strictEqual(result.ast.description, "demo");

  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    assert.strictEqual(
      renderTemplate(result.ast, PAYLOAD, { t: i18n.t }).text,
      "2026-12-15\n[2026-12-15:note;commit;][2026-12-16:]\nN\n2026-12-15 工作日报\n",
    );
  } finally {
    i18n.setLocale(before);
  }

  assert.strictEqual(parseTemplate("x").ast.version, 1);
  assert.strictEqual(validateTemplate("{{!@version 0}}x").diagnostics[0].code, "BAD_METADATA");
  assert.strictEqual(validateTemplate("{{!@version}}x").diagnostics[0].code, "BAD_METADATA");
  assert.strictEqual(validateTemplate("x\n{{!@version 2}}").ast.version, 1);
});

test("未声明 trim lines 时输出逐字节保留空行与 CRLF", () => {
  const source = "a\r\n\r\n  \r\nb\r\n\r\n";
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(result.ast.trimLines, false);
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, source);
});

test("trim lines 删除空行与空白行，末尾收敛为一个换行", () => {
  const source = ["{{!@version 1}}", "{{!@trim lines}}", "甲", "", "  ", "乙", "", ""].join("\n");
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(result.ast.trimLines, true);
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, "甲\n乙\n");
});

test("全空白模板在 trim lines 下输出空串", () => {
  const result = validateTemplate("{{!@trim lines}}\n\n   \n\t\n");
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, "");
});

test("trim lines 启用时 CRLF 归一为 LF，未启用时 CRLF 逐字节保留", () => {
  const trimmed = validateTemplate("{{!@trim lines}}\r\n甲\r\n\r\n乙\r\n");
  assert.strictEqual(trimmed.ok, true, JSON.stringify(trimmed.diagnostics));
  assert.strictEqual(renderTemplate(trimmed.ast, PAYLOAD).text, "甲\n乙\n");

  const kept = validateTemplate("甲\r\n\r\n乙\r\n");
  assert.strictEqual(kept.ast.trimLines, false);
  assert.strictEqual(renderTemplate(kept.ast, PAYLOAD).text, "甲\r\n\r\n乙\r\n");
});

test("正文之后的 trim 声明按普通注释忽略", () => {
  const result = validateTemplate("a\n{{!@trim lines}}\n\nb\n");
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(result.ast.trimLines, false);
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, "a\n\n\nb\n");
});

test("重复声明 trim lines 幂等且不产生诊断", () => {
  const result = validateTemplate("{{!@trim lines}}\n{{!@trim lines}}\n甲\n\n");
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(result.ast.trimLines, true);
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, "甲\n");
});

test("trim 元数据只认小写单值 lines，其余取值报 BAD_TRIM", () => {
  const before = i18n.getLocale();
  i18n.setLocale("zh-CN");
  try {
    for (const body of ["trim", "trim all", "trim lines extra", "trim LINES"]) {
      const result = validateTemplate(`{{!@${body}}}\nx`);
      assert.strictEqual(result.ok, false, body);
      const diagnostic = result.diagnostics.find((item) => item.code === "BAD_TRIM");
      assert.ok(diagnostic, body);
      assert.strictEqual(diagnostic.params.value, body, body);
      assert.deepStrictEqual([diagnostic.line, diagnostic.column], [1, 1], body);
      assert.ok(diagnostic.message.includes("仅支持 lines"), diagnostic.message);
    }
  } finally {
    i18n.setLocale(before);
  }
});

test("行列、caret 长度与拼写建议", () => {
  const diagnostic = validateTemplate("第一行\n{{periiod}}").diagnostics.find(
    (item) => item.code === "UNKNOWN_PATH",
  );
  assert.deepStrictEqual([diagnostic.line, diagnostic.column, diagnostic.length], [2, 3, 7]);
  assert.strictEqual(diagnostic.params.suggestion, "period");
  assert.strictEqual(" ".repeat(diagnostic.column - 1) + "^".repeat(diagnostic.length), "  ^^^^^^^");
});

test("块未闭合、错配闭合、多余 else、未知块与坏闭合", () => {
  const unclosed = validateTemplate("{{#if period.kind}}\n{{#each days}}x").diagnostics;
  const inner = unclosed.filter((item) => item.code === "UNCLOSED_BLOCK");
  assert.strictEqual(inner.length, 1);
  assert.deepStrictEqual([inner[0].params.name, inner[0].line, inner[0].column], ["each", 2, 1]);
  assert.ok(inner[0].message.includes("{{/each}}"));

  const mismatch = validateTemplate("{{#each days}}\n{{/if}}").diagnostics.find(
    (item) => item.code === "MISMATCHED_CLOSE",
  );
  assert.deepStrictEqual([mismatch.line, mismatch.column], [2, 1]);
  assert.deepStrictEqual(
    [mismatch.params.openName, mismatch.params.openLine, mismatch.params.openColumn],
    ["each", 1, 1],
  );

  const mixed = validateTemplate(
    "{{else}}\n{{#each days}}x{{else}}{{/each}}\n{{#if degraded}}a{{else}}b{{else}}c{{/if}}\n{{#foo}}x{{/foo}}\n{{/ }}",
  );
  assert.strictEqual(mixed.diagnostics.filter((item) => item.code === "UNEXPECTED_ELSE").length, 3);
  assert.strictEqual(mixed.diagnostics.filter((item) => item.code === "UNKNOWN_BLOCK").length, 1);
  assert.strictEqual(mixed.diagnostics.filter((item) => item.code === "BAD_CLOSE").length, 1);
  assert.strictEqual(renderTemplate(validateTemplate("{{#foo}}x{{/foo}}").ast, {}).text, "");
});

test("路径、类型与联合类型静态规则", () => {
  const cases = {
    "{{../x}}": "BAD_PATH",
    "{{days[0]}}": "BAD_PATH",
    "{{days[]. date}}": "BAD_PATH",
    "{{stats.noteCount + 1}}": "BAD_PATH",
    "{{days.map(x)}}": "BAD_PATH",
    '{{a="b"}}': "BAD_PATH",
    "{{days.items}}": "UNKNOWN_PATH",
    "{{templateName}}": "RESERVED_PATH",
    "{{identity.repoBindings.foo}}": "OPEN_MAP",
    "{{warnings[].params.x}}": "OPEN_MAP",
    "{{#if period}}x{{/if}}": "TYPE_ERROR",
    "{{#each period}}x{{/each}}": "TYPE_ERROR",
    "{{#each warnings[].params}}x{{/each}}": "TYPE_ERROR",
  };
  for (const [source, code] of Object.entries(cases)) {
    assert.strictEqual(codes(validateTemplate(source))[0], code, source);
  }

  assert.deepStrictEqual(codes(validateTemplate("{{#if days}}x{{/if}}")), []);
  assert.deepStrictEqual(codes(validateTemplate("{{#each days}}x{{/each}}")), []);
});

test("if 假值集合、空数组、深度上限与值原样透传", () => {
  const falsy = [
    ["degraded", PAYLOAD],
    ["stats.noteCount", { ...PAYLOAD, stats: { ...PAYLOAD.stats, noteCount: 0 } }],
    ["period.kind", { ...PAYLOAD, period: { ...PAYLOAD.period, kind: "" } }],
    ["days", { ...PAYLOAD, days: [] }],
    ["period.endDate", PAYLOAD],
  ];
  for (const [path, payload] of falsy) {
    const ast = validateTemplate(`{{#if ${path}}}T{{else}}F{{/if}}`).ast;
    assert.strictEqual(renderTemplate(ast, payload).text, "F", path);
  }
  assert.strictEqual(
    renderTemplate(parseTemplate("{{#each days}}x{{/each}}").ast, { ...PAYLOAD, days: [] }).text,
    "",
  );
  assert.strictEqual(
    validateTemplate("{{#each days}}".repeat(MAX_DEPTH) + "{{/each}}".repeat(MAX_DEPTH)).diagnostics.length,
    0,
  );
  assert.ok(
    codes(
      validateTemplate(
        "{{#each days}}".repeat(MAX_DEPTH + 1) + "{{/each}}".repeat(MAX_DEPTH + 1),
      ),
    ).includes("TOO_DEEP"),
  );

  const raw = {
    days: [{ date: "d", items: [{ type: "note", content: "  <b>&</b> 1,234  " }] }],
    stats: { noteCount: 1234567 },
  };
  const ast = validateTemplate(
    "{{#each days}}{{#each items}}{{content}}{{/each}}{{/each}}|{{stats.noteCount}}",
  ).ast;
  assert.strictEqual(renderTemplate(ast, raw).text, "  <b>&</b> 1,234  |1234567");
  assert.strictEqual(renderTemplate(parseTemplate("a\r\n{{period.startDate}}\r\nb").ast, PAYLOAD).text, "a\r\n2026-12-15\r\nb");
});

test("i18n 复数、缺键与参数类型，hasMessage 中英任一可用", () => {
  const ast = validateTemplate(
    '{{#i18n "report.foldedHint" count=stats.noteCount summary=period.startDate}}',
    { hasMessage: i18n.hasMessage },
  ).ast;
  const before = i18n.getLocale();
  try {
    i18n.setLocale("en");
    const render = (count) =>
      renderTemplate(ast, { ...PAYLOAD, stats: { ...PAYLOAD.stats, noteCount: count } }, { t: i18n.t }).text;
    assert.ok(render(1).includes("Folded 1 noise item"));
    assert.ok(render(2).includes("Folded 2 noise items"));
    assert.ok(render(0).includes("Folded 0 noise items"));
  } finally {
    i18n.setLocale(before);
  }

  assert.strictEqual(
    codes(validateTemplate('{{#i18n "no.such.key"}}', { hasMessage: i18n.hasMessage }))[0],
    "I18N_KEY_MISSING",
  );
  assert.strictEqual(codes(validateTemplate('{{#i18n "period.title.day" date=period}}', { hasMessage: i18n.hasMessage }))[0], "I18N_ARG_TYPE");

  const en = require("../src/i18n/messages/en");
  const saved = en["period.title.day"];
  try {
    assert.strictEqual(i18n.hasMessage("period.title.day"), true);
    assert.strictEqual(i18n.hasMessage("no.such.key"), false);
    delete en["period.title.day"];
    assert.strictEqual(i18n.hasMessage("period.title.day"), true);
  } finally {
    en["period.title.day"] = saved;
  }
});

test("诊断一次收集并按位置排序", () => {
  const source = "{{#if period}}x{{/if}}\n{{periiod}}\n{{templateName}}";
  const diagnostics = collectDiagnostics(parseTemplate(source).ast, {
    hasMessage: i18n.hasMessage,
  });
  assert.deepStrictEqual(
    diagnostics.map((item) => item.code),
    ["TYPE_ERROR", "UNKNOWN_PATH", "RESERVED_PATH"],
  );
  assert.deepStrictEqual(
    diagnostics.map((item) => item.offset),
    [...diagnostics.map((item) => item.offset)].sort((a, b) => a - b),
  );
});

test("嵌套 each 与 if：作用域回退、else 分支与空数组", () => {
  const payload = {
    days: [
      { date: "d1", items: [{ type: "note", content: "note-a" }] },
      { date: "d2", items: [{ type: "commit", subject: "fix" }] },
      { date: "d3", items: [] },
    ],
  };
  const source =
    "{{#each days}}{{#each items}}{{#if content}}N:{{content}}{{else}}C:{{subject}}{{/if}}|{{date}};{{/each}}{{/each}}";
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(renderTemplate(result.ast, payload).text, "N:note-a|d1;C:fix|d2;");
});

test("CRLF 行起点与多字节字符的列号、caret 长度", () => {
  const result = validateTemplate("第一行\r\n{{periiod}}\r\n中文 {{days[].itemz}}");
  const typo = result.diagnostics.find((item) => item.params.path === "periiod");
  assert.deepStrictEqual([typo.line, typo.column, typo.length], [2, 3, 7]);

  const path = result.diagnostics.find((item) => item.params.path === "days[].itemz");
  assert.deepStrictEqual([path.line, path.column, path.length], [3, 6, 12]);
  assert.strictEqual(
    " ".repeat(path.column - 1) + "^".repeat(path.length),
    `${" ".repeat(5)}${"^".repeat(12)}`,
  );
});

test("块未闭合只报告最内层并保留 AST", () => {
  const source = "{{#each days}}\n{{#if degraded}}\n{{#each stats.noiseByKind}}x";
  const result = validateTemplate(source);
  const unclosed = result.diagnostics.filter((item) => item.code === "UNCLOSED_BLOCK");
  assert.strictEqual(unclosed.length, 1);
  assert.deepStrictEqual(
    [unclosed[0].params.name, unclosed[0].line, unclosed[0].column],
    ["each", 3, 1],
  );
  assert.strictEqual(renderTemplate(result.ast, { ...PAYLOAD, days: [] }).text, "");
});

test("孤立闭合与错配闭合的位置和参数", () => {
  const orphan = validateTemplate("x\n{{/if}}").diagnostics.find(
    (item) => item.code === "MISMATCHED_CLOSE",
  );
  assert.ok(orphan.message.includes("没有对应"), orphan.message);
  assert.deepStrictEqual([orphan.line, orphan.column], [2, 1]);

  const result = validateTemplate("{{#each days}}\n  {{#if degraded}}\n{{/each}}");
  const mismatch = result.diagnostics.find((item) => item.code === "MISMATCHED_CLOSE");
  assert.deepStrictEqual([mismatch.line, mismatch.column], [3, 1]);
  assert.deepStrictEqual(
    [mismatch.params.name, mismatch.params.openName, mismatch.params.openLine],
    ["each", "if", 2],
  );
});

test("多个未知块各报一次且不影响其余渲染", () => {
  const source = "{{#foo}}a{{/foo}}{{#bar}}{{#each days}}x{{/each}}{{/bar}}tail";
  const result = validateTemplate(source);
  assert.deepStrictEqual(
    result.diagnostics.map((item) => item.code),
    ["UNKNOWN_BLOCK", "UNKNOWN_BLOCK"],
  );
  assert.deepStrictEqual(
    result.diagnostics.map((item) => item.params.name),
    ["foo", "bar"],
  );
  assert.strictEqual(renderTemplate(result.ast, PAYLOAD).text, "tail");
});

test("#if 真值边界：'0' 与非空容器为真，空容器与 null 为假", () => {
  const truthy = [
    ["period.startDate", { ...PAYLOAD, period: { ...PAYLOAD.period, startDate: "0" } }],
    ["period.startDate", { ...PAYLOAD, period: { ...PAYLOAD.period, startDate: "false" } }],
    ["warnings", { ...PAYLOAD, warnings: [{ code: "X", params: {} }] }],
    ["days", { ...PAYLOAD, days: [{ date: "d", items: [] }] }],
  ];
  for (const [path, payload] of truthy) {
    const ast = validateTemplate(`{{#if ${path}}}T{{else}}F{{/if}}`).ast;
    assert.strictEqual(renderTemplate(ast, payload).text, "T", path);
  }

  const falsy = [
    ["identity.defaultIdentityId", PAYLOAD],
    ["stats.noiseByKind", PAYLOAD],
    ["period.endDate", PAYLOAD],
  ];
  for (const [path, payload] of falsy) {
    const ast = validateTemplate(`{{#if ${path}}}T{{else}}F{{/if}}`).ast;
    assert.strictEqual(renderTemplate(ast, payload).text, "F", path);
  }
});

test("each 与 if 的类型拒绝及路径语法边界", () => {
  const cases = {
    "{{#each period.startDate}}x{{/each}}": "TYPE_ERROR",
    "{{#each stats.noteCount}}x{{/each}}": "TYPE_ERROR",
    "{{#if identity.repoBindings}}x{{/if}}": "TYPE_ERROR",
    "{{period .startDate}}": "BAD_PATH",
    "{{a[b]}}": "BAD_PATH",
    '{{warnings[].params["x"]}}': "BAD_PATH",
    "{{days[].items[].content && 1}}": "BAD_PATH",
    "{{days[].items[].content.name}}": "UNKNOWN_PATH",
  };
  for (const [source, code] of Object.entries(cases)) {
    assert.strictEqual(codes(validateTemplate(source))[0], code, source);
  }
});

test("i18n 复数 0/1/2、locale 选项复原与参数校验", () => {
  const ast = validateTemplate(
    '{{#i18n "report.foldedHint" count=stats.noteCount summary=period.startDate}}',
    { hasMessage: i18n.hasMessage },
  ).ast;
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const render = (count) =>
      renderTemplate(
        ast,
        { ...PAYLOAD, stats: { ...PAYLOAD.stats, noteCount: count } },
        { locale: "en" },
      ).text;
    assert.ok(render(1).startsWith("Folded 1 noise item:"), render(1));
    assert.ok(render(2).startsWith("Folded 2 noise items:"), render(2));
    assert.ok(render(0).startsWith("Folded 0 noise items:"), render(0));
    assert.strictEqual(i18n.getLocale(), "zh-CN");
  } finally {
    i18n.setLocale(before);
  }

  assert.strictEqual(codes(validateTemplate('{{#i18n "no.such.key"}}'))[0], "I18N_KEY_MISSING");
  assert.strictEqual(
    codes(validateTemplate('{{#i18n "period.title.day" date=periiod}}'))[0],
    "UNKNOWN_PATH",
  );
  assert.strictEqual(
    codes(validateTemplate('{{#i18n "period.title.day" date=templateName}}'))[0],
    "RESERVED_PATH",
  );
  assert.strictEqual(
    codes(validateTemplate('{{#i18n "period.title.day" date=period}}'))[0],
    "I18N_ARG_TYPE",
  );

  assert.strictEqual(i18n.hasMessage(""), false);
  assert.strictEqual(i18n.hasMessage(null), false);
  const en = require("../src/i18n/messages/en");
  try {
    en["template.test.enOnly"] = "only-en";
    assert.strictEqual(i18n.hasMessage("template.test.enOnly"), true);
  } finally {
    delete en["template.test.enOnly"];
  }
  assert.strictEqual(i18n.hasMessage("template.test.enOnly"), false);
});

test("值原样透传：布尔、null、数组与对象，块内 CRLF 保留", () => {
  const payload = {
    ...PAYLOAD,
    days: [{ date: "d1", items: [] }],
    warnings: [{ code: "X", params: {} }],
  };
  const source =
    "{{degraded}}|{{period.endDate}}|{{stats.noteCount}}|{{warnings}}|{{#each days}}x\r\n{{/each}}";
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  assert.strictEqual(renderTemplate(result.ast, payload).text, "false||1||x\r\n");
});

test("深度上限：恰好 MAX_DEPTH 通过，超限定位并可渲染", () => {
  const exact = validateTemplate(
    "{{#if degraded}}".repeat(MAX_DEPTH) + "x" + "{{/if}}".repeat(MAX_DEPTH),
  );
  assert.strictEqual(exact.ok, true, JSON.stringify(exact.diagnostics));

  const over = validateTemplate(
    "{{#if degraded}}".repeat(MAX_DEPTH + 1) + "x" + "{{/if}}".repeat(MAX_DEPTH + 1),
  );
  const diagnostic = over.diagnostics.find((item) => item.code === "TOO_DEEP");
  assert.deepStrictEqual(
    [diagnostic.line, diagnostic.column, diagnostic.params.max],
    [1, MAX_DEPTH * 16 + 1, MAX_DEPTH],
  );
  assert.strictEqual(renderTemplate(over.ast, { ...PAYLOAD, degraded: true }).text, "x");
});

test("全量诊断合并解析期与语义期并按位置排序", () => {
  const result = validateTemplate("{{#if period}}x{{/if}}\n{{#each days}}\n{{periiod}}");
  assert.deepStrictEqual(
    result.diagnostics.map((item) => item.code),
    ["TYPE_ERROR", "UNCLOSED_BLOCK", "UNKNOWN_PATH"],
  );
  assert.deepStrictEqual(
    result.diagnostics.map((item) => item.line),
    [1, 2, 3],
  );
  const offsets = result.diagnostics.map((item) => item.offset);
  assert.deepStrictEqual(offsets, [...offsets].sort((a, b) => a - b));
});

// 只解析本实现产出的 YAML 子集，用于结构断言而非字符串快照
function parseYaml(text) {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  let pos = 0;

  const indentOf = (line) => line.match(/^ */)[0].length;
  const isBlank = (line) => line.trim() === "";

  function scalar(value) {
    if (value === "null") return null;
    if (value === "true") return true;
    if (value === "false") return false;
    if (value.startsWith('"')) return JSON.parse(value);
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
    return value;
  }

  function splitKey(content) {
    let quoted = false;
    for (let index = 0; index < content.length; index += 1) {
      if (content[index] === '"' && content[index - 1] !== "\\") quoted = !quoted;
      if (content[index] === ":" && !quoted) {
        const key = content.slice(0, index);
        return {
          key: key.startsWith('"') ? JSON.parse(key) : key,
          rest: content.slice(index + 1).replace(/^ /, ""),
        };
      }
    }
    throw new Error(`无法解析 YAML 键：${content}`);
  }

  function blockScalar(contentIndent) {
    const values = [];
    while (pos < lines.length) {
      if (isBlank(lines[pos])) {
        values.push("");
        pos += 1;
        continue;
      }
      if (indentOf(lines[pos]) < contentIndent) break;
      values.push(lines[pos].slice(contentIndent));
      pos += 1;
    }
    while (values.length && values[values.length - 1] === "") values.pop();
    return values.join("\n");
  }

  function node(indent) {
    const content = lines[pos].slice(indent);
    if (content === "{}") {
      pos += 1;
      return {};
    }
    if (content === "[]") {
      pos += 1;
      return [];
    }
    if (content === "|-") {
      pos += 1;
      return blockScalar(indent + 2);
    }
    return content.startsWith("-") ? sequence(indent) : mapping(indent);
  }

  function sequence(indent) {
    const result = [];
    while (pos < lines.length) {
      if (isBlank(lines[pos])) {
        pos += 1;
        continue;
      }
      if (indentOf(lines[pos]) !== indent || !lines[pos].slice(indent).startsWith("-")) break;

      const rest = lines[pos].slice(indent + 1);
      if (!rest.startsWith(" ")) {
        pos += 1;
        result.push(node(indent + 2));
        continue;
      }

      const value = rest.slice(1);
      if (value === "{}") {
        result.push({});
        pos += 1;
      } else if (value === "[]") {
        result.push([]);
        pos += 1;
      } else if (value === "|-") {
        pos += 1;
        result.push(blockScalar(indent + 2));
      } else if (/^".*":(?: |$)/.test(value) || /^[^"]*:(?: |$)/.test(value)) {
        lines[pos] = " ".repeat(indent + 2) + value;
        result.push(mapping(indent + 2));
      } else {
        result.push(scalar(value));
        pos += 1;
      }
    }
    return result;
  }

  function mapping(indent) {
    const result = {};
    while (pos < lines.length) {
      if (isBlank(lines[pos])) {
        pos += 1;
        continue;
      }
      if (indentOf(lines[pos]) !== indent) break;
      const content = lines[pos].slice(indent);
      if (content.startsWith("-")) break;

      const { key, rest } = splitKey(content);
      if (rest === "") {
        pos += 1;
        result[key] = node(indent + 2);
      } else if (rest === "|-") {
        pos += 1;
        result[key] = blockScalar(indent + 2);
      } else if (rest === "{}") {
        result[key] = {};
        pos += 1;
      } else if (rest === "[]") {
        result[key] = [];
        pos += 1;
      } else {
        result[key] = scalar(rest);
        pos += 1;
      }
    }
    return result;
  }

  return node(0);
}

test("json 输出与 JSON.stringify 逐字节一致", () => {
  const simple = { a: 1, b: [true, null, "x"], c: { d: "", e: "中文" } };
  assert.strictEqual(serializeTemplateData(simple, "json"), `${JSON.stringify(simple, null, 2)}\n`);

  const template = buildTemplateData(
    { model: makeModel(), data: DATA, projects: PROJECTS },
    { templateName: "daily", templateVersion: 1 },
  );
  assert.strictEqual(serializeTemplateData(template, "json"), `${JSON.stringify(template, null, 2)}\n`);
  assert.throws(() => serializeTemplateData(simple, "xml"), /不支持的序列化格式/);
});

test("yaml 特殊字符串、空容器、null 与嵌套结构可回读", () => {
  const payload = {
    emptyArray: [],
    emptyObject: {},
    nil: null,
    bool: false,
    number: 0,
    strings: {
      empty: "",
      padded: "  padded  ",
      truthy: "true",
      negative: "no",
      numeric: "001",
      float: "1.0",
      colon: "a:b",
      hash: "a#b",
      dash: "- item",
      punctuation: "!!!",
      control: "a\tb",
      crlf: "a\r\nb",
      normal: "work-report",
      date: "2026-12-15",
    },
    nested: { list: [1, "two", null, true, [], {}], object: { a: 1, b: { c: [2, 3] } } },
    multiline: "line1\nline2",
  };
  const yaml = serializeTemplateData(payload, "yaml");
  assert.ok(yaml.endsWith("\n"));
  assert.ok(!yaml.includes("\r\n"));
  for (const fragment of ['empty: ""', 'numeric: "001"', 'colon: "a:b"', 'dash: "- item"', 'date: "2026-12-15"', "multiline: |-"]) {
    assert.ok(yaml.includes(fragment), fragment);
  }
  assert.deepStrictEqual(parseYaml(yaml), payload);
});

test("yaml 序列、嵌套数组与真实模板数据可回读", () => {
  const payload = {
    items: [
      { name: "a", text: "l1\nl2" },
      { name: "b", tags: ["x", "y"] },
      { name: "c", empty: {} },
    ],
    matrix: [[1, 2], [3]],
    raw: [{ a: 1 }, { b: 2 }],
    emptyTop: [],
  };
  const yaml = serializeTemplateData(payload, "yaml");
  assert.ok(yaml.includes("- name: a"));
  assert.deepStrictEqual(parseYaml(yaml), payload);
  assert.deepStrictEqual(parseYaml(serializeTemplateData("a\nb", "yaml")), "a\nb");
  assert.strictEqual(serializeTemplateData({}, "yaml"), "{}\n");
  assert.strictEqual(serializeTemplateData([], "yaml"), "[]\n");

  const template = buildTemplateData(
    { model: makeModel(), data: DATA, projects: PROJECTS },
    { templateName: "daily", templateVersion: 1 },
  );
  assert.deepStrictEqual(
    parseYaml(serializeTemplateData(template, "yaml")),
    JSON.parse(JSON.stringify(template)),
  );

  const raw = { count: 1234567, date: "2026-12-15", long: `长文本${"x".repeat(5000)}`, text: "  原样  " };
  assert.deepStrictEqual(parseYaml(serializeTemplateData(raw, "yaml")), raw);
  assert.deepStrictEqual(JSON.parse(serializeTemplateData(raw, "json")), raw);
});

test("validateTemplate skipBody 只保留解析期诊断", () => {
  const typo = validateTemplate("{{days[].nope}}", { skipBody: true });
  assert.strictEqual(typo.ok, true);
  assert.deepStrictEqual(typo.diagnostics, []);

  const unclosed = validateTemplate("{{#each days}}", { skipBody: true });
  assert.strictEqual(unclosed.ok, false);
  assert.strictEqual(unclosed.diagnostics[0].code, "UNCLOSED_BLOCK");

  assert.strictEqual(validateTemplate("{{days[].nope}}").ok, false);
});

test("collectSelection 按作用域收集根相对路径并跳过解析失败项", () => {
  const source = [
    "{{period.startDate}}",
    "{{#each days}}{{date}}{{#if items}}{{#each items}}{{content}}{{subject}}{{/each}}{{/if}}{{/each}}",
    "{{#each months}}{{month}}{{#each days}}{{displayDate}}{{/each}}{{/each}}",
    '{{#i18n "period.title.day" date=period.startDate}}',
    "{{days[].nope}}",
  ].join("\n");

  const selection = collectSelection(parseTemplate(source).ast);
  assert.deepStrictEqual([...selection.whole].sort(), [
    "days[].date",
    "days[].items[].content",
    "days[].items[].subject",
    "months[].days[].displayDate",
    "months[].month",
    "period.startDate",
  ]);
  assert.deepStrictEqual([...selection.shape].sort(), [
    "days",
    "days[].items",
    "months",
    "months[].days",
  ]);
});

test("selectTemplateData 只保留引用字段，数组保长度且对象元素无引用为 {}", () => {
  const payload = {
    schemaVersion: 1,
    period: { kind: "range", startDate: "2026-12-15", endDate: null, days: 2 },
    stats: { noteCount: 1, commitCount: 1 },
    days: [
      {
        date: "2026-12-15",
        weekday: "周二",
        displayDate: "12月15日",
        items: [
          { type: "note", order: 1, at: 0, content: "note-a" },
          { type: "commit", order: 2, at: 0, hash: "h1", subject: "fix" },
        ],
      },
      { date: "2026-12-16", weekday: "周三", displayDate: "12月16日", items: [] },
    ],
  };
  const selection = {
    whole: new Set(["period.startDate", "days[].items[].content", "days[].items[].subject"]),
    shape: new Set(["days", "days[].items"]),
  };

  assert.deepStrictEqual(selectTemplateData(payload, selection), {
    period: { startDate: "2026-12-15" },
    days: [
      { items: [{ content: "note-a" }, { subject: "fix" }] },
      { items: [] },
    ],
  });
});

test("selectTemplateData 空选择只留两个保留键，缺值不写键", () => {
  assert.deepStrictEqual(
    selectTemplateData(
      { templateName: "mine", templateVersion: 1, schemaVersion: 1, days: [{ date: "2026-12-15" }] },
      { whole: new Set(), shape: new Set(["days"]) },
    ),
    { templateName: "mine", templateVersion: 1, days: [{}] },
  );

  assert.deepStrictEqual(
    selectTemplateData(
      { templateName: "mine", days: [{ date: "2026-12-15" }] },
      { whole: new Set(["days[].weekday"]), shape: new Set(["days"]) },
    ),
    { templateName: "mine", days: [{}] },
  );
});

const M1 = "第一行\n- 子项一\n- 子项二";
const M2 = "首行\n  - 子级符号";
const M3 = "- 首行列表符";
const M4 = "A\n\n- B\n- C";
const M5 = "尾空格  \n下一行\t";
const M6 = "CRLF\r\n- X";

// 与内置模板同构的 note 行：列表符号留在模板字面，整行走 i18n 键
const NOTE_TEMPLATE = [
  "{{!@version 1}}",
  '{{#each days}}{{#each items}}- {{#if content}}{{#i18n "report.note.line" content=content}}{{/if}}{{#if subject}}{{subject}}{{/if}}',
  "{{/each}}{{/each}}",
].join("\n");

function renderNote(content, options = {}) {
  const result = validateTemplate(NOTE_TEMPLATE);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));
  return renderTemplate(
    result.ast,
    { days: [{ date: "2026-12-15", items: [{ type: "note", content }] }] },
    { t: i18n.t, ...options },
  ).text;
}

test("模板续行缩进默认关闭：多行 content 逐字节原样输出", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    assert.strictEqual(renderNote(M1), "- 非代码工作内容：第一行\n- 子项一\n- 子项二\n");
  } finally {
    i18n.setLocale(before);
  }
});

test("模板续行缩进：zh 正文起始列 10，覆盖 S1–S6", () => {
  const before = i18n.getLocale();
  const options = { continuationIndentKeys: ["report.note.line"] };
  const pad = " ".repeat(10);
  try {
    i18n.setLocale("zh-CN");
    assert.strictEqual(
      renderNote(M1, options),
      `- 非代码工作内容：第一行\n${pad}- 子项一\n${pad}- 子项二\n`,
    );
    assert.strictEqual(renderNote(M2, options), `- 非代码工作内容：首行\n${pad}  - 子级符号\n`);
    assert.strictEqual(renderNote(M3, options), "- 非代码工作内容：- 首行列表符\n");
    assert.strictEqual(renderNote(M4, options), `- 非代码工作内容：A\n\n${pad}- B\n${pad}- C\n`);
    assert.strictEqual(renderNote(M5, options), `- 非代码工作内容：尾空格  \n${pad}下一行\t\n`);
    assert.strictEqual(renderNote(M6, options), `- 非代码工作内容：CRLF\n${pad}- X\n`);
  } finally {
    i18n.setLocale(before);
  }
});

test("模板续行缩进：en 正文起始列 17，S1 续行对齐", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("en");
    assert.strictEqual(
      renderNote(M1, { continuationIndentKeys: ["report.note.line"] }),
      `- Non-code work: 第一行\n${" ".repeat(17)}- 子项一\n${" ".repeat(17)}- 子项二\n`,
    );
  } finally {
    i18n.setLocale(before);
  }
});

test("模板续行缩进：列号随模板行首缩进整体平移", () => {
  const source =
    '{{#each days}}{{#each items}}    - {{#i18n "report.note.line" content=content}}{{/each}}{{/each}}';
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));

  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const text = renderTemplate(
      result.ast,
      { days: [{ date: "2026-12-15", items: [{ type: "note", content: M1 }] }] },
      { t: i18n.t, continuationIndentKeys: ["report.note.line"] },
    ).text;
    assert.strictEqual(text, `    - 非代码工作内容：第一行\n${" ".repeat(14)}- 子项一\n${" ".repeat(14)}- 子项二`);
  } finally {
    i18n.setLocale(before);
  }
});

test("模板续行缩进：未命中键或非字符串参数不改写", () => {
  const source = '{{#each days}}{{#i18n "report.foldedHint" count=stats.noteCount summary=date}}{{/each}}';
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));

  const payload = {
    days: [{ date: "A\nB", items: [] }],
    stats: { noteCount: 2, commitCount: 1 },
  };
  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    assert.strictEqual(
      renderTemplate(result.ast, payload, {
        t: i18n.t,
        continuationIndentKeys: ["report.note.line"],
      }).text,
      "已折叠 2 条噪音：A\nB（用 work-report report --show-noise 查看）",
    );
  } finally {
    i18n.setLocale(before);
  }
});

test("模板续行缩进：trim lines 删除多行笔记的纯空白行", () => {
  const source = [
    "{{!@version 1}}",
    "{{!@trim lines}}",
    '{{#each days}}{{#each items}}- {{#if content}}{{#i18n "report.note.line" content=content}}{{/if}}',
    "{{/each}}{{/each}}",
  ].join("\n");
  const result = validateTemplate(source);
  assert.strictEqual(result.ok, true, JSON.stringify(result.diagnostics));

  const before = i18n.getLocale();
  try {
    i18n.setLocale("zh-CN");
    const text = renderTemplate(
      result.ast,
      { days: [{ date: "2026-12-15", items: [{ type: "note", content: M4 }] }] },
      { t: i18n.t, continuationIndentKeys: ["report.note.line"] },
    ).text;
    assert.strictEqual(text, `- 非代码工作内容：A\n${" ".repeat(10)}- B\n${" ".repeat(10)}- C\n`);
  } finally {
    i18n.setLocale(before);
  }
});
