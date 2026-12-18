const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const support = require("./support");

const DATA_HOME = "userdata";
const IDENTITY = {
  id: "id_abcd1234",
  name: "tester",
  email: "tester@example.com",
  label: "默认",
  createdAt: "2026-12-18T10:00:00.000+08:00",
};

function dataHome(dir) {
  return path.join(dir, DATA_HOME);
}

function metaFile(dir) {
  return path.join(dataHome(dir), "meta.json");
}

function backupFile(dir) {
  return path.join(dataHome(dir), "meta.bak.json");
}

// 镜像与拒写用例使用沙箱默认数据目录，与 support.readMeta/readBackup 保持一致
function defaultMetaFile(dir) {
  return path.join(dir, ".data", "meta.json");
}

function defaultBackupFile(dir) {
  return path.join(dir, ".data", "meta.bak.json");
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, "utf-8"));
}

function writeJsonFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function backupData() {
  return {
    schemaVersion: 3,
    gitProjects: [],
    notes: [],
    identities: [IDENTITY],
    defaultIdentityId: IDENTITY.id,
    repoBindings: { "/repo/demo": [IDENTITY.id] },
  };
}

test("首次运行在 WORK_REPORT_DATA_DIR 下创建 schema v3 数据文件", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);

    const meta = readJsonFile(metaFile(dir));
    assert.strictEqual(meta.schemaVersion, 3);
    assert.deepStrictEqual(meta.notes, []);
    assert.deepStrictEqual(meta.gitProjects, []);
    assert.deepStrictEqual(meta.identities, []);
    assert.strictEqual(meta.defaultIdentityId, null);
    assert.deepStrictEqual(meta.repoBindings, {});

    // 读命令不创建镜像
    assert.ok(!fs.existsSync(backupFile(dir)), "读命令不应写入 meta.bak.json");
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
  try {
    fs.mkdirSync(dataHome(dir), { recursive: true });
    fs.writeFileSync(metaFile(dir), "{ 这不是 JSON");

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 3, result.stderr);
    assert.ok(result.stderr.includes("数据文件损坏"), result.stderr);

    const backups = fs.readdirSync(dataHome(dir)).filter((name) => name.includes(".corrupt-"));
    assert.strictEqual(backups.length, 1, backups.join(","));
  } finally {
    support.cleanup(dir);
  }
});

