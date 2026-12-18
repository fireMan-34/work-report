const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const support = require("./support");

function metaPath(dir) {
  return path.join(dir, ".data", "meta.json");
}

function backupPath(dir) {
  return path.join(dir, ".data", "meta.bak.json");
}

function snapshot(dir) {
  return {
    meta: fs.readFileSync(metaPath(dir)),
    backup: fs.readFileSync(backupPath(dir)),
  };
}

function assertUnchanged(dir, before) {
  assert.ok(fs.readFileSync(metaPath(dir)).equals(before.meta), "meta 不应被改写");
  assert.ok(fs.readFileSync(backupPath(dir)).equals(before.backup), "bak 不应被改写");
}

function addIdentity(dir, name, email) {
  const args = ["identity", "add", name];
  if (email !== undefined) args.push(email);
  const result = support.runCli(dir, args);
  assert.strictEqual(result.status, 0, result.stderr);
  const identities = support.readMeta(dir).identities;
  return identities[identities.length - 1].id;
}

test("根帮助包含 identity 与三条日常路径", () => {
  const dir = support.createSandbox();
  try {
    const help = support.runCli(dir, ["--help"]);
    assert.strictEqual(help.status, 0, help.stderr);
    assert.ok(help.stdout.includes("identity"), help.stdout);
    assert.ok(help.stdout.includes("日常路径"), help.stdout);
    assert.ok(help.stdout.includes("work-report note add"), help.stdout);
    assert.ok(help.stdout.includes("work-report report"), help.stdout);
    assert.ok(!help.stdout.includes("\n  whoami"), "whoami 应隐藏");

    const en = support.runCli(dir, ["--help", "--lang", "en"]);
    assert.ok(en.stdout.includes("Daily paths"), en.stdout);
    assert.ok(en.stdout.includes("identity add"), en.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("identity list 空列表给出提示并支持英文", () => {
  const dir = support.createSandbox();
  try {
    const zh = support.runCli(dir, ["identity", "list"]);
    assert.strictEqual(zh.status, 0, zh.stderr);
    assert.ok(zh.stdout.includes("暂无身份"), zh.stdout);

    const en = support.runCli(dir, ["identity", "list", "--lang", "en"]);
    assert.strictEqual(en.status, 0, en.stderr);
    assert.ok(en.stdout.includes("No identities yet"), en.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("identity add 添加身份且不自动设为默认", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["identity", "add", "Alice", "alice@example.com"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("已添加身份"), result.stdout);

    const meta = support.readMeta(dir);
    assert.strictEqual(meta.identities.length, 1);
    assert.match(meta.identities[0].id, /^id_[a-z0-9]{8,16}$/);
    assert.strictEqual(meta.identities[0].name, "Alice");
    assert.strictEqual(meta.identities[0].email, "alice@example.com");
    assert.ok(meta.identities[0].createdAt, "缺少 createdAt");
    assert.strictEqual(meta.defaultIdentityId, null);
    assert.ok(fs.readFileSync(metaPath(dir)).equals(fs.readFileSync(backupPath(dir))));
  } finally {
    support.cleanup(dir);
  }
});

test("identity add 英文输出", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["identity", "add", "Bob", "bob@example.com", "--lang", "en"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("Identity added"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("identity add 校验空名称、非法邮箱与重复身份", () => {
  const dir = support.createSandbox();
  try {
    const empty = support.runCli(dir, ["identity", "add", ""]);
    assert.strictEqual(empty.status, 2, empty.stderr);
    assert.ok(empty.stderr.includes("请输入身份名称"), empty.stderr);

    const invalidEmail = support.runCli(dir, ["identity", "add", "Alice", "not-an-email"]);
    assert.strictEqual(invalidEmail.status, 2, invalidEmail.stderr);
    assert.ok(invalidEmail.stderr.includes("邮箱格式非法"), invalidEmail.stderr);

    addIdentity(dir, "Alice", "alice@example.com");
    const before = snapshot(dir);
    const duplicate = support.runCli(dir, ["identity", "add", "Alice 2", "ALICE@example.com"]);
    assert.strictEqual(duplicate.status, 2, duplicate.stderr);
    assert.ok(duplicate.stderr.includes("身份已存在"), duplicate.stderr);
    assertUnchanged(dir, before);
  } finally {
    support.cleanup(dir);
  }
});

test("identity use 支持序号与 id，非法目标退出 2", () => {
  const dir = support.createSandbox();
  try {
    const alice = addIdentity(dir, "Alice", "alice@example.com");
    const bob = addIdentity(dir, "Bob", "bob@example.com");

    const byIndex = support.runCli(dir, ["identity", "use", "2"]);
    assert.strictEqual(byIndex.status, 0, byIndex.stderr);
    assert.strictEqual(support.readMeta(dir).defaultIdentityId, bob);

    const byId = support.runCli(dir, ["identity", "use", alice]);
    assert.strictEqual(byId.status, 0, byId.stderr);
    assert.strictEqual(support.readMeta(dir).defaultIdentityId, alice);

    const before = snapshot(dir);
    const invalid = support.runCli(dir, ["identity", "use", "99"]);
    assert.strictEqual(invalid.status, 2, invalid.stderr);
    assert.ok(invalid.stderr.includes("身份不存在"), invalid.stderr);
    assertUnchanged(dir, before);
  } finally {
    support.cleanup(dir);
  }
});

test("identity bind 支持多身份、按身份移除与全部移除", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    const alice = addIdentity(dir, "Alice", "alice@example.com");
    const bob = addIdentity(dir, "Bob", "bob@example.com");
    const root = fs.realpathSync(dir);

    const bound = support.runCli(dir, ["identity", "bind", "1", "2"]);
    assert.strictEqual(bound.status, 0, bound.stderr);
    assert.deepStrictEqual(support.readMeta(dir).repoBindings[root], [alice, bob]);

    const removed = support.runCli(dir, ["identity", "bind", "2", "--remove"]);
    assert.strictEqual(removed.status, 0, removed.stderr);
    assert.deepStrictEqual(support.readMeta(dir).repoBindings[root], [alice]);

    const removedAll = support.runCli(dir, ["identity", "bind", "--remove"]);
    assert.strictEqual(removedAll.status, 0, removedAll.stderr);
    assert.ok(!Object.prototype.hasOwnProperty.call(support.readMeta(dir).repoBindings, root));
  } finally {
    support.cleanup(dir);
  }
});

test("identity bind 非法目标退出 2 且不写文件", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    addIdentity(dir, "Alice", "alice@example.com");
    const before = snapshot(dir);

    const result = support.runCli(dir, ["identity", "bind", "99"]);
    assert.strictEqual(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes("身份不存在"), result.stderr);
    assertUnchanged(dir, before);
  } finally {
    support.cleanup(dir);
  }
});

test("whoami 与隐藏别名显示当前仓库身份来源", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    addIdentity(dir, "Alice", "alice@example.com");
    support.runCli(dir, ["identity", "bind", "1"]);

    const identityWhoami = support.runCli(dir, ["identity", "whoami"]);
    assert.strictEqual(identityWhoami.status, 0, identityWhoami.stderr);
    assert.ok(identityWhoami.stdout.includes("仓库绑定"), identityWhoami.stdout);
    assert.ok(identityWhoami.stdout.includes("Alice"), identityWhoami.stdout);

    const alias = support.runCli(dir, ["whoami"]);
    assert.strictEqual(alias.status, 0, alias.stderr);
    assert.strictEqual(alias.stdout, identityWhoami.stdout);

    const en = support.runCli(dir, ["whoami", "--lang", "en"]);
    assert.ok(en.stdout.includes("Identity source"), en.stdout);
    assert.ok(en.stdout.includes("Repo binding"), en.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("非 TTY 下 identity 与 identity bind 均退出 2 且不写文件", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    addIdentity(dir, "Alice", "alice@example.com");
    const before = snapshot(dir);

    for (const args of [["identity"], ["identity", "bind"]]) {
      const result = support.runCli(dir, args);
      assert.strictEqual(result.status, 2, result.stderr);
      assert.ok(result.stderr.includes("非交互环境"), result.stderr);
      assertUnchanged(dir, before);
    }

    const en = support.runCli(dir, ["identity"], { WORK_REPORT_LANG: "en" });
    assert.strictEqual(en.status, 2, en.stderr);
    assert.ok(en.stderr.includes("Non-interactive environment"), en.stderr);
  } finally {
    support.cleanup(dir);
  }
});

test("identity 写命令遇到 v4 数据文件退出 3 且不动文件", () => {
  const dir = support.createSandbox();
  try {
    const meta = {
      schemaVersion: 4,
      gitProjects: [],
      notes: [],
      identities: [],
      defaultIdentityId: null,
      repoBindings: {},
    };
    support.writeMeta(dir, meta);
    fs.writeFileSync(backupPath(dir), JSON.stringify(meta, null, 2));
    const before = snapshot(dir);

    const result = support.runCli(dir, ["identity", "add", "Alice", "alice@example.com"]);
    assert.strictEqual(result.status, 3, result.stderr);
    assert.ok(result.stderr.includes("拒绝写入"), result.stderr);
    assertUnchanged(dir, before);
  } finally {
    support.cleanup(dir);
  }
});
