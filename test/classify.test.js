const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const {
  NOISE_KEYS,
  TAG_KEYS,
  classifyCommits,
  summarizeFolded,
} = require("../src/domain/classify");
const { CLASSIFY_CANDIDATE_LIMIT, inspectCandidates } = require("../src/infra/git");
const { getLocale, setLocale, t } = require("../src/i18n");
const viewLabels = require("../src/domain/views/labels");
const support = require("./support");

const RANGE = "2026-12-15..2026-12-20";

test("tag/noise 映射由 classify 统一提供并被视图复用", () => {
  const previous = getLocale();
  try {
    for (const locale of ["zh-CN", "en"]) {
      setLocale(locale);
      for (const [tag, key] of Object.entries(TAG_KEYS)) {
        assert.strictEqual(viewLabels.tagLabel(tag), t(key));
      }
      for (const [kind, key] of Object.entries(NOISE_KEYS)) {
        assert.strictEqual(viewLabels.noiseLabel(kind), t(key));
      }
    }
  } finally {
    setLocale(previous);
  }
});

function git(dir, args, env = {}) {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf-8",
    env: { ...process.env, ...env },
  });
}

function commitAt(dir, file, content, message, date) {
  fs.writeFileSync(path.join(dir, file), `${content}\n`);
  git(dir, ["add", file]);
  git(dir, ["commit", "-q", "-m", message], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  });
}

function currentBranch(dir) {
  return git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
}

function prepareSandbox() {
  const dir = support.createSandbox();
  support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
  support.runCli(dir, ["git", "add"]);
  return dir;
}

function makeCommit(overrides = {}) {
  return {
    hash: "a".repeat(40),
    parents: ["b".repeat(40)],
    subject: "普通提交",
    committerDate: "2026-12-16T10:00:00+08:00",
    authorName: "tester",
    committerName: "tester",
    ...overrides,
  };
}

test("classifyCommits 折叠空提交", () => {
  const commit = makeCommit();
  const { kept, folded } = classifyCommits([commit], {
    details: new Map([[commit.hash, { empty: true }]]),
  });

  assert.deepStrictEqual(kept, []);
  assert.strictEqual(folded.length, 1);
  assert.strictEqual(folded[0].kind, "empty");
  assert.strictEqual(folded[0].label, "空提交");
});

test("classifyCommits 丢弃冗余合并，保留并标注干净合并", () => {
  const first = makeCommit({ hash: "1".repeat(40) });
  const second = makeCommit({ hash: "2".repeat(40) });
  const redundant = makeCommit({
    hash: "3".repeat(40),
    parents: [first.hash, second.hash],
  });
  const cleanMerge = makeCommit({
    hash: "4".repeat(40),
    parents: [first.hash, "5".repeat(40)],
  });

  const details = new Map([
    [redundant.hash, { sideCommits: [first.hash, second.hash], combinedFiles: [] }],
    [cleanMerge.hash, { sideCommits: ["9".repeat(40)], combinedFiles: [] }],
  ]);

  const { kept, folded } = classifyCommits([first, second, redundant, cleanMerge], { details });

  assert.deepStrictEqual(
    kept.map((item) => item.commit.hash),
    [first.hash, second.hash, cleanMerge.hash],
  );
  assert.strictEqual(kept[2].label, "合并");
  assert.deepStrictEqual(
    folded.map((item) => item.kind),
    ["redundant-merge"],
  );
});

test("classifyCommits 对带回内容的合并标注可能含冲突解决", () => {
  const merge = makeCommit({ hash: "6".repeat(40), parents: ["7".repeat(40), "8".repeat(40)] });

  const { kept } = classifyCommits([merge], {
    details: new Map([[merge.hash, { sideCommits: ["9".repeat(40)], combinedFiles: ["f.txt"] }]]),
  });

  assert.strictEqual(kept[0].label, "可能含冲突解决的合并");
});

test("classifyCommits 跨分支重复只保留最早一条", () => {
  const origin = makeCommit({
    hash: "a".repeat(40),
    subject: "修复登录",
    committerDate: "2026-12-15T10:00:00+08:00",
  });
  const picked = makeCommit({
    hash: "b".repeat(40),
    subject: "修复登录",
    committerDate: "2026-12-16T10:00:00+08:00",
  });

  const details = new Map([
    [origin.hash, { patchId: "p1" }],
    [picked.hash, { patchId: "p1" }],
  ]);

  const { kept, folded } = classifyCommits([origin, picked], { details });

  assert.deepStrictEqual(
    kept.map((item) => item.commit.hash),
    [origin.hash],
  );
  assert.strictEqual(folded[0].kind, "duplicate");
});

