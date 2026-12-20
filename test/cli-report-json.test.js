const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const { formatDateKey } = require("../src/domain/period");
const support = require("./support");

const REMOTE = "https://github.com/fireMan-34/work-report.git";
const RANGE = "2026-12-15..2026-12-17";

function patchNotes(dir, notes) {
  const meta = support.readMeta(dir);
  meta.notes = notes.map((note, index) => ({
    id: 2000 + index,
    createdAt: note.createdAt,
    date: note.date,
    time: "08:00:00",
    content: note.content,
  }));
  support.writeMeta(dir, meta);
}

function breakClipboard(dir) {
  fs.writeFileSync(
    path.join(dir, "node_modules", "clipboardy", "index.js"),
    "module.exports = { write: async () => { throw new Error('剪贴板不可用'); } };\n",
  );
}

function emptyCommit(dir, message, date) {
  execFileSync("git", ["commit", "-q", "--allow-empty", "-m", message], {
    cwd: dir,
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

function prepareJsonRepo() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, {
    author: "Alice",
    email: "alice@example.com",
    remote: REMOTE,
  });
  support.commit(dir, "a.txt", "real-commit", "2026-12-15T09:00:00+08:00");
  emptyCommit(dir, "empty-commit", "2026-12-16T10:00:00+08:00");
  support.commit(dir, "b.txt", "last-commit", "2026-12-17T11:00:00+08:00");
  support.runCli(dir, ["git", "add"]);
  support.runCli(dir, ["note", "add", "note-a"]);
  patchNotes(dir, [
    { createdAt: "2026-12-15T08:00:00+08:00", date: "2026-12-15", content: "note-a" },
  ]);
  return dir;
}

test("report --json 输出白名单 JSON，噪音始终进入 items", () => {
  const dir = prepareJsonRepo();
  try {
    breakClipboard(dir);

    const result = support.runCli(dir, ["report", RANGE, "--json"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stderr, "");

    const json = JSON.parse(result.stdout);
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
    assert.strictEqual(json.period.kind, "range");
    assert.strictEqual(json.period.title, undefined);
    assert.strictEqual(json.period.startDate, "2026-12-15");
    assert.strictEqual(json.period.endDate, "2026-12-17");

    assert.deepStrictEqual(json.identity, {
      defaultIdentityId: null,
      identities: [],
      repoBindings: {},
    });
    assert.strictEqual(json.projects.length, 1);
    assert.strictEqual(json.projects[0].name, "work-report");
    assert.strictEqual(json.projects[0].identity.source, "config");
    assert.deepStrictEqual(json.projects[0].identity.authors, [
      { name: "Alice", email: "alice@example.com" },
    ]);

    const items = json.days.flatMap((day) => day.items);
    const noise = items.find((item) => item.type === "commit" && item.noise);
    assert.strictEqual(noise.subject, "empty-commit");
    assert.strictEqual(noise.noise, "empty");
    assert.strictEqual(json.stats.noiseCount, 1);
    assert.strictEqual(json.stats.commitCount, 3);

    assert.ok(!result.stdout.includes("===="));
    assert.ok(!result.stdout.includes("已复制"));

    const shown = support.runCli(dir, ["report", RANGE, "--json", "--show-noise"]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.strictEqual(shown.stdout, result.stdout);

    const english = support.runCli(dir, ["report", RANGE, "--json", "--lang", "en"]);
    assert.strictEqual(english.status, 0, english.stderr);
    assert.strictEqual(english.stdout, result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report --json 把警告文本写到 stderr，stdout 仍可解析", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "NoIdentity", remote: REMOTE });
    support.commit(dir, "a.txt", "无身份提交");
    execFileSync("git", ["config", "--unset", "user.name"], { cwd: dir });
    execFileSync("git", ["config", "--unset", "user.email"], { cwd: dir });
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["report", "--json"]);
    assert.strictEqual(result.status, 4, result.stderr);
    assert.strictEqual(result.stderr === "", false);

    const json = JSON.parse(result.stdout);
    assert.strictEqual(json.degraded, true);
    assert.ok(
      json.warnings.some((warning) => warning.code === "IDENTITY_ALL_AUTHORS"),
      JSON.stringify(json.warnings),
    );
    assert.ok(result.stderr.includes("IDENTITY_ALL_AUTHORS"), result.stderr);
    assert.strictEqual(json.projects[0].identity.source, "all");

    const english = support.runCli(dir, ["report", "--json", "--lang", "en"]);
    assert.strictEqual(english.status, 4, english.stderr);
    assert.strictEqual(english.stdout, result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report --json 空主题提交 subject 为空串，噪声音义与键集不变", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "Alice", email: "alice@example.com", remote: REMOTE });
    support.commitEmptySubject(dir, "empty-subject.txt", "2026-12-16T10:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["report", "2026-12-16", "--json"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stderr, "");

    const json = JSON.parse(result.stdout);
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

    const items = json.days.flatMap((day) => day.items);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].subject, "");
    assert.strictEqual(items[0].noise, null);
    assert.strictEqual(items[0].tag, "");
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
    assert.strictEqual(json.stats.noiseCount, 0);
    assert.strictEqual(json.stats.commitCount, 1);

    const shown = support.runCli(dir, ["report", "2026-12-16", "--json", "--show-noise"]);
    assert.strictEqual(shown.status, 0, shown.stderr);
    assert.strictEqual(shown.stdout, result.stdout);

    const raw = support.runCli(dir, ["report", "2026-12-16", "--json", "--no-classify"]);
    assert.strictEqual(raw.status, 0, raw.stderr);
    assert.strictEqual(raw.stdout, result.stdout);

    const english = support.runCli(dir, ["report", "2026-12-16", "--json", "--lang", "en"]);
    assert.strictEqual(english.status, 0, english.stderr);
    assert.strictEqual(english.stdout, result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report --json 与 --view 互斥，退出码 2", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--json", "--view", "plain"]);
    assert.strictEqual(result.status, 2);
    assert.strictEqual(result.stdout, "");
    assert.ok(result.stderr.includes("--json"), result.stderr);
    assert.ok(result.stderr.includes("--view"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("report --json 空数据仍输出完整 JSON，不进入空态", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["report", "--json"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stderr, "");

    const json = JSON.parse(result.stdout);
    assert.strictEqual(json.schemaVersion, 1);
    assert.deepStrictEqual(json.days, []);
    assert.deepStrictEqual(json.stats, {
      dayCount: 0,
      noteCount: 0,
      commitCount: 0,
      noiseCount: 0,
      noiseByKind: [],
    });
    assert.ok(!result.stdout.includes("今日暂无工作记录"));
  } finally {
    support.cleanup(dir);
  }
});

test("分类探测失败时 JSON 记录 CLASSIFY_SKIPPED 并标记降级", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, {
      author: "Alice",
      email: "alice@example.com",
      remote: REMOTE,
    });
    support.commit(dir, "a.txt", "first", "2026-12-15T09:00:00+08:00");
    support.commit(dir, "a.txt", "second", "2026-12-16T09:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    // 删掉 HEAD 的 tree 对象：git log 仍可用，diff-tree 失败，触发分类探测回退
    const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
      cwd: dir,
      encoding: "utf-8",
    }).trim();
    fs.rmSync(path.join(dir, ".git", "objects", tree.slice(0, 2), tree.slice(2)));

    const result = support.runCli(dir, ["report", RANGE, "--json"]);
    assert.strictEqual(result.status, 4, result.stderr);
    assert.ok(result.stderr.includes("未做噪音识别"), result.stderr);

    const json = JSON.parse(result.stdout);
    assert.deepStrictEqual(json.warnings, [
      { code: "CLASSIFY_SKIPPED", params: { path: dir } },
    ]);
    assert.strictEqual(json.degraded, true);
    assert.strictEqual(json.stats.commitCount, 2);
  } finally {
    support.cleanup(dir);
  }
});

test("迁移提示改走 stderr，不污染 --json stdout", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [
        {
          id: 1,
          date: formatDateKey(new Date()),
          time: "10:00:00",
          content: "旧笔记",
        },
      ],
      gitProjects: [],
    });

    const result = support.runCli(dir, ["report", "--json"], {
      WORK_REPORT_DATA_DIR: path.join(dir, "data-home"),
    });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("已迁移旧数据"), result.stderr);
    assert.ok(!result.stdout.includes("已迁移旧数据"), result.stdout);

    const json = JSON.parse(result.stdout);
    assert.strictEqual(json.schemaVersion, 1);
    assert.strictEqual(json.stats.noteCount, 1);
  } finally {
    support.cleanup(dir);
  }
});

