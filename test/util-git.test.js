const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const { getRepoName, listCommits, resolveIdentity } = require("../src/infra/git");
const support = require("./support");

const startOfToday = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
};

test("resolveIdentity 读取当前仓库配置的作者名", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    const identity = await resolveIdentity(dir);
    assert.strictEqual(identity.ok, true, identity.reason);
    assert.strictEqual(identity.name, "tester");
  } finally {
    support.cleanup(dir);
  }
});

test("getRepoName 兼容 HTTPS 远程地址", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { remote: "https://github.com/fireMan-34/work-report.git" });
    assert.strictEqual(await getRepoName(dir), "work-report");
  } finally {
    support.cleanup(dir);
  }
});

test("getRepoName 兼容 SSH 远程地址", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { remote: "git@github.com:fireMan-34/work-report.git" });
    assert.strictEqual(await getRepoName(dir), "work-report");
  } finally {
    support.cleanup(dir);
  }
});

test("getRepoName 无远程地址时回退为目录名", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir);
    assert.strictEqual(await getRepoName(dir), path.basename(dir));
  } finally {
    support.cleanup(dir);
  }
});

test("getRepoName 目录无 .git 时回退为目录名", async () => {
  const dir = support.createTempDir();
  try {
    assert.strictEqual(await getRepoName(dir), path.basename(dir));
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 返回当日当前作者的提交", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    support.commit(dir, "a.txt", "补冒烟测试");
    const identity = await resolveIdentity(dir);
    const result = await listCommits({
      projectPath: dir,
      since: startOfToday(),
      author: identity.name,
    });
    assert.strictEqual(result.ok, true, result.reason);
    assert.deepStrictEqual(
      result.commits.map((commit) => commit.subject),
      ["补冒烟测试"],
    );

    const [commit] = result.commits;
    assert.match(commit.hash, /^[0-9a-f]{40}$/);
    assert.deepStrictEqual(commit.parents, []);
    assert.ok(commit.committerDate, "缺少 committerDate");
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 无提交时返回空列表", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    const result = await listCommits({ projectPath: dir });
    assert.strictEqual(result.ok, true, result.reason);
    assert.deepStrictEqual(result.commits, []);
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 支持作者名含空格", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "John Doe" });
    support.commit(dir, "a.txt", "空格作者提交");
    const identity = await resolveIdentity(dir);
    assert.strictEqual(identity.name, "John Doe");

    const result = await listCommits({ projectPath: dir, author: identity.name });
    assert.strictEqual(result.ok, true, result.reason);
    assert.deepStrictEqual(
      result.commits.map((commit) => commit.subject),
      ["空格作者提交"],
    );
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 对已删除的追踪目录返回结构化失败", async () => {
  const dir = support.createTempDir();
  const missing = path.join(dir, "gone");
  try {
    fs.rmSync(missing, { recursive: true, force: true });
    const result = await listCommits({ projectPath: missing });
    assert.strictEqual(result.ok, false);
    assert.ok(result.reason.includes("路径不存在"), result.reason);
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 对非 Git 目录返回结构化失败", async () => {
  const dir = support.createTempDir();
  try {
    const result = await listCommits({ projectPath: dir });
    assert.strictEqual(result.ok, false);
    assert.ok(result.reason.length > 0);
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 不包含 stash 提交", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    support.commit(dir, "a.txt", "基础提交");
    fs.writeFileSync(path.join(dir, "a.txt"), "隐藏改动\n");
    execFileSync("git", ["stash", "push", "-m", "隐藏改动"], { cwd: dir });

    const result = await listCommits({ projectPath: dir });
    assert.strictEqual(result.ok, true, result.reason);
    assert.deepStrictEqual(
      result.commits.map((commit) => commit.subject),
      ["基础提交"],
    );
  } finally {
    support.cleanup(dir);
  }
});

test("listCommits 包含其他分支的提交", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    support.commit(dir, "a.txt", "基础提交");
    execFileSync("git", ["checkout", "-q", "-b", "feature"], { cwd: dir });
    support.commit(dir, "b.txt", "分支提交");

    const result = await listCommits({ projectPath: dir });
    assert.strictEqual(result.ok, true, result.reason);
    const subjects = result.commits.map((commit) => commit.subject);
    assert.ok(subjects.includes("分支提交"), subjects.join(","));
    assert.ok(subjects.includes("基础提交"), subjects.join(","));
  } finally {
    support.cleanup(dir);
  }
});

test("两个项目按各自身份查询互不串号", async () => {
  const alice = support.createTempDir();
  const bob = support.createTempDir();
  try {
    support.initGitRepo(alice, { author: "Alice" });
    support.commit(alice, "a.txt", "Alice 的提交");
    support.initGitRepo(bob, { author: "Bob" });
    support.commit(bob, "b.txt", "Bob 的提交");

    const aliceIdentity = await resolveIdentity(alice);
    const bobIdentity = await resolveIdentity(bob);
    assert.strictEqual(aliceIdentity.name, "Alice");
    assert.strictEqual(bobIdentity.name, "Bob");

    const aliceCommits = await listCommits({
      projectPath: alice,
      author: aliceIdentity.name,
    });
    const bobCommits = await listCommits({ projectPath: bob, author: bobIdentity.name });
    assert.deepStrictEqual(
      aliceCommits.commits.map((commit) => commit.subject),
      ["Alice 的提交"],
    );
    assert.deepStrictEqual(
      bobCommits.commits.map((commit) => commit.subject),
      ["Bob 的提交"],
    );
  } finally {
    support.cleanup(alice);
    support.cleanup(bob);
  }
});