test("classifyCommits patch-id 缺失时不判重", () => {
  const first = makeCommit({ hash: "c".repeat(40), subject: "同名提交" });
  const second = makeCommit({ hash: "d".repeat(40), subject: "同名提交" });

  const { kept, folded } = classifyCommits([first, second], {
    details: new Map([
      [first.hash, { patchId: "" }],
      [second.hash, {}],
    ]),
  });

  assert.strictEqual(kept.length, 2);
  assert.strictEqual(folded.length, 0);
});

test("classifyCommits 自动快照名单可配置", () => {
  const commit = makeCommit({
    hash: "e".repeat(40),
    subject: "chore: snapshot",
    authorName: "bot",
    committerName: "bot",
  });

  const custom = classifyCommits([commit], {
    snapshotRules: { actors: ["bot"], subjects: ["chore: snapshot"] },
  });
  assert.strictEqual(custom.folded.length, 1);
  assert.strictEqual(custom.folded[0].label, "自动快照");

  const fallback = classifyCommits([commit]);
  assert.strictEqual(fallback.folded.length, 0);
});

test("summarizeFolded 汇总各类噪音条数", () => {
  const text = summarizeFolded([
    { label: "自动快照" },
    { label: "自动快照" },
    { label: "空提交" },
  ]);
  assert.strictEqual(text, "自动快照 2、空提交 1");
});

test("inspectCandidates 超过候选上限时降级为不分类", async () => {
  const commits = Array.from({ length: CLASSIFY_CANDIDATE_LIMIT + 1 }, (_, index) =>
    makeCommit({ hash: `${index}`.padStart(40, "0") }),
  );

  const result = await inspectCandidates({ projectPath: process.cwd(), commits });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.skipped, true);
  assert.ok(result.reason.includes(String(CLASSIFY_CANDIDATE_LIMIT)), result.reason);
});