test("report --json 的多行 content 保持原文（S1–S6）", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, { author: "Alice", email: "alice@example.com", remote: REMOTE });
    support.commit(dir, "a.txt", "real-commit", "2026-12-15T09:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const notes = [
      { date: "2026-12-15", createdAt: "2026-12-15T08:00:00+08:00", content: "第一行\n- 子项一\n- 子项二" },
      { date: "2026-12-15", createdAt: "2026-12-15T08:01:00+08:00", content: "首行\n  - 子级符号" },
      { date: "2026-12-15", createdAt: "2026-12-15T08:02:00+08:00", content: "- 首行列表符" },
      { date: "2026-12-16", createdAt: "2026-12-16T08:00:00+08:00", content: "A\n\n- B\n- C" },
      { date: "2026-12-16", createdAt: "2026-12-16T08:01:00+08:00", content: "尾空格  \n下一行\t" },
      { date: "2026-12-16", createdAt: "2026-12-16T08:02:00+08:00", content: "CRLF\r\n- X" },
    ];
    patchNotes(dir, notes);

    const result = support.runCli(dir, ["report", RANGE, "--json"]);
    assert.strictEqual(result.status, 0, result.stderr);

    const json = JSON.parse(result.stdout);
    const contents = json.days
      .flatMap((day) => day.items)
      .filter((item) => item.type === "note")
      .map((item) => item.content);
    assert.deepStrictEqual(contents, notes.map((note) => note.content));

    // 续行缩进只发生在文本视图：JSON 正文不应出现缩进后的形态
    assert.ok(!result.stdout.includes(`${" ".repeat(10)}下一行`), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});
