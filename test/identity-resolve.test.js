const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const { CODES } = require("../src/domain/diagnostics");
const { getRepoRoot, listCommits, resolveProjectIdentity } = require("../src/infra/git");
const store = require("../src/infra/store");
const support = require("./support");

const A = { id: "id_abcd1234", name: "Alice", email: "alice@example.com" };
const B = { id: "id_efgh5678", name: "Bob", email: "bob@example.com" };

function commitAs(dir, filename, message, { name, email }) {
  fs.writeFileSync(path.join(dir, filename), `${message}\n`);
  execFileSync("git", ["add", filename], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", message], {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
    },
  });
}

function initRepoWithoutIdentity(dir) {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "commit.gpgsign", "false"], { cwd: dir });
}

async function withDataHome(fn) {
  const root = support.createTempDir();
  const previous = process.env.WORK_REPORT_DATA_DIR;
  process.env.WORK_REPORT_DATA_DIR = path.join(root, "data");
  try {
    return await fn();
  } finally {
    if (previous === undefined) {
      delete process.env.WORK_REPORT_DATA_DIR;
    } else {
      process.env.WORK_REPORT_DATA_DIR = previous;
    }
    support.cleanup(root);
  }
}

function saveStore(data) {
  return store.saveData({
    schemaVersion: 3,
    gitProjects: [],
    notes: [],
    identities: [],
    defaultIdentityId: null,
    repoBindings: {},
    ...data,
  });
}

function warningCodes(identity) {
  return identity.warnings.map((warning) => warning.code);
}

test("getRepoRoot：子目录返回仓库根，非仓库返回 null", async () => {
  const repo = support.createTempDir();
  const notRepo = support.createTempDir();
  try {
    support.initGitRepo(repo);
    const sub = path.join(repo, "packages", "app");
    fs.mkdirSync(sub, { recursive: true });

    assert.strictEqual(await getRepoRoot(sub), fs.realpathSync(repo));
    assert.strictEqual(await getRepoRoot(notRepo), null);
  } finally {
    support.cleanup(repo);
    support.cleanup(notRepo);
  }
});

test("resolveProjectIdentity 优先级：仓库绑定 > 默认身份 > 项目配置 > 全部作者", async () => {
  await withDataHome(async () => {
    const boundRepo = support.createTempDir();
    const defaultRepo = support.createTempDir();
    const configRepo = support.createTempDir();
    const allRepo = support.createTempDir();
    try {
      for (const repo of [boundRepo, defaultRepo, configRepo]) {
        support.initGitRepo(repo, { author: "ConfigUser", email: "config@example.com" });
      }
      initRepoWithoutIdentity(allRepo);

      await saveStore({
        identities: [A, B],
        defaultIdentityId: A.id,
        repoBindings: { [fs.realpathSync(boundRepo)]: [B.id] },
      });

      const bound = await resolveProjectIdentity(boundRepo);
      assert.strictEqual(bound.source, "binding");
      assert.deepStrictEqual(bound.ids, [B.id]);
      assert.deepStrictEqual(bound.authors, [{ name: B.name, email: B.email }]);
      assert.strictEqual(bound.exact, true);

      const byDefault = await resolveProjectIdentity(defaultRepo);
      assert.strictEqual(byDefault.source, "default");
      assert.deepStrictEqual(byDefault.ids, [A.id]);

      await saveStore({ identities: [A, B], defaultIdentityId: null, repoBindings: {} });
      const byConfig = await resolveProjectIdentity(configRepo);
      assert.strictEqual(byConfig.source, "config");
      assert.deepStrictEqual(byConfig.authors, [
        { name: "ConfigUser", email: "config@example.com" },
      ]);
      assert.strictEqual(byConfig.exact, true);

      await saveStore({ identities: [], defaultIdentityId: null, repoBindings: {} });
      const byAll = await resolveProjectIdentity(allRepo);
      assert.strictEqual(byAll.source, "all");
      assert.deepStrictEqual(byAll.authors, []);
      assert.strictEqual(byAll.exact, false);
      assert.ok(warningCodes(byAll).includes(CODES.IDENTITY_ALL_AUTHORS));
    } finally {
      support.cleanup(boundRepo);
      support.cleanup(defaultRepo);
      support.cleanup(configRepo);
      support.cleanup(allRepo);
    }
  });
});