test("report 干净合并标注「合并」，分支提交按原样输出", () => {
  const dir = prepareSandbox();
  try {
    commitAt(dir, "base.txt", "base", "初始提交", "2026-12-01T10:00:00+08:00");
    const main = currentBranch(dir);
    git(dir, ["checkout", "-q", "-b", "feature"]);
    commitAt(dir, "feat.txt", "feat", "功能分支提交", "2026-11-10T10:00:00+08:00");
    git(dir, ["checkout", "-q", main]);
    commitAt(dir, "main.txt", "main", "主线提交", "2026-12-16T10:00:00+08:00");
    git(dir, ["merge", "--no-ff", "-q", "-m", "合并功能分支", "feature"], {
      GIT_AUTHOR_DATE: "2026-12-17T10:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-12-17T10:00:00+08:00",
    });

    const result = support.runCli(dir, ["report", RANGE, "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("主线提交"), result.stdout);
    assert.ok(result.stdout.includes("合并功能分支（合并）"), result.stdout);
    assert.ok(!result.stdout.includes("已折叠"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 带回内容的合并标注可能含冲突解决", () => {
  const dir = prepareSandbox();
  try {
    commitAt(dir, "f.txt", "base", "初始提交", "2026-12-01T10:00:00+08:00");
    const main = currentBranch(dir);
    git(dir, ["checkout", "-q", "-b", "feature"]);
    commitAt(dir, "f.txt", "feature", "分支改同一行", "2026-12-03T10:00:00+08:00");
    git(dir, ["checkout", "-q", main]);
    commitAt(dir, "f.txt", "main", "主线改同一行", "2026-12-02T10:00:00+08:00");

    try {
      git(dir, ["merge", "--no-ff", "-m", "合并并手工解决冲突", "feature"]);
    } catch (error) {
      // 预期冲突，由下方手工写入解决结果
    }
    commitAt(dir, "f.txt", "resolved", "合并并手工解决冲突", "2026-12-16T10:00:00+08:00");

    const result = support.runCli(dir, ["report", RANGE, "--stdout"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("合并并手工解决冲突（可能含冲突解决的合并）"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 折叠空提交与自动快照并给出计数提示", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, {
      author: "traeagent",
      remote: "https://github.com/fireMan-34/work-report.git",
    });
    commitAt(dir, "a.txt", "a", "真实工作提交", "2026-12-16T10:00:00+08:00");
    git(dir, ["commit", "-q", "--allow-empty", "-m", "空提交"], {
      GIT_AUTHOR_DATE: "2026-12-16T11:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-12-16T11:00:00+08:00",
    });
    commitAt(dir, "b.txt", "b", "feat: update workspace", "2026-12-16T12:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["report", RANGE, "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("真实工作提交"), result.stdout);
    assert.ok(!result.stdout.includes("work-report：空提交"), result.stdout);
    assert.ok(!result.stdout.includes("work-report：feat: update workspace"), result.stdout);
    assert.ok(result.stdout.includes("已折叠 2 条噪音：空提交 1、自动快照 1"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report --show-noise 展开被折叠项并加标注", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, {
      author: "traeagent",
      remote: "https://github.com/fireMan-34/work-report.git",
    });
    commitAt(dir, "a.txt", "a", "真实工作提交", "2026-12-16T10:00:00+08:00");
    commitAt(dir, "b.txt", "b", "feat: update workspace", "2026-12-16T12:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["report", RANGE, "--stdout", "--show-noise"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("feat: update workspace（自动快照）"), result.stdout);
    assert.ok(!result.stdout.includes("已折叠"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report --no-classify 回退为原始提交列表", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir, {
      author: "traeagent",
      remote: "https://github.com/fireMan-34/work-report.git",
    });
    commitAt(dir, "a.txt", "a", "真实工作提交", "2026-12-16T10:00:00+08:00");
    commitAt(dir, "b.txt", "b", "feat: update workspace", "2026-12-16T12:00:00+08:00");
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["report", RANGE, "--stdout", "--no-classify"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("feat: update workspace"), result.stdout);
    assert.ok(!result.stdout.includes("自动快照"), result.stdout);
    assert.ok(!result.stdout.includes("已折叠"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 折叠 back-merge 冗余合并", () => {
  const dir = prepareSandbox();
  try {
    commitAt(dir, "a.txt", "a", "初始提交", "2026-12-01T10:00:00+08:00");
    const main = currentBranch(dir);
    git(dir, ["checkout", "-q", "-b", "feature"]);
    commitAt(dir, "b.txt", "b", "功能提交", "2026-12-16T10:00:00+08:00");
    git(dir, ["checkout", "-q", main]);
    commitAt(dir, "c.txt", "c", "主线提交", "2026-12-16T11:00:00+08:00");
    git(dir, ["checkout", "-q", "feature"]);
    git(dir, ["merge", "--no-ff", "-q", "-m", "back merge 主线", main], {
      GIT_AUTHOR_DATE: "2026-12-17T10:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-12-17T10:00:00+08:00",
    });

    const result = support.runCli(dir, ["report", "2026-12-01..2026-12-20", "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("主线提交"), result.stdout);
    assert.ok(result.stdout.includes("功能提交"), result.stdout);
    assert.ok(!result.stdout.includes("back merge"), result.stdout);
    assert.ok(result.stdout.includes("已折叠 1 条噪音：冗余合并 1"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("report 折叠 cherry-pick 产生的重复提交", () => {
  const dir = prepareSandbox();
  try {
    commitAt(dir, "a.txt", "a", "初始提交", "2026-12-01T10:00:00+08:00");
    const main = currentBranch(dir);
    git(dir, ["checkout", "-q", "-b", "feature"]);
    git(dir, ["checkout", "-q", main]);
    commitAt(dir, "login.js", "login", "修复登录", "2026-12-15T10:00:00+08:00");
    const picked = git(dir, ["rev-parse", "HEAD"]).trim();

    git(dir, ["checkout", "-q", "feature"]);
    git(dir, ["cherry-pick", picked], {
      GIT_AUTHOR_DATE: "2026-12-16T10:00:00+08:00",
      GIT_COMMITTER_DATE: "2026-12-16T10:00:00+08:00",
    });

    const result = support.runCli(dir, ["report", RANGE, "--no-clipboard"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout.split("修复登录").length - 1, 1, result.stdout);
    assert.ok(result.stdout.includes("已折叠 1 条噪音：重复提交 1"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});