test("旧 .data/meta.json 在首次运行时 best-effort 迁移", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [{ id: 1, date: "2026-12-01", time: "10:00:00", content: "旧笔记" }],
      gitProjects: [],
    });

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("已迁移旧数据"), result.stderr);
    assert.ok(result.stdout.includes("旧笔记"), result.stdout);

    const migrated = readJsonFile(metaFile(dir));
    assert.strictEqual(migrated.schemaVersion, 3);
    assert.strictEqual(migrated.notes[0].content, "旧笔记");
    assert.ok(migrated.notes[0].createdAt, "迁移后缺少 createdAt");
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：旧笔记缺少 createdAt 时按 id 补齐", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [{ id: 1700000000000, content: "无创建时间" }],
      gitProjects: [],
    });

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);

    const note = readJsonFile(metaFile(dir)).notes[0];
    assert.strictEqual(note.content, "无创建时间");
    assert.match(note.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    assert.match(note.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(note.time, "迁移后缺少 time");
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：旧文件只读，迁移前后字节不变", () => {
  const dir = support.createSandbox();
  try {
    const legacy = support.seedLegacy(dir, {
      notes: [{ id: 1, date: "2026-12-01", time: "10:00:00", content: "只读旧数据" }],
      gitProjects: [],
    });
    const before = hashFile(legacy);

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(legacy), "旧文件不应被删除");
    assert.strictEqual(hashFile(legacy), before, "旧文件不应被改写");
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：连续运行两次数据文件字节一致", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [{ id: 1700000000000, content: "幂等迁移" }],
      gitProjects: [],
    });

    const first = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(first.status, 0, first.stderr);
    const metaAfterFirst = fs.readFileSync(metaFile(dir));
    const backupAfterFirst = fs.readFileSync(backupFile(dir));

    const second = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(second.status, 0, second.stderr);
    assert.ok(fs.readFileSync(metaFile(dir)).equals(metaAfterFirst), "重复运行不应改写 meta");
    assert.ok(fs.readFileSync(backupFile(dir)).equals(backupAfterFirst), "重复运行不应改写 bak");
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：坏条目跳过并告警，好条目保留", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [
        { id: 1700000000000, content: "有效笔记" },
        { id: 1, content: 42 },
      ],
      gitProjects: [123],
    });

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("已跳过 2 条"), result.stderr);

    const meta = readJsonFile(metaFile(dir));
    assert.deepStrictEqual(
      meta.notes.map((note) => note.content),
      ["有效笔记"],
    );
    assert.deepStrictEqual(meta.gitProjects, []);
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：新数据文件已存在时不读取旧文件", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, {
      notes: [{ id: 1700000000000, content: "旧数据" }],
      gitProjects: [],
    });
    writeJsonFile(metaFile(dir), {
      schemaVersion: 3,
      gitProjects: [],
      notes: [
        {
          id: 1800000000000,
          createdAt: "2026-12-18T10:00:00.000+08:00",
          date: "2026-12-18",
          time: "10:00:00",
          content: "新数据",
        },
      ],
      identities: [],
      defaultIdentityId: null,
      repoBindings: {},
    });

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("新数据"), result.stdout);
    assert.ok(!result.stdout.includes("旧数据"), result.stdout);
    assert.ok(!result.stdout.includes("已迁移旧数据"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：旧文件非法 JSON 时告警并以空 v3 启动", () => {
  const dir = support.createSandbox();
  try {
    support.seedLegacy(dir, "{ 这不是 JSON");

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("旧数据文件无法解析"), result.stderr);

    const meta = readJsonFile(metaFile(dir));
    assert.strictEqual(meta.schemaVersion, 3);
    assert.deepStrictEqual(meta.notes, []);
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：仓库子目录归一到仓库根并去重", () => {
  const dir = support.createSandbox();
  try {
    support.initGitRepo(dir);
    const sub = path.join(dir, "packages", "demo");
    fs.mkdirSync(sub, { recursive: true });
    support.seedLegacy(dir, { notes: [], gitProjects: [sub, dir] });

    const result = support.runCli(dir, ["note", "list"], { WORK_REPORT_DATA_DIR: dataHome(dir) });
    assert.strictEqual(result.status, 0, result.stderr);

    const meta = readJsonFile(metaFile(dir));
    assert.deepStrictEqual(meta.gitProjects, [fs.realpathSync(dir)]);
  } finally {
    support.cleanup(dir);
  }
});