test("resolveProjectIdentity 对不可用路径返回 none 与 PROJECT_* 告警", async () => {
  await withDataHome(async () => {
    const root = support.createTempDir();
    const missing = path.join(root, "gone");
    const notRepo = support.createTempDir();
    try {
      const missingResult = await resolveProjectIdentity(missing);
      assert.strictEqual(missingResult.source, "none");
      assert.ok(warningCodes(missingResult).includes(CODES.PROJECT_PATH_MISSING));

      const notRepoResult = await resolveProjectIdentity(notRepo);
      assert.strictEqual(notRepoResult.source, "none");
      assert.ok(warningCodes(notRepoResult).includes(CODES.PROJECT_NOT_REPO));
    } finally {
      support.cleanup(root);
      support.cleanup(notRepo);
    }
  });
});

test("邮箱优先：有 email 时只按邮箱大小写不敏感全等匹配", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir);
      await saveStore({
        identities: [{ ...A, name: "Real Name", email: "real@example.com" }],
        repoBindings: { [fs.realpathSync(dir)]: [A.id] },
      });
      commitAs(dir, "a.txt", "同名不同邮箱", { name: "Real Name", email: "other@example.com" });
      commitAs(dir, "b.txt", "同邮箱不同名", { name: "Someone Else", email: "REAL@example.com" });

      const identity = await resolveProjectIdentity(dir);
      assert.strictEqual(identity.source, "binding");
      assert.strictEqual(identity.exact, true);

      const result = await listCommits({ projectPath: dir, authors: identity.authors });
      assert.strictEqual(result.ok, true, result.reason);
      assert.deepStrictEqual(
        result.commits.map((commit) => commit.subject),
        ["同邮箱不同名"],
      );
    } finally {
      support.cleanup(dir);
    }
  });
});

test("姓名仅命中：无 email 时按姓名全等并告警", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir);
      await saveStore({
        identities: [{ ...A, name: "Alice [Bot]", email: "" }],
        repoBindings: { [fs.realpathSync(dir)]: [A.id] },
      });
      commitAs(dir, "a.txt", "正则姓名提交", { name: "Alice [Bot]", email: "bot@example.com" });
      commitAs(dir, "b.txt", "近似姓名提交", { name: "Alice B", email: "bot@example.com" });

      const identity = await resolveProjectIdentity(dir);
      assert.strictEqual(identity.source, "binding");
      assert.strictEqual(identity.exact, false);
      assert.ok(warningCodes(identity).includes(CODES.IDENTITY_NAME_ONLY_MATCH));

      const result = await listCommits({ projectPath: dir, authors: identity.authors });
      assert.deepStrictEqual(
        result.commits.map((commit) => commit.subject),
        ["正则姓名提交"],
      );
    } finally {
      support.cleanup(dir);
    }
  });
});

test("多身份按并集匹配并去重", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir);
      await saveStore({
        identities: [A, B],
        repoBindings: { [fs.realpathSync(dir)]: [A.id, B.id] },
      });
      commitAs(dir, "a.txt", "Alice 提交", { name: A.name, email: A.email });
      commitAs(dir, "b.txt", "Bob 提交", { name: B.name, email: B.email });
      commitAs(dir, "c.txt", "Carol 提交", { name: "Carol", email: "carol@example.com" });

      const identity = await resolveProjectIdentity(dir);
      assert.deepStrictEqual(identity.ids, [A.id, B.id]);
      assert.deepStrictEqual(identity.authors, [
        { name: A.name, email: A.email },
        { name: B.name, email: B.email },
      ]);

      const result = await listCommits({ projectPath: dir, authors: identity.authors });
      const subjects = result.commits.map((commit) => commit.subject);
      assert.deepStrictEqual(subjects.slice().sort(), ["Alice 提交", "Bob 提交"]);
      assert.strictEqual(new Set(subjects).size, subjects.length);
    } finally {
      support.cleanup(dir);
    }
  });
});

