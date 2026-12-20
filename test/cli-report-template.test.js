const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const support = require("./support");

const REMOTE = "https://github.com/fireMan-34/work-report.git";
const RANGE = "2026-12-15..2026-12-16";
const RANGE_DAY = "2026-12-15..2026-12-15";
const DOCUMENT_TEMPLATE = [
  "{{!@version 2}}",
  "{{period.startDate}} notes={{stats.noteCount}} commits={{stats.commitCount}}",
  "{{#each days}}{{date}} {{#each items}}{{#if content}}n:{{content}} {{/if}}{{#if subject}}c:{{subject}} {{/if}}{{/each}}",
  "{{/each}}",
  "",
].join("\n");
const DOCUMENT_OUTPUT =
  "2026-12-15 notes=2 commits=2\n" +
  "2026-12-15 n:梳理测试范围 c:补冒烟测试 \n" +
  "2026-12-16 n:补用例 c:feat: update workspace \n" +
  "\n";

// 2.5.0 内置模板的逐字节基线，用于确认新增展示字段不改变旧模板输出
// 2.8.0 起 note 行改用 i18n 整行键 report.note.line，列表符号仍留在模板字面
// 2.8.0 批次 3 起内置模板启用 trim lines，空行被清理，末尾恰一个换行
const DAILY_BUILTIN_OUTPUT =
  "工作日报 2026-12-15\n## 2026-12-15\n- 非代码工作内容：梳理测试范围\n- work-report：补冒烟测试\n" +
  "## 2026-12-16\n- 非代码工作内容：补用例\n- work-report：feat: update workspace\n";
const STANDUP_BUILTIN_OUTPUT =
  "站会速览 2026-12-15 ~ 2026-12-16\n2026-12-15\n- 非代码工作内容：梳理测试范围\n- 补冒烟测试\n" +
  "2026-12-16\n- 非代码工作内容：补用例\n- feat: update workspace\n";
// 英文基线：标题与提交行保持模板字面，只有 note 行前缀随语言变化
const DAILY_BUILTIN_OUTPUT_EN =
  "工作日报 2026-12-15\n## 2026-12-15\n- Non-code work: 梳理测试范围\n- work-report：补冒烟测试\n" +
  "## 2026-12-16\n- Non-code work: 补用例\n- work-report：feat: update workspace\n";
const STANDUP_BUILTIN_OUTPUT_EN =
  "站会速览 2026-12-15 ~ 2026-12-16\n2026-12-15\n- Non-code work: 梳理测试范围\n- 补冒烟测试\n" +
  "2026-12-16\n- Non-code work: 补用例\n- feat: update workspace\n";

function projectTemplates(dir) {
  return path.join(dir, ".work-report", "templates");
}

function writeProjectTemplate(dir, name, content) {
  const target = projectTemplates(dir);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, `${name}.tmpl`), content);
}

// 固定夹具：两条笔记 + 两条提交，模板数据可逐字节预测
function prepareTemplateRepo() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { author: "Alice", email: "alice@example.com", remote: REMOTE });
  support.commit(dir, "a.txt", "补冒烟测试", "2026-12-15T09:00:00+08:00");
  support.commit(dir, "b.txt", "feat: update workspace", "2026-12-16T10:00:00+08:00");
  support.runCli(dir, ["git", "add"]);

  const meta = support.readMeta(dir);
  meta.notes = [
    {
      id: 1,
      createdAt: "2026-12-15T08:00:00+08:00",
      date: "2026-12-15",
      time: "08:00:00",
      content: "梳理测试范围",
    },
    {
      id: 2,
      createdAt: "2026-12-16T09:00:00+08:00",
      date: "2026-12-16",
      time: "09:00:00",
      content: "补用例",
    },
  ];
  support.writeMeta(dir, meta);

  writeProjectTemplate(dir, "mine", DOCUMENT_TEMPLATE);
  return dir;
}

function breakClipboard(dir) {
  fs.writeFileSync(
    path.join(dir, "node_modules", "clipboardy", "index.js"),
    "module.exports = { write: async () => { throw new Error('剪贴板不可用'); } };\n",
  );
}