test("迁移：WORK_REPORT_LEGACY_FILE 可指向旧文件副本", () => {
  const dir = support.createSandbox();
  try {
    const legacy = support.seedLegacy(dir, {
      notes: [{ id: 1700000000000, content: "副本笔记" }],
      gitProjects: [],
    });
    const copy = path.join(dir, "legacy-copy.json");
    fs.copyFileSync(legacy, copy);
    fs.unlinkSync(legacy);

    const result = support.runCli(dir, ["note", "list"], {
      WORK_REPORT_DATA_DIR: dataHome(dir),
      WORK_REPORT_LEGACY_FILE: copy,
    });
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("已迁移旧数据"), result.stderr);
    assert.ok(result.stdout.includes("副本笔记"), result.stdout);
    assert.strictEqual(readJsonFile(metaFile(dir)).notes[0].content, "副本笔记");
    assert.ok(fs.existsSync(copy), "旧文件副本不应被删除");
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：身份字段被白名单重写后从 bak 恢复", () => {
  const dir = support.createSandbox();
  try {
    support.writeMeta(dir, { schemaVersion: 3, gitProjects: [], notes: [] });
    writeJsonFile(defaultBackupFile(dir), backupData());

    const result = support.runCli(dir, ["note", "add", "触发恢复"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), result.stderr);

    const meta = support.readMeta(dir);
    assert.deepStrictEqual(meta.identities, [IDENTITY]);
    assert.strictEqual(meta.defaultIdentityId, IDENTITY.id);
    assert.deepStrictEqual(meta.repoBindings, { "/repo/demo": [IDENTITY.id] });
    assert.ok(
      meta.notes.some((note) => note.content === "触发恢复"),
      "新写入的笔记应保留",
    );
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：只丢失 bindings 时仅恢复 bindings", () => {
  const dir = support.createSandbox();
  try {
    support.writeMeta(dir, {
      schemaVersion: 3,
      gitProjects: [],
      notes: [],
      identities: [IDENTITY],
      defaultIdentityId: IDENTITY.id,
    });
    writeJsonFile(defaultBackupFile(dir), backupData());

    const result = support.runCli(dir, ["note", "add", "只丢绑定"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), result.stderr);

    const meta = support.readMeta(dir);
    assert.deepStrictEqual(meta.identities, [IDENTITY]);
    assert.strictEqual(meta.defaultIdentityId, IDENTITY.id);
    assert.deepStrictEqual(meta.repoBindings, { "/repo/demo": [IDENTITY.id] });
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：清空后的身份不会从 bak 复活", () => {
  const dir = support.createSandbox();
  try {
    support.writeMeta(dir, {
      schemaVersion: 3,
      gitProjects: [],
      notes: [],
      identities: [],
      defaultIdentityId: null,
      repoBindings: {},
    });
    writeJsonFile(defaultBackupFile(dir), backupData());

    const result = support.runCli(dir, ["note", "add", "清空后写入"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(!result.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), result.stderr);

    const meta = support.readMeta(dir);
    assert.deepStrictEqual(meta.identities, []);
    assert.strictEqual(meta.defaultIdentityId, null);
    assert.deepStrictEqual(meta.repoBindings, {});
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：显式空数组不恢复身份", () => {
  const dir = support.createSandbox();
  try {
    support.writeMeta(dir, {
      schemaVersion: 3,
      gitProjects: [],
      notes: [],
      identities: [],
    });
    writeJsonFile(defaultBackupFile(dir), backupData());

    const result = support.runCli(dir, ["note", "add", "显式空数组"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), result.stderr);
    // 缺失的 defaultIdentityId / repoBindings 会先恢复，再因 identities 为空被校验剔除
    assert.ok(result.stderr.includes("defaultIdentityId, repoBindings"), result.stderr);
    assert.ok(result.stderr.includes("默认身份不存在"), result.stderr);

    const meta = support.readMeta(dir);
    assert.deepStrictEqual(meta.identities, []);
    assert.strictEqual(meta.defaultIdentityId, null);
    assert.deepStrictEqual(meta.repoBindings, {});
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：无 bak 或 bak 损坏时静默忽略且读命令不改写", () => {
  const dir = support.createSandbox();
  try {
    support.writeMeta(dir, { schemaVersion: 3, gitProjects: [], notes: [] });

    const noBackup = support.runCli(dir, ["note", "list"]);
    assert.strictEqual(noBackup.status, 0, noBackup.stderr);
    assert.ok(!noBackup.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), noBackup.stderr);

    writeJsonFile(defaultBackupFile(dir), "{ 坏镜像");
    const corruptBytes = fs.readFileSync(defaultBackupFile(dir));

    const broken = support.runCli(dir, ["note", "list"]);
    assert.strictEqual(broken.status, 0, broken.stderr);
    assert.ok(!broken.stderr.includes("IDENTITY_RESTORED_FROM_MIRROR"), broken.stderr);
    assert.ok(fs.readFileSync(defaultBackupFile(dir)).equals(corruptBytes), "读命令不应改写 bak");

    const write = support.runCli(dir, ["note", "add", "坏 bak 后写入"]);
    assert.strictEqual(write.status, 0, write.stderr);
    assert.deepStrictEqual(support.readMeta(dir).identities, []);
    assert.deepStrictEqual(support.readBackup(dir).identities, []);
  } finally {
    support.cleanup(dir);
  }
});

test("镜像：note add 后 meta 与 bak 字节一致", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["note", "add", "写入镜像"]);
    assert.strictEqual(result.status, 0, result.stderr);

    assert.ok(fs.readFileSync(defaultMetaFile(dir)).equals(fs.readFileSync(defaultBackupFile(dir))));
    assert.strictEqual(fs.statSync(defaultBackupFile(dir)).mode & 0o777, 0o600);
  } finally {
    support.cleanup(dir);
  }
});

test("拒写：v4 文件下 git 写命令同样退出码 3", () => {
  const dir = support.createSandbox();
  try {
    const meta = {
      schemaVersion: 4,
      gitProjects: ["/repo/demo"],
      notes: [],
      identities: [],
      defaultIdentityId: null,
      repoBindings: {},
    };
    writeJsonFile(defaultMetaFile(dir), meta);
    const metaBefore = fs.readFileSync(defaultMetaFile(dir));

    const result = support.runCli(dir, ["git", "clear", "--yes"]);
    assert.strictEqual(result.status, 3, result.stderr);
    assert.ok(result.stderr.includes("拒绝写入"), result.stderr);
    assert.ok(fs.readFileSync(defaultMetaFile(dir)).equals(metaBefore), "meta 不应被改写");
    assert.ok(!fs.existsSync(defaultBackupFile(dir)), "拒写不应创建 bak");
  } finally {
    support.cleanup(dir);
  }
});

test("拒写：schemaVersion 更高时写命令退出码 3 且不动 meta 与 bak", () => {
  const dir = support.createSandbox();
  try {
    const meta = {
      schemaVersion: 4,
      gitProjects: [],
      notes: [
        {
          id: 1800000000000,
          createdAt: "2026-12-18T10:00:00.000+08:00",
          date: "2026-12-18",
          time: "10:00:00",
          content: "新版笔记",
        },
      ],
      identities: [],
      defaultIdentityId: null,
      repoBindings: {},
      futureField: true,
    };
    writeJsonFile(defaultMetaFile(dir), meta);
    writeJsonFile(defaultBackupFile(dir), meta);
    const metaBefore = fs.readFileSync(defaultMetaFile(dir));
    const backupBefore = fs.readFileSync(defaultBackupFile(dir));

    const result = support.runCli(dir, ["note", "add", "不该写入"]);
    assert.strictEqual(result.status, 3, result.stderr);
    assert.ok(result.stderr.includes("拒绝写入"), result.stderr);
    assert.ok(fs.readFileSync(defaultMetaFile(dir)).equals(metaBefore), "meta 不应被改写");
    assert.ok(fs.readFileSync(defaultBackupFile(dir)).equals(backupBefore), "bak 不应被改写");

    const read = support.runCli(dir, ["note", "list"]);
    assert.strictEqual(read.status, 0, read.stderr);
    assert.ok(read.stdout.includes("新版笔记"), read.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("读取时把 gitProjects 子目录归一到仓库根，仅内存归一", () => {
  for (const schemaVersion of [2, 3]) {
    const dir = support.createSandbox();
    try {
      support.initGitRepo(dir);
      const sub = path.join(dir, "packages", "app");
      const missing = path.join(dir, "missing-project");
      fs.mkdirSync(sub, { recursive: true });
      const root = fs.realpathSync(dir);

      support.writeMeta(dir, {
        schemaVersion,
        gitProjects: [sub, root, missing],
        notes: [],
      });
      const before = fs.readFileSync(defaultMetaFile(dir));

      const list = support.runCli(dir, ["git", "list"]);
      assert.strictEqual(list.status, 0, list.stderr);
      assert.ok(list.stdout.includes(root), list.stdout);
      assert.ok(!list.stdout.includes(sub), list.stdout);
      assert.ok(list.stdout.includes(missing), list.stdout);
      assert.ok(fs.readFileSync(defaultMetaFile(dir)).equals(before), "读命令不应写盘");

      const write = support.runCli(dir, ["note", "add", "归一落盘"]);
      assert.strictEqual(write.status, 0, write.stderr);
      assert.deepStrictEqual(support.readMeta(dir).gitProjects, [root, missing]);
    } finally {
      support.cleanup(dir);
    }
  }
});
