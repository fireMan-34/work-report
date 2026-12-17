const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const support = require("./support");

test("首次运行在 WORK_REPORT_DATA_DIR 下创建 schema v2 数据文件", () => {
  const dir = support.createSandbox();
  const dataHome = path.join(dir, "userdata");
  try {
    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome });
    assert.strictEqual(result.status, 0, result.stderr);

    const meta = JSON.parse(fs.readFileSync(path.join(dataHome, "meta.json"), "utf-8"));
    assert.strictEqual(meta.schemaVersion, 2);
    assert.deepStrictEqual(meta.notes, []);
    assert.deepStrictEqual(meta.gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});

test("note add 补齐 createdAt 与本地日期字段", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "add", "补数据层测试"]);
    assert.strictEqual(result.status, 0, result.stderr);

    const note = support.readMeta(dir).notes[0];
    assert.strictEqual(note.content, "补数据层测试");
    assert.match(note.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(note.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    assert.ok(note.time, "缺少 time 字段");
    assert.ok(note.id > 0, "缺少 id 字段");
  } finally {
    support.cleanup(dir);
  }
});

test("数据文件损坏时备份并退出码 3", () => {
  const dir = support.createSandbox();
  const dataHome = path.join(dir, "userdata");
  try {
    fs.mkdirSync(dataHome, { recursive: true });
    fs.writeFileSync(path.join(dataHome, "meta.json"), "{ 这不是 JSON");

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome });
    assert.strictEqual(result.status, 3, result.stderr);
    assert.ok(result.stderr.includes("数据文件损坏"), result.stderr);

    const backups = fs.readdirSync(dataHome).filter((name) => name.includes(".corrupt-"));
    assert.strictEqual(backups.length, 1, backups.join(","));
  } finally {
    support.cleanup(dir);
  }
});

test("旧 .data/meta.json 在首次运行时 best-effort 迁移", () => {
  const dir = support.createSandbox();
  const dataHome = path.join(dir, "userdata");
  try {
    fs.mkdirSync(path.join(dir, ".data"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".data", "meta.json"),
      JSON.stringify({
        notes: [{ id: 1, date: "2026-12-01", time: "10:00:00", content: "旧笔记" }],
        gitProjects: [],
      }),
    );

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("已迁移旧数据"), result.stdout);
    assert.ok(result.stdout.includes("旧笔记"), result.stdout);

    const migrated = JSON.parse(fs.readFileSync(path.join(dataHome, "meta.json"), "utf-8"));
    assert.strictEqual(migrated.schemaVersion, 2);
    assert.strictEqual(migrated.notes[0].content, "旧笔记");
    assert.ok(migrated.notes[0].createdAt, "迁移后缺少 createdAt");
  } finally {
    support.cleanup(dir);
  }
});
