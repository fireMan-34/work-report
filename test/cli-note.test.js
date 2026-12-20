const assert = require("node:assert");
const { test } = require("node:test");

const support = require("./support");

test("note 命令已注册到 CLI", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["--help"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(/^\s{2}note \[options\] <action> \[content\.\.\.\]/m.test(result.stdout), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("note add 缺少内容时提示且不写入", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "add"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("请输入工作内容"), result.stderr);
    assert.deepStrictEqual(support.readMeta(dir).notes, []);
  } finally {
    support.cleanup(dir);
  }
});

test("note add 写入笔记并记录日期时间", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "add", "补冒烟测试"]);
    assert.ok(result.stdout.includes("笔记添加成功"), result.stdout);

    const notes = support.readMeta(dir).notes;
    assert.strictEqual(notes.length, 1);
    assert.strictEqual(notes[0].content, "补冒烟测试");
    assert.ok(notes[0].date, "缺少 date 字段");
    assert.ok(notes[0].time, "缺少 time 字段");
    assert.ok(notes[0].id > 0, "缺少 id 字段");
  } finally {
    support.cleanup(dir);
  }
});

test("note list 展示已添加笔记，空列表给出提示", () => {
  const dir = support.createSandbox();
  try {
    const empty = support.runCli(dir, ["note", "list"]);
    assert.ok(empty.stdout.includes("暂无工作笔记"), empty.stdout);

    support.runCli(dir, ["note", "add", "补冒烟测试"]);
    const list = support.runCli(dir, ["note", "list"]);
    assert.ok(list.stdout.includes("所有工作笔记"), list.stdout);
    assert.ok(list.stdout.includes("补冒烟测试"), list.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("note remove 校验序号并删除指定笔记", () => {
  const dir = support.createSandbox();
  try {
    support.runCli(dir, ["note", "add", "第一条"]);

    const invalid = support.runCli(dir, ["note", "remove", "9"]);
    assert.strictEqual(invalid.status, 2, invalid.stderr);
    assert.ok(invalid.stderr.includes("无效序号"), invalid.stderr);
    assert.strictEqual(support.readMeta(dir).notes.length, 1);

    const removed = support.runCli(dir, ["note", "remove", "1"]);
    assert.ok(removed.stdout.includes("删除笔记：第一条"), removed.stdout);
    assert.deepStrictEqual(support.readMeta(dir).notes, []);
  } finally {
    support.cleanup(dir);
  }
});

test("note 无效动作给出错误提示", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "unknown"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("无效动作"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("note add 不带引号的多词内容不丢词", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "add", "修复", "登录", "超时"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(support.readMeta(dir).notes[0].content, "修复 登录 超时");
  } finally {
    support.cleanup(dir);
  }
});

test("note list 顺序即删除序号（最新在前）", () => {
  const dir = support.createSandbox();
  try {
    support.runCli(dir, ["note", "add", "第一条"]);
    support.runCli(dir, ["note", "add", "第二条"]);

    const list = support.runCli(dir, ["note", "list"]);
    assert.ok(
      list.stdout.indexOf("第二条") < list.stdout.indexOf("第一条"),
      `最新应在最前：${list.stdout}`,
    );

    const removed = support.runCli(dir, ["note", "remove", "1"]);
    assert.ok(removed.stdout.includes("删除笔记：第二条"), removed.stdout);
    assert.deepStrictEqual(
      support.readMeta(dir).notes.map((note) => note.content),
      ["第一条"],
    );
  } finally {
    support.cleanup(dir);
  }
});

test("note remove 回显被删内容与记录时间", () => {
  const dir = support.createSandbox();
  try {
    support.runCli(dir, ["note", "add", "带时间回显"]);
    const note = support.readMeta(dir).notes[0];

    const result = support.runCli(dir, ["note", "remove", "1"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("带时间回显"), result.stdout);
    assert.ok(result.stdout.includes(note.date), result.stdout);
    assert.ok(result.stdout.includes(note.time), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("note add -- 写入以 - 开头的内容，缺 -- 时按未知选项退 1", () => {
  const dir = support.createSandbox();
  try {
    const ok = support.runCli(dir, ["note", "add", "--", "- 依赖排查"]);
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.ok(ok.stdout.includes("笔记添加成功"), ok.stdout);
    assert.deepStrictEqual(
      support.readMeta(dir).notes.map((note) => note.content),
      ["- 依赖排查"],
    );

    const blocked = support.runCli(dir, ["note", "add", "- 依赖排查"]);
    assert.strictEqual(blocked.status, 1);
    assert.ok(blocked.stderr.includes("unknown option"), blocked.stderr);
    assert.deepStrictEqual(
      support.readMeta(dir).notes.map((note) => note.content),
      ["- 依赖排查"],
    );
  } finally {
    support.cleanup(dir);
  }
});
