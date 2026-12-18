const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const support = require("./support");

test("git 命令已注册到 CLI", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["--help"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(/^\s{2}git \[options\] <action>/m.test(result.stdout), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("git add 在非 Git 目录拒绝追踪", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["git", "add"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("当前目录不是Git项目"), result.stderr);
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});

test("git add 追踪当前 Git 项目且重复添加给出提示", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    const first = support.runCli(dir, ["git", "add"]);
    assert.ok(first.stdout.includes("成功追踪Git项目"), first.stdout);

    const tracked = support.readMeta(dir).gitProjects;
    assert.deepStrictEqual(tracked, [fs.realpathSync(dir)]);

    const second = support.runCli(dir, ["git", "add"]);
    assert.ok(second.stdout.includes("已在追踪列表中"), second.stdout);
    assert.strictEqual(support.readMeta(dir).gitProjects.length, 1);
  } finally {
    support.cleanup(dir);
  }
});

test("git remove 移除当前项目，未追踪时给出提示", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.runCli(dir, ["git", "add"]);

    const removed = support.runCli(dir, ["git", "remove"]);
    assert.ok(removed.stdout.includes("已移除Git项目追踪"), removed.stdout);
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, []);

    const again = support.runCli(dir, ["git", "remove"]);
    assert.ok(again.stdout.includes("当前项目未被追踪"), again.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("git list 输出已追踪项目，git clear 清空列表", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.runCli(dir, ["git", "add"]);

    const list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("Git项目追踪列表"), list.stdout);
    assert.ok(list.stdout.includes(fs.realpathSync(dir)), list.stdout);

    const cleared = support.runCli(dir, ["git", "clear", "--yes"]);
    assert.ok(cleared.stdout.includes("已清空Git项目追踪列表"), cleared.stdout);
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});

test("git add 在子目录记录仓库根并识别重复添加", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    const sub = path.join(dir, "packages", "app");
    fs.mkdirSync(sub, { recursive: true });

    const first = support.runCli(dir, ["git", "add"], {}, sub);
    assert.strictEqual(first.status, 0, first.stderr);
    assert.ok(first.stdout.includes("成功追踪Git项目"), first.stdout);
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, [fs.realpathSync(dir)]);

    const second = support.runCli(dir, ["git", "add"], {}, sub);
    assert.ok(second.stdout.includes("已在追踪列表中"), second.stdout);
    assert.strictEqual(support.readMeta(dir).gitProjects.length, 1);

    const removed = support.runCli(dir, ["git", "remove"], {}, sub);
    assert.strictEqual(removed.status, 0, removed.stderr);
    assert.ok(removed.stdout.includes("已移除Git项目追踪"), removed.stdout);
    assert.ok(removed.stdout.includes(fs.realpathSync(dir)), removed.stdout);
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});

test("git list 以路径｜身份｜来源三列展示，来源随配置变化", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.runCli(dir, ["git", "add"]);

    let list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("路径 | 身份 | 来源"), list.stdout);
    assert.ok(list.stdout.includes("tester <tester@example.com>"), list.stdout);
    assert.ok(list.stdout.includes("项目配置"), list.stdout);

    const identity = {
      id: "id_abcd1234",
      name: "Alice",
      email: "alice@example.com",
      label: "",
      createdAt: "",
    };
    const meta = support.readMeta(dir);
    meta.identities = [identity];
    meta.defaultIdentityId = identity.id;
    meta.repoBindings = { [fs.realpathSync(dir)]: [identity.id] };
    support.writeMeta(dir, meta);

    list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("Alice <alice@example.com>"), list.stdout);
    assert.ok(list.stdout.includes("仓库绑定"), list.stdout);

    support.writeMeta(dir, { ...meta, repoBindings: {} });
    list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("默认身份"), list.stdout);

    support.writeMeta(dir, { ...meta, identities: [], defaultIdentityId: null, repoBindings: {} });
    execFileSync("git", ["config", "--unset", "user.name"], { cwd: dir });
    execFileSync("git", ["config", "--unset", "user.email"], { cwd: dir });
    list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("全部作者"), list.stdout);

    const withMissing = support.readMeta(dir);
    withMissing.gitProjects.push(path.join(dir, "missing-project"));
    support.writeMeta(dir, withMissing);
    list = support.runCli(dir, ["git", "list"]);
    assert.ok(list.stdout.includes("未配置"), list.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("git 无效动作给出错误提示", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["git", "unknown"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("无效动作"), result.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("--version 输出 package.json 中的版本号", () => {
  const dir = support.createSandbox();
  try {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf-8"));
    const result = support.runCli(dir, ["--version"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout.trim(), pkg.version);
  } finally {
    support.cleanup(dir);
  }
});

test("git clear 非交互环境未加 --yes 时按用法错误退出", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["git", "clear"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("--yes"), result.stderr);
    assert.strictEqual(support.readMeta(dir).gitProjects.length, 1);
  } finally {
    support.cleanup(dir);
  }
});

test("git clear --yes 直接清空且无告警输出", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    support.runCli(dir, ["git", "add"]);

    const result = support.runCli(dir, ["git", "clear", "--yes"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("已清空Git项目追踪列表"), result.stdout);
    assert.strictEqual(result.stderr, "");
    assert.deepStrictEqual(support.readMeta(dir).gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});