test("配置版本变化后解析缓存失效", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir, { author: "ConfigUser", email: "config@example.com" });
      await saveStore({ identities: [], defaultIdentityId: null, repoBindings: {} });

      const before = await resolveProjectIdentity(dir);
      assert.strictEqual(before.source, "config");

      await saveStore({
        identities: [A],
        repoBindings: { [fs.realpathSync(dir)]: [A.id] },
      });

      const after = await resolveProjectIdentity(dir);
      assert.strictEqual(after.source, "binding");
      assert.deepStrictEqual(after.ids, [A.id]);
    } finally {
      support.cleanup(dir);
    }
  });
});

test("子目录使用仓库根作为 repoKey 命中绑定", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir);
      const sub = path.join(dir, "packages", "app");
      fs.mkdirSync(sub, { recursive: true });
      await saveStore({
        identities: [A],
        repoBindings: { [fs.realpathSync(dir)]: [A.id] },
      });

      const identity = await resolveProjectIdentity(sub);
      assert.strictEqual(identity.source, "binding");
      assert.deepStrictEqual(identity.ids, [A.id]);
    } finally {
      support.cleanup(dir);
    }
  });
});

test("--author 预过滤转义矩阵：方括号、加号、空格与中文名均不漏匹配", async () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir);
    commitAs(dir, "a.txt", "方括号", { name: "Alice [Bot]", email: "bot@example.com" });
    commitAs(dir, "b.txt", "加号邮箱", { name: "Plus CI", email: "a+ci@x.com" });
    commitAs(dir, "c.txt", "空格姓名", { name: "John Doe", email: "john@example.com" });
    commitAs(dir, "d.txt", "中文姓名", { name: "中文名", email: "cn@example.com" });

    const result = await listCommits({
      projectPath: dir,
      authors: [
        { name: "Alice [Bot]", email: "" },
        { name: "Plus CI", email: "a+ci@x.com" },
        { name: "John Doe", email: "" },
        { name: "中文名", email: "" },
      ],
    });

    assert.strictEqual(result.ok, true, result.reason);
    assert.deepStrictEqual(
      result.commits.map((commit) => commit.subject).sort(),
      ["中文姓名", "加号邮箱", "方括号", "空格姓名"].sort(),
    );
    assert.deepStrictEqual(result.warnings, []);
  } finally {
    support.cleanup(dir);
  }
});

test("无法安全构造 --author 时放弃预过滤并给出 REGEX_FALLBACK", async () => {
  await withDataHome(async () => {
    const dir = support.createTempDir();
    try {
      support.initGitRepo(dir);
      await saveStore({
        identities: [{ ...A, name: "A <B>", email: "" }],
        repoBindings: { [fs.realpathSync(dir)]: [A.id] },
      });
      commitAs(dir, "a.txt", "普通提交", { name: "Someone", email: "someone@example.com" });

      const identity = await resolveProjectIdentity(dir);
      assert.ok(warningCodes(identity).includes(CODES.IDENTITY_REGEX_FALLBACK));

      const result = await listCommits({ projectPath: dir, authors: identity.authors });
      assert.strictEqual(result.ok, true, result.reason);
      assert.deepStrictEqual(result.commits, []);
      assert.ok(result.warnings.some((warning) => warning.code === CODES.IDENTITY_REGEX_FALLBACK));
    } finally {
      support.cleanup(dir);
    }
  });
});