// 只解析 serialize.js 产出的 YAML 子集，用于结构回读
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

  function block(contentIndent) {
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
      return block(indent + 2);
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
        result.push(block(indent + 2));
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
        result[key] = block(indent + 2);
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

test("template list 列出三层模板并标注内置来源", () => {
  const dir = support.createSandbox();
  try {
    writeProjectTemplate(dir, "mine", "{{!@version 1}}\nhello\n");

    const result = support.runCli(dir, ["report", "template", "list"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("mine（project）"), result.stdout);
    assert.ok(result.stdout.includes("daily（builtin）"), result.stdout);
    assert.ok(result.stdout.includes("standup（builtin）"), result.stdout);

    const shadowed = support.runCli(dir, ["report", "template", "list", "--lang", "en"]);
    assert.strictEqual(shadowed.status, 0, shadowed.stderr);
    assert.ok(shadowed.stdout.includes("mine (project)"), shadowed.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("template show 输出原文，不存在退 5", () => {
  const dir = support.createSandbox();
  try {
    const shown = support.runCli(dir, ["report", "template", "show", "daily"]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.ok(shown.stdout.includes("# daily（builtin）"), shown.stdout);
    assert.ok(shown.stdout.includes("{{#each days}}"), shown.stdout);

    const missing = support.runCli(dir, ["report", "template", "show", "nope"]);
    assert.strictEqual(missing.status, 5);
    assert.strictEqual(missing.stdout, "");
    assert.ok(missing.stderr.includes("nope"), missing.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("内置 daily/standup 模板头声明 trim lines 且版本与描述行不变", () => {
  const dir = support.createSandbox();
  try {
    const dailyHeader = [
      "{{!@version 1}}",
      "{{!@description 每日日报：按天列出来源记录}}",
      "{{!@trim lines}}",
    ].join("\n");
    const daily = support.runCli(dir, ["report", "template", "show", "daily"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.ok(daily.stdout.includes("{{!@trim lines}}"), daily.stdout);
    assert.ok(daily.stdout.includes(dailyHeader), daily.stdout);

    const standupHeader = [
      "{{!@version 1}}",
      "{{!@description 站会速览：只保留有记录的日期与条目}}",
      "{{!@trim lines}}",
    ].join("\n");
    const standup = support.runCli(dir, ["report", "template", "show", "standup"]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.ok(standup.stdout.includes("{{!@trim lines}}"), standup.stdout);
    assert.ok(standup.stdout.includes(standupHeader), standup.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("template validate 通过退 0，语法错退 6 且诊断只走 stderr", () => {
  const dir = support.createSandbox();
  try {
    const ok = support.runCli(dir, ["report", "template", "validate", "daily"]);
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.strictEqual(ok.stderr, "");
    assert.ok(ok.stdout.includes("模板校验通过"), ok.stdout);

    writeProjectTemplate(dir, "broken", "{{#each days}}\n- {{content}}\n");

    const bad = support.runCli(dir, ["report", "template", "validate", "broken"]);
    assert.strictEqual(bad.status, 6);
    assert.strictEqual(bad.stdout, "");
    assert.ok(bad.stderr.includes("未闭合"), bad.stderr);
    assert.ok(bad.stderr.includes("校验失败"), bad.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("trim 元数据非法时 validate 与 report 均退 6", () => {
  const dir = support.createSandbox();
  try {
    writeProjectTemplate(
      dir,
      "badtrim",
      "{{!@version 1}}\n{{!@trim all}}\n{{period.startDate}}\n",
    );

    const validate = support.runCli(dir, ["report", "template", "validate", "badtrim"]);
    assert.strictEqual(validate.status, 6);
    assert.strictEqual(validate.stdout, "");
    assert.ok(validate.stderr.includes("trim"), validate.stderr);

    const text = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "badtrim",
      "--format",
      "text",
    ]);
    assert.strictEqual(text.status, 6, text.stderr);
    assert.strictEqual(text.stdout, "");

    const json = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "badtrim",
      "--format",
      "json",
    ]);
    assert.strictEqual(json.status, 6, json.stderr);
    assert.strictEqual(json.stdout, "");
  } finally {
    support.cleanup(dir);
  }
});

test("template new 建骨架、create 别名同语义，重名退 3，--force 可覆盖", () => {
  const dir = support.createSandbox();
  try {
    const created = support.runCli(dir, ["report", "template", "new", "mine"]);
    assert.strictEqual(created.status, 0, created.stderr);
    assert.ok(fs.existsSync(path.join(projectTemplates(dir), "mine.tmpl")));

    const again = support.runCli(dir, ["report", "template", "create", "mine"]);
    assert.strictEqual(again.status, 3);
    assert.ok(again.stderr.includes("mine"), again.stderr);

    const forced = support.runCli(dir, ["report", "template", "create", "mine", "--force"]);
    assert.strictEqual(forced.status, 0, forced.stderr);
    assert.ok(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8").includes("@version"),
    );

    const invalid = support.runCli(dir, ["report", "template", "new", "Bad_Name"]);
    assert.strictEqual(invalid.status, 3);
    assert.strictEqual(invalid.stdout, "");
  } finally {
    support.cleanup(dir);
  }
});

test("template add 复制外部文件、import 别名同语义，--force 覆盖同名", () => {
  const dir = support.createSandbox();
  try {
    const source = path.join(dir, "external.tmpl");
    fs.writeFileSync(source, "{{!@version 1}}\n外部模板\n");

    const imported = support.runCli(dir, ["report", "template", "add", "mine", source]);
    assert.strictEqual(imported.status, 0, imported.stderr);
    assert.strictEqual(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8"),
      "{{!@version 1}}\n外部模板\n",
    );

    const again = support.runCli(dir, ["report", "template", "import", "mine", source]);
    assert.strictEqual(again.status, 3);

    fs.writeFileSync(source, "{{!@version 1}}\n新内容\n");
    const forced = support.runCli(dir, [
      "report",
      "template",
      "add",
      "mine",
      source,
      "--force",
    ]);
    assert.strictEqual(forced.status, 0, forced.stderr);
    assert.strictEqual(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8"),
      "{{!@version 1}}\n新内容\n",
    );
  } finally {
    support.cleanup(dir);
  }
});

test("template rename 与 remove 生效，非 TTY 缺 --yes 退 2，--force 兼容", () => {
  const dir = support.createSandbox();
  try {
    writeProjectTemplate(dir, "mine", "{{!@version 1}}\nhello\n");

    const renamed = support.runCli(dir, ["report", "template", "rename", "mine", "yours"]);
    assert.strictEqual(renamed.status, 0, renamed.stderr);
    assert.ok(!fs.existsSync(path.join(projectTemplates(dir), "mine.tmpl")));
    assert.ok(fs.existsSync(path.join(projectTemplates(dir), "yours.tmpl")));

    const blocked = support.runCli(dir, ["report", "template", "remove", "yours"]);
    assert.strictEqual(blocked.status, 2);
    assert.ok(blocked.stderr.includes("--yes"), blocked.stderr);
    assert.ok(fs.existsSync(path.join(projectTemplates(dir), "yours.tmpl")));

    const removed = support.runCli(dir, ["report", "template", "remove", "yours", "--yes"]);
    assert.strictEqual(removed.status, 0, removed.stderr);
    assert.ok(!fs.existsSync(path.join(projectTemplates(dir), "yours.tmpl")));

    writeProjectTemplate(dir, "legacy", "{{!@version 1}}\nlegacy\n");
    const forced = support.runCli(dir, ["report", "template", "remove", "legacy", "--force"]);
    assert.strictEqual(forced.status, 0, forced.stderr);
    assert.ok(!fs.existsSync(path.join(projectTemplates(dir), "legacy.tmpl")));

    const readonly = support.runCli(dir, ["report", "template", "remove", "daily", "--yes"]);
    assert.strictEqual(readonly.status, 3);
    assert.ok(readonly.stderr.includes("只读"), readonly.stderr);

    const missing = support.runCli(dir, ["report", "template", "rename", "nope", "next"]);
    assert.strictEqual(missing.status, 5);
  } finally {
    support.cleanup(dir);
  }
});

test("template edit 安装草稿、非法草稿退 6、编辑器非零退出退 0 且不改模板", () => {
  const dir = support.createSandbox();
  try {
    writeProjectTemplate(dir, "mine", "{{!@version 1}}\n旧内容\n");

    const okEditor = path.join(dir, "editor-ok.js");
    fs.writeFileSync(
      okEditor,
      'require("node:fs").writeFileSync(process.argv[2], "{{!@version 1}}\\n新内容\\n");\n',
    );
    const saved = support.runCli(dir, ["report", "template", "edit", "mine"], {
      EDITOR: `${process.execPath} ${okEditor}`,
    });
    assert.strictEqual(saved.status, 0, saved.stderr);
    assert.strictEqual(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8"),
      "{{!@version 1}}\n新内容\n",
    );

    const cancelEditor = path.join(dir, "editor-cancel.js");
    fs.writeFileSync(cancelEditor, "process.exit(1);\n");
    const cancelled = support.runCli(dir, ["report", "template", "edit", "mine"], {
      EDITOR: `${process.execPath} ${cancelEditor}`,
    });
    assert.strictEqual(cancelled.status, 0, cancelled.stderr);
    assert.ok(cancelled.stderr.includes("未保存"), cancelled.stderr);
    assert.strictEqual(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8"),
      "{{!@version 1}}\n新内容\n",
    );

    const badEditor = path.join(dir, "editor-bad.js");
    fs.writeFileSync(badEditor, 'require("node:fs").writeFileSync(process.argv[2], "{{#each days}}\\n");\n');
    const broken = support.runCli(dir, ["report", "template", "edit", "mine"], {
      EDITOR: `${process.execPath} ${badEditor}`,
    });
    assert.strictEqual(broken.status, 6);
    assert.ok(broken.stderr.includes("已保留"), broken.stderr);
    assert.strictEqual(
      fs.readFileSync(path.join(projectTemplates(dir), "mine.tmpl"), "utf-8"),
      "{{!@version 1}}\n新内容\n",
    );
    assert.ok(fs.readdirSync(path.join(projectTemplates(dir), ".drafts")).length > 0);
  } finally {
    support.cleanup(dir);
  }
});

test("template 裸命令退 2，--help 退 0，未知叶子退 2", () => {
  const dir = support.createSandbox();
  try {
    const bare = support.runCli(dir, ["report", "template"]);
    assert.strictEqual(bare.status, 2);
    assert.strictEqual(bare.stdout, "");

    const help = support.runCli(dir, ["report", "template", "--help"]);
    assert.strictEqual(help.status, 0, help.stderr);
    assert.ok(help.stdout.includes("list"), help.stdout);
    assert.ok(help.stdout.includes("new|create"), help.stdout);
    assert.ok(help.stdout.includes("add|import"), help.stdout);

    const unknown = support.runCli(dir, ["report", "template", "bogus"]);
    assert.strictEqual(unknown.status, 2);
    assert.strictEqual(unknown.stdout, "");
  } finally {
    support.cleanup(dir);
  }
});

test("template 子命令在 report --help 中可见且不影响原有 report 行为", () => {
  const dir = support.createSandbox();
  try {
    const help = support.runCli(dir, ["report", "--help"]);
    assert.strictEqual(help.status, 0, help.stderr);
    assert.ok(help.stdout.includes("template"), help.stdout);

    const report = support.runCli(dir, ["report", "--stdout"]);
    assert.strictEqual(report.status, 0, report.stderr);
    assert.ok(!report.stdout.includes("模板列表"), report.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--template 渲染 text 逐字节输出且独占 stdout", () => {
  const dir = prepareTemplateRepo();
  try {
    const result = support.runCli(dir, ["report", RANGE, "--template", "mine", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout, DOCUMENT_OUTPUT);
    assert.strictEqual(result.stderr, "");

    const english = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "mine",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(english.stdout, DOCUMENT_OUTPUT);
  } finally {
    support.cleanup(dir);
  }
});

test("内置模板渲染逐字节不受新增展示字段影响", () => {
  const dir = prepareTemplateRepo();
  try {
    const daily = support.runCli(dir, ["report", RANGE, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(daily.stdout, DAILY_BUILTIN_OUTPUT);

    const standup = support.runCli(dir, ["report", RANGE, "--template", "standup", "--stdout"]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(standup.stdout, STANDUP_BUILTIN_OUTPUT);
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时内置模板 note 行用英文前缀，commit 行不变", () => {
  const dir = prepareTemplateRepo();
  try {
    const daily = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "daily",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(daily.stdout, DAILY_BUILTIN_OUTPUT_EN);
    assert.ok(daily.stdout.includes("- Non-code work: 梳理测试范围\n"), daily.stdout);
    assert.ok(daily.stdout.includes("- work-report：补冒烟测试\n"), daily.stdout);
    assert.ok(!daily.stdout.includes("非代码工作内容"), daily.stdout);

    const standup = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "standup",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(standup.stdout, STANDUP_BUILTIN_OUTPUT_EN);
    assert.ok(standup.stdout.includes("- Non-code work: 补用例\n"), standup.stdout);
    assert.ok(standup.stdout.includes("- 补冒烟测试\n"), standup.stdout);
    assert.ok(!standup.stdout.includes("非代码工作内容"), standup.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("zh-CN 时内置模板 note 行带前缀，commit 行不带前缀", () => {
  const dir = prepareTemplateRepo();
  try {
    const daily = support.runCli(dir, ["report", RANGE, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.ok(daily.stdout.includes("- 非代码工作内容：梳理测试范围\n"), daily.stdout);
    assert.ok(daily.stdout.includes("- 非代码工作内容：补用例\n"), daily.stdout);
    assert.ok(daily.stdout.includes("- work-report：补冒烟测试\n"), daily.stdout);
    assert.deepStrictEqual(
      daily.stdout.split("\n").filter((line) => line.startsWith("- work-report：")),
      ["- work-report：补冒烟测试", "- work-report：feat: update workspace"],
    );

    const standup = support.runCli(dir, ["report", RANGE, "--template", "standup", "--stdout"]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.ok(standup.stdout.includes("- 非代码工作内容：梳理测试范围\n"), standup.stdout);
    assert.ok(standup.stdout.includes("- 补冒烟测试\n"), standup.stdout);
    assert.ok(!standup.stdout.includes("Non-code work"), standup.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("--template 默认复制到剪贴板，--no-clipboard 与 --stdout 不碰", () => {
  const dir = prepareTemplateRepo();
  try {
    const copied = support.runCli(dir, ["report", RANGE, "--template", "mine"]);
    assert.strictEqual(copied.status, 0, copied.stderr);
    assert.strictEqual(copied.stdout, DOCUMENT_OUTPUT);
    assert.ok(copied.stderr.includes("已复制"), copied.stderr);

    breakClipboard(dir);

    const disabled = support.runCli(dir, ["report", RANGE, "--template", "mine", "--no-clipboard"]);
    assert.strictEqual(disabled.status, 0, disabled.stderr);
    assert.strictEqual(disabled.stdout, DOCUMENT_OUTPUT);
    assert.strictEqual(disabled.stderr, "");

    const pure = support.runCli(dir, ["report", RANGE, "--template", "mine", "--stdout"]);
    assert.strictEqual(pure.status, 0, pure.stderr);
    assert.strictEqual(pure.stdout, DOCUMENT_OUTPUT);
    assert.strictEqual(pure.stderr, "");
  } finally {
    support.cleanup(dir);
  }
});

test("--template 不存在退 5，语法错退 6", () => {
  const dir = prepareTemplateRepo();
  try {
    const missing = support.runCli(dir, ["report", RANGE, "--template", "nope", "--stdout"]);
    assert.strictEqual(missing.status, 5);
    assert.strictEqual(missing.stdout, "");
    assert.ok(missing.stderr.includes("nope"), missing.stderr);

    writeProjectTemplate(dir, "bad", "{{#each days}}\n");
    const broken = support.runCli(dir, ["report", RANGE, "--template", "bad", "--stdout"]);
    assert.strictEqual(broken.status, 6);
    assert.strictEqual(broken.stdout, "");
    assert.ok(broken.stderr.includes("未闭合"), broken.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("--template 与 --json、--view 冲突，--format 缺模板均退 2", () => {
  const dir = prepareTemplateRepo();
  try {
    const cases = [
      ["report", "--json", "--template", "mine"],
      ["report", "--view", "plain", "--template", "mine"],
      ["report", "--format", "text"],
      ["report", "--format", "json"],
      ["report", "--template", "mine", "--format", "xml"],
    ];
    for (const args of cases) {
      const result = support.runCli(dir, args);
      assert.strictEqual(result.status, 2, `${args.join(" ")}\n${result.stderr}`);
      assert.strictEqual(result.stdout, "", args.join(" "));
      assert.ok(result.stderr.includes("❌"), result.stderr);
    }
  } finally {
    support.cleanup(dir);
  }
});

test("降级与模板错误同时出现时退出码取模板码，只有降级仍为 4", () => {
  const noIdentity = support.createSandbox();
  try {
    support.initGitRepo(noIdentity, { author: "NoIdentity", remote: REMOTE });
    support.commit(noIdentity, "a.txt", "无身份提交", "2026-12-15T09:00:00+08:00");
    execFileSync("git", ["config", "--unset", "user.name"], { cwd: noIdentity });
    execFileSync("git", ["config", "--unset", "user.email"], { cwd: noIdentity });
    support.runCli(noIdentity, ["git", "add"]);
    writeProjectTemplate(noIdentity, "mine", "{{!@version 1}}\n{{stats.commitCount}}\n");

    const degraded = support.runCli(noIdentity, [
      "report",
      RANGE,
      "--template",
      "mine",
      "--stdout",
    ]);
    assert.strictEqual(degraded.status, 4, degraded.stderr);
    assert.strictEqual(degraded.stdout, "1\n");
    assert.ok(degraded.stderr.includes("IDENTITY_ALL_AUTHORS"), degraded.stderr);

    writeProjectTemplate(noIdentity, "bad", "{{#each days}}\n");
    const both = support.runCli(noIdentity, ["report", RANGE, "--template", "bad", "--stdout"]);
    assert.strictEqual(both.status, 6);
    assert.strictEqual(both.stdout, "");
  } finally {
    support.cleanup(noIdentity);
  }
});

test("--template 空数据不进入文本空态，由模板自行决定输出", () => {
  const dir = support.createSandbox();
  try {
    writeProjectTemplate(
      dir,
      "empty",
      "{{!@version 1}}\n{{#if days}}有记录{{else}}无记录{{/if}}\n",
    );
    const result = support.runCli(dir, ["report", "--template", "empty", "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout, "无记录\n");
    assert.ok(!result.stdout.includes("今日暂无工作记录"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("loadValidatedTemplate 按路径与 mtime/size 缓存并在文件变化后复校验", () => {
  const { createTemplate } = require("../src/infra/templates");
  const { loadValidatedTemplate } = require("../src/cli/commands/report-template");
  const cwd = support.createTempDir();
  try {
    createTemplate("mine", "{{!@version 1}}\n{{stats.commitCount}}\n", { cwd });

    const first = loadValidatedTemplate("mine", { cwd });
    assert.strictEqual(first.ast.version, 1);

    fs.writeFileSync(
      path.join(cwd, ".work-report", "templates", "mine.tmpl"),
      "{{#each days}}\n",
    );
    assert.throws(
      () => loadValidatedTemplate("mine", { cwd }),
      (error) => error.code === "TEMPLATE_INVALID" && error.exitCode === 6,
    );
  } finally {
    support.cleanup(cwd);
  }
});

test("--format json 键集等于正文引用路径加两个保留键，且无 schemaVersion", () => {
  const dir = prepareTemplateRepo();
  try {
    const base = support.runCli(dir, ["report", RANGE, "--json"]);
    assert.strictEqual(base.status, 0, base.stderr);
    const baseData = JSON.parse(base.stdout);
    assert.strictEqual(baseData.schemaVersion, 1);
    assert.ok(!("months" in baseData));
    assert.ok(!("weekday" in baseData.days[0]));

    const result = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "mine",
      "--format",
      "json",
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stderr, "");
    assert.ok(result.stdout.endsWith("\n"), result.stdout);

    const templateData = JSON.parse(result.stdout);
    assert.strictEqual(result.stdout, `${JSON.stringify(templateData, null, 2)}\n`);

    // mine 模板正文只引用 period.startDate、stats 两项与 days[].date/items
    assert.deepStrictEqual(Object.keys(templateData), [
      "period",
      "days",
      "stats",
      "templateName",
      "templateVersion",
    ]);
    assert.deepStrictEqual(templateData.period, { startDate: "2026-12-15" });
    assert.deepStrictEqual(templateData.stats, { noteCount: 2, commitCount: 2 });
    assert.ok(!("schemaVersion" in templateData));
    assert.ok(!("months" in templateData));
    assert.strictEqual(templateData.days.length, 2);
    assert.deepStrictEqual(templateData.days[0], {
      date: "2026-12-15",
      items: [{ content: "梳理测试范围" }, { subject: "补冒烟测试" }],
    });
    assert.deepStrictEqual(templateData.days[1], {
      date: "2026-12-16",
      items: [{ content: "补用例" }, { subject: "feat: update workspace" }],
    });
    assert.strictEqual(templateData.templateName, "mine");
    assert.strictEqual(templateData.templateVersion, 2);
  } finally {
    support.cleanup(dir);
  }
});

test("--format yaml 可用最小解析器回读并与 json 数据深比较", () => {
  const dir = prepareTemplateRepo();
  try {
    const yaml = support.runCli(dir, ["report", RANGE, "--template", "mine", "--format", "yaml"]);
    assert.strictEqual(yaml.status, 0, yaml.stderr);
    assert.strictEqual(yaml.stderr, "");
    assert.ok(yaml.stdout.endsWith("\n"), yaml.stdout);

    const json = support.runCli(dir, ["report", RANGE, "--template", "mine", "--format", "json"]);
    const expected = JSON.parse(json.stdout);

    assert.deepStrictEqual(parseYaml(yaml.stdout), expected);
    assert.strictEqual(parseYaml(yaml.stdout).templateName, "mine");
    assert.strictEqual(parseYaml(yaml.stdout).templateVersion, 2);
  } finally {
    support.cleanup(dir);
  }
});

test("--format json/yaml 的错误码与 text 一致：不存在 5、校验失败 6", () => {
  const dir = prepareTemplateRepo();
  try {
    for (const format of ["json", "yaml"]) {
      const missing = support.runCli(dir, [
        "report",
        RANGE,
        "--template",
        "nope",
        "--format",
        format,
      ]);
      assert.strictEqual(missing.status, 5, format);
      assert.strictEqual(missing.stdout, "", format);
    }

    writeProjectTemplate(dir, "bad", "{{#each days}}\n");
    const broken = support.runCli(dir, ["report", RANGE, "--template", "bad", "--format", "json"]);
    assert.strictEqual(broken.status, 6);
    assert.strictEqual(broken.stdout, "");
    assert.ok(broken.stderr.includes("未闭合"), broken.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("--format json/yaml 不写剪贴板", () => {
  const dir = prepareTemplateRepo();
  try {
    breakClipboard(dir);
    for (const format of ["json", "yaml"]) {
      const result = support.runCli(dir, [
        "report",
        RANGE,
        "--template",
        "mine",
        "--format",
        format,
      ]);
      assert.strictEqual(result.status, 0, format + result.stderr);
      assert.strictEqual(result.stderr, "", format);
      assert.ok(!result.stdout.includes("已复制"), format);
    }
  } finally {
    support.cleanup(dir);
  }
});

test("模板 JSON 只含引用字段，展示值随 --lang 变化且不含 i18n 文案", () => {
  const dir = prepareTemplateRepo();
  try {
    const displayTemplate = [
      "{{!@version 1}}",
      "{{#each days}}{{weekday}} {{displayDate}}",
      "{{/each}}",
      "{{#each months}}{{month}} {{displayMonth}}",
      "{{#each days}} {{weekday}}/{{displayDate}}{{/each}}",
      "{{/each}}",
    ].join("\n");
    writeProjectTemplate(dir, "display", displayTemplate);

    const zh = support.runCli(dir, ["report", RANGE, "--template", "display", "--format", "json"]);
    const en = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "display",
      "--format",
      "json",
      "--lang",
      "en",
    ]);
    assert.strictEqual(zh.status, 0, zh.stderr);
    assert.strictEqual(en.status, 0, en.stderr);
    for (const output of [zh.stdout, en.stdout]) {
      assert.ok(!output.includes("工作日报"), output);
      assert.ok(!output.includes("Daily Report"), output);
    }

    const zhData = JSON.parse(zh.stdout);
    const enData = JSON.parse(en.stdout);
    assert.deepStrictEqual(Object.keys(zhData), [
      "days",
      "months",
      "templateName",
      "templateVersion",
    ]);
    assert.deepStrictEqual(zhData.days, [
      { weekday: "周二", displayDate: "12月15日" },
      { weekday: "周三", displayDate: "12月16日" },
    ]);
    assert.deepStrictEqual(zhData.months, [
      {
        month: "2026-12",
        displayMonth: "2026年12月",
        days: [
          { weekday: "周二", displayDate: "12月15日" },
          { weekday: "周三", displayDate: "12月16日" },
        ],
      },
    ]);
    assert.deepStrictEqual(enData.days, [
      { weekday: "Tue", displayDate: "Dec 15" },
      { weekday: "Wed", displayDate: "Dec 16" },
    ]);
    assert.strictEqual(enData.months[0].displayMonth, "December 2026");

    // 去掉展示字段后中英两份数据完全一致
    const stripDisplay = (value) => ({
      ...value,
      days: value.days.map(({ weekday, displayDate, ...day }) => day),
      months: value.months.map(({ displayMonth, ...month }) => ({
        ...month,
        days: month.days.map(({ weekday, displayDate, ...day }) => day),
      })),
    });
    assert.deepStrictEqual(stripDisplay(zhData), stripDisplay(enData));
  } finally {
    support.cleanup(dir);
  }
});

test("json/yaml 跳过正文静态校验：路径问题只提示且退 0，text 仍退 6", () => {
  const dir = prepareTemplateRepo();
  try {
    writeProjectTemplate(dir, "typo", "{{!@version 1}}\n{{days[].nope}}\n");

    const text = support.runCli(dir, ["report", RANGE, "--template", "typo", "--stdout"]);
    assert.strictEqual(text.status, 6);
    assert.strictEqual(text.stdout, "");
    assert.ok(text.stderr.includes("days[].nope"), text.stderr);

    for (const format of ["json", "yaml"]) {
      const result = support.runCli(dir, [
        "report",
        RANGE,
        "--template",
        "typo",
        "--format",
        format,
      ]);
      assert.strictEqual(result.status, 0, format + result.stderr);
      assert.ok(result.stderr.includes("days[].nope"), format + result.stderr);
      assert.ok(!result.stdout.includes("days[].nope"), format);
    }

    const data = JSON.parse(
      support.runCli(dir, ["report", RANGE, "--template", "typo", "--format", "json"]).stdout,
    );
    assert.deepStrictEqual(Object.keys(data), ["templateName", "templateVersion"]);
  } finally {
    support.cleanup(dir);
  }
});

function prepareEmptySubjectTemplateRepo() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { author: "Alice", email: "alice@example.com", remote: REMOTE });
  support.commitEmptySubject(dir, "a.txt", "2026-12-15T09:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  return dir;
}

test("内置 daily/standup 为空主题提交补占位文案", () => {
  const dir = prepareEmptySubjectTemplateRepo();
  try {
    const daily = support.runCli(dir, ["report", RANGE_DAY, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      "工作日报 2026-12-15\n## 2026-12-15\n- work-report：（无主题）\n",
    );

    const standup = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "standup",
      "--stdout",
    ]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(
      standup.stdout,
      "站会速览 2026-12-15 ~ 2026-12-15\n2026-12-15\n- （无主题）\n",
    );
  } finally {
    support.cleanup(dir);
  }
});

test("自定义模板 {{subject}} 空主题不兜底，validate daily 仍退 0", () => {
  const dir = prepareEmptySubjectTemplateRepo();
  try {
    writeProjectTemplate(
      dir,
      "custom",
      "{{!@version 1}}\n{{#each days}}{{#each items}}- {{subject}}\n{{/each}}{{/each}}",
    );
    const custom = support.runCli(dir, ["report", RANGE_DAY, "--template", "custom", "--stdout"]);
    assert.strictEqual(custom.status, 0, custom.stderr);
    assert.strictEqual(custom.stdout, "- \n");

    const validate = support.runCli(dir, ["report", "template", "validate", "daily"]);
    assert.strictEqual(validate.status, 0, validate.stderr);
    assert.ok(validate.stdout.includes("模板校验通过"), validate.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("loadValidatedTemplate 同一缓存按 checkBody 过滤，text/json 不串扰", () => {
  const { createTemplate } = require("../src/infra/templates");
  const { loadValidatedTemplate } = require("../src/cli/commands/report-template");
  const cwd = support.createTempDir();
  try {
    createTemplate("mine", "{{!@version 1}}\n{{days[].nope}}\n", { cwd });

    const lenient = loadValidatedTemplate("mine", { cwd, checkBody: false });
    assert.strictEqual(lenient.ast.version, 1);
    assert.strictEqual(lenient.diagnostics.length, 1);
    assert.strictEqual(lenient.diagnostics[0].code, "UNKNOWN_PATH");

    assert.throws(
      () => loadValidatedTemplate("mine", { cwd, checkBody: true }),
      (error) =>
        error.code === "TEMPLATE_INVALID" &&
        error.exitCode === 6 &&
        error.diagnostics.length === 1,
    );

    assert.strictEqual(loadValidatedTemplate("mine", { cwd, checkBody: false }).diagnostics.length, 1);
  } finally {
    support.cleanup(cwd);
  }
});

const MULTI_S1 = "第一行\n- 子项一\n- 子项二";
const MULTI_S4 = "A\n\n- B\n- C";

// 多行笔记夹具：提交与 prepareTemplateRepo 一致，只有笔记正文换成多行
function prepareMultilineNoteRepo(notes) {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { author: "Alice", email: "alice@example.com", remote: REMOTE });
  support.commit(dir, "a.txt", "补冒烟测试", "2026-12-15T09:00:00+08:00");
  support.commit(dir, "b.txt", "feat: update workspace", "2026-12-16T10:00:00+08:00");
  support.runCli(dir, ["git", "add"]);

  const meta = support.readMeta(dir);
  meta.notes = notes.map((note, index) => ({
    id: index + 1,
    createdAt: `2026-12-${note.day}T08:00:00+08:00`,
    date: `2026-12-${note.day}`,
    time: "08:00:00",
    content: note.content,
  }));
  support.writeMeta(dir, meta);
  return dir;
}

test("内置 daily/standup 多行笔记续行对齐正文起始列（zh 10）", () => {
  const dir = prepareMultilineNoteRepo([
    { day: "15", content: MULTI_S1 },
    { day: "16", content: "补用例" },
  ]);
  const pad = " ".repeat(10);
  try {
    const daily = support.runCli(dir, ["report", RANGE, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      "工作日报 2026-12-15\n## 2026-12-15\n- 非代码工作内容：第一行\n" +
        `${pad}- 子项一\n${pad}- 子项二\n- work-report：补冒烟测试\n` +
        "## 2026-12-16\n- 非代码工作内容：补用例\n- work-report：feat: update workspace\n",
    );

    const standup = support.runCli(dir, ["report", RANGE, "--template", "standup", "--stdout"]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(
      standup.stdout,
      "站会速览 2026-12-15 ~ 2026-12-16\n2026-12-15\n- 非代码工作内容：第一行\n" +
        `${pad}- 子项一\n${pad}- 子项二\n- 补冒烟测试\n` +
        "2026-12-16\n- 非代码工作内容：补用例\n- feat: update workspace\n",
    );
  } finally {
    support.cleanup(dir);
  }
});

test("内置模板 --lang en 时多行笔记续行对齐到 17 列", () => {
  const dir = prepareMultilineNoteRepo([{ day: "15", content: MULTI_S1 }]);
  const pad = " ".repeat(17);
  try {
    const daily = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "daily",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      "工作日报 2026-12-15\n## 2026-12-15\n- Non-code work: 第一行\n" +
        `${pad}- 子项一\n${pad}- 子项二\n- work-report：补冒烟测试\n`,
    );

    const standup = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "standup",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(
      standup.stdout,
      "站会速览 2026-12-15 ~ 2026-12-15\n2026-12-15\n- Non-code work: 第一行\n" +
        `${pad}- 子项一\n${pad}- 子项二\n- 补冒烟测试\n`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("S4 多行笔记在 trim lines 下删除空行，只保留对齐后的续行", () => {
  const dir = prepareMultilineNoteRepo([{ day: "15", content: MULTI_S4 }]);
  try {
    const daily = support.runCli(dir, ["report", RANGE_DAY, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      "工作日报 2026-12-15\n## 2026-12-15\n- 非代码工作内容：A\n" +
        `${" ".repeat(10)}- B\n${" ".repeat(10)}- C\n- work-report：补冒烟测试\n`,
    );
  } finally {
    support.cleanup(dir);
  }
});

test("--format json/yaml 的 content 保持多行原文，不做续行缩进", () => {
  const dir = prepareMultilineNoteRepo([{ day: "15", content: MULTI_S1 }]);
  try {
    const json = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "daily",
      "--format",
      "json",
    ]);
    assert.strictEqual(json.status, 0, json.stderr);
    const jsonData = JSON.parse(json.stdout);
    const jsonNote = jsonData.days[0].items.find((item) => "content" in item);
    assert.strictEqual(jsonNote.content, MULTI_S1);

    const yaml = support.runCli(dir, [
      "report",
      RANGE_DAY,
      "--template",
      "daily",
      "--format",
      "yaml",
    ]);
    assert.strictEqual(yaml.status, 0, yaml.stderr);
    const yamlNote = parseYaml(yaml.stdout).days[0].items.find((item) => "content" in item);
    assert.strictEqual(yamlNote.content, MULTI_S1);
  } finally {
    support.cleanup(dir);
  }
});

const MATRIX_NOTES = [
  { day: "15", content: "第一行\n- 子项一\n- 子项二" },
  { day: "15", content: "首行\n  - 子级符号" },
  { day: "15", content: "- 首行列表符" },
  { day: "16", content: "A\n\n- B\n- C" },
  { day: "16", content: "尾空格  \n下一行\t" },
  { day: "16", content: "CRLF\r\n- X" },
];

function matrixNotesRepo() {
  return prepareMultilineNoteRepo(MATRIX_NOTES);
}

test("内置 daily/standup 的 S1–S6 全量续行缩进（zh 10）", () => {
  const dir = matrixNotesRepo();
  const pad = " ".repeat(10);
  const tailSpaces = "尾空格" + " ".repeat(2);
  try {
    const daily = support.runCli(dir, ["report", RANGE, "--template", "daily", "--stdout"]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      [
        "工作日报 2026-12-15",
        "## 2026-12-15",
        `- 非代码工作内容：第一行`,
        `${pad}- 子项一`,
        `${pad}- 子项二`,
        `- 非代码工作内容：首行`,
        `${pad}  - 子级符号`,
        `- 非代码工作内容：- 首行列表符`,
        `- work-report：补冒烟测试`,
        "## 2026-12-16",
        `- 非代码工作内容：A`,
        `${pad}- B`,
        `${pad}- C`,
        `- 非代码工作内容：${tailSpaces}`,
        `${pad}下一行\t`,
        `- 非代码工作内容：CRLF`,
        `${pad}- X`,
        `- work-report：feat: update workspace`,
        "",
      ].join("\n"),
    );

    const standup = support.runCli(dir, ["report", RANGE, "--template", "standup", "--stdout"]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(
      standup.stdout,
      [
        "站会速览 2026-12-15 ~ 2026-12-16",
        "2026-12-15",
        `- 非代码工作内容：第一行`,
        `${pad}- 子项一`,
        `${pad}- 子项二`,
        `- 非代码工作内容：首行`,
        `${pad}  - 子级符号`,
        `- 非代码工作内容：- 首行列表符`,
        `- 补冒烟测试`,
        "2026-12-16",
        `- 非代码工作内容：A`,
        `${pad}- B`,
        `${pad}- C`,
        `- 非代码工作内容：${tailSpaces}`,
        `${pad}下一行\t`,
        `- 非代码工作内容：CRLF`,
        `${pad}- X`,
        `- feat: update workspace`,
        "",
      ].join("\n"),
    );
  } finally {
    support.cleanup(dir);
  }
});

test("内置 daily/standup 的 S1–S6 全量续行缩进（en 17）", () => {
  const dir = matrixNotesRepo();
  const pad = " ".repeat(17);
  const tailSpaces = "尾空格" + " ".repeat(2);
  try {
    const daily = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "daily",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(daily.status, 0, daily.stderr);
    assert.strictEqual(
      daily.stdout,
      [
        "工作日报 2026-12-15",
        "## 2026-12-15",
        `- Non-code work: 第一行`,
        `${pad}- 子项一`,
        `${pad}- 子项二`,
        `- Non-code work: 首行`,
        `${pad}  - 子级符号`,
        `- Non-code work: - 首行列表符`,
        `- work-report：补冒烟测试`,
        "## 2026-12-16",
        `- Non-code work: A`,
        `${pad}- B`,
        `${pad}- C`,
        `- Non-code work: ${tailSpaces}`,
        `${pad}下一行\t`,
        `- Non-code work: CRLF`,
        `${pad}- X`,
        `- work-report：feat: update workspace`,
        "",
      ].join("\n"),
    );

    const standup = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "standup",
      "--stdout",
      "--lang",
      "en",
    ]);
    assert.strictEqual(standup.status, 0, standup.stderr);
    assert.strictEqual(
      standup.stdout,
      [
        "站会速览 2026-12-15 ~ 2026-12-16",
        "2026-12-15",
        `- Non-code work: 第一行`,
        `${pad}- 子项一`,
        `${pad}- 子项二`,
        `- Non-code work: 首行`,
        `${pad}  - 子级符号`,
        `- Non-code work: - 首行列表符`,
        `- 补冒烟测试`,
        "2026-12-16",
        `- Non-code work: A`,
        `${pad}- B`,
        `${pad}- C`,
        `- Non-code work: ${tailSpaces}`,
        `${pad}下一行\t`,
        `- Non-code work: CRLF`,
        `${pad}- X`,
        `- feat: update workspace`,
        "",
      ].join("\n"),
    );
  } finally {
    support.cleanup(dir);
  }
});

test("模板 --format json|yaml 的 S1–S6 content 全部保持原文", () => {
  const dir = matrixNotesRepo();
  try {
    const json = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "daily",
      "--format",
      "json",
    ]);
    assert.strictEqual(json.status, 0, json.stderr);
    const jsonContents = JSON.parse(json.stdout)
      .days.flatMap((day) => day.items)
      .filter((item) => "content" in item)
      .map((item) => item.content);
    assert.deepStrictEqual(jsonContents, MATRIX_NOTES.map((note) => note.content));

    const yaml = support.runCli(dir, [
      "report",
      RANGE,
      "--template",
      "daily",
      "--format",
      "yaml",
    ]);
    assert.strictEqual(yaml.status, 0, yaml.stderr);
    const yamlContents = parseYaml(yaml.stdout)
      .days.flatMap((day) => day.items)
      .filter((item) => "content" in item)
      .map((item) => item.content);
    assert.deepStrictEqual(yamlContents, MATRIX_NOTES.map((note) => note.content));
  } finally {
    support.cleanup(dir);
  }
});
