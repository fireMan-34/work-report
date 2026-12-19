const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test, after } = require("node:test");

const { createSandbox, createTempDir, cleanup } = require("./support");

const sandbox = createSandbox();
const store = require(path.join(sandbox, "src", "infra", "templates.js"));
const builtinDir = path.join(sandbox, "src", "templates");

after(() => cleanup(sandbox));

function resetBuiltin() {
  fs.rmSync(builtinDir, { recursive: true, force: true });
}

function seedBuiltin(name, content) {
  fs.mkdirSync(builtinDir, { recursive: true });
  fs.writeFileSync(path.join(builtinDir, `${name}.tmpl`), content);
}

// 每个用例独立 cwd 与全局数据目录，WORK_REPORT_DATA_DIR 复用 store 约定
function withStore(run) {
  const root = createTempDir();
  const cwd = path.join(root, "project");
  const globalDir = path.join(root, "global");
  fs.mkdirSync(cwd, { recursive: true });

  const previous = process.env.WORK_REPORT_DATA_DIR;
  process.env.WORK_REPORT_DATA_DIR = globalDir;

  try {
    return run({ root, cwd, globalDir });
  } finally {
    if (previous === undefined) delete process.env.WORK_REPORT_DATA_DIR;
    else process.env.WORK_REPORT_DATA_DIR = previous;
    cleanup(root);
  }
}

function projectDir(cwd) {
  return path.join(cwd, ".work-report", "templates");
}

function writeTemplate(dir, name, content) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.tmpl`), content);
}

test("三层解析按项目 > 全局 > 内置，并标注遮蔽来源", () => {
  resetBuiltin();
  seedBuiltin("shared", "builtin");
  seedBuiltin("builtin-only", "builtin");

  withStore(({ cwd, globalDir }) => {
    writeTemplate(path.join(globalDir, "templates"), "shared", "global");
    writeTemplate(path.join(globalDir, "templates"), "global-only", "global");
    writeTemplate(projectDir(cwd), "shared", "project");
    writeTemplate(projectDir(cwd), "project-only", "project");

    const entries = store.listTemplates({ cwd });
    const entry = (source, name) =>
      entries.find((item) => item.source === source && item.name === name);

    assert.strictEqual(entry("project", "shared").shadowed, false);
    assert.deepStrictEqual(
      [entry("global", "shared").shadowed, entry("global", "shared").shadowedBy],
      [true, "project"],
    );
    assert.deepStrictEqual(
      [entry("builtin", "shared").shadowed, entry("builtin", "shared").shadowedBy],
      [true, "project"],
    );
    assert.strictEqual(store.loadTemplate("shared", { cwd }).content, "project");
    assert.strictEqual(store.loadTemplate("global-only", { cwd }).source, "global");
    assert.strictEqual(store.loadTemplate("builtin-only", { cwd }).source, "builtin");
  });
});

test("项目层缺失时只列全局与内置", () => {
  resetBuiltin();
  seedBuiltin("builtin-only", "builtin");

  withStore(({ cwd, globalDir }) => {
    writeTemplate(path.join(globalDir, "templates"), "global-only", "global");
    const entries = store.listTemplates({ cwd });
    assert.deepStrictEqual(
      entries.map((item) => `${item.source}:${item.name}`).sort(),
      ["builtin:builtin-only", "global:global-only"],
    );
    assert.ok(entries.every((item) => item.shadowed === false));
  });
});

test("rename 冲突退 3，成功后旧名消失", () => {
  withStore(({ cwd }) => {
    store.createTemplate("alpha", "A", { cwd });
    store.createTemplate("beta", "B", { cwd });

    assert.throws(
      () => store.renameTemplate("alpha", "beta", { cwd }),
      (error) => error.code === "TEMPLATE_EXISTS" && error.exitCode === 3,
    );
    assert.strictEqual(store.loadTemplate("alpha", { cwd }).content, "A");
    assert.strictEqual(store.loadTemplate("beta", { cwd }).content, "B");

    store.renameTemplate("alpha", "gamma", { cwd });
    assert.strictEqual(store.loadTemplate("gamma", { cwd }).content, "A");
    assert.throws(() => store.loadTemplate("alpha", { cwd }), { code: "TEMPLATE_NOT_FOUND" });
  });
});

test("remove 拒绝内置层", () => {
  resetBuiltin();
  seedBuiltin("builtin-only", "builtin");

  withStore(({ cwd }) => {
    assert.throws(
      () => store.removeTemplate("builtin-only", { cwd }),
      (error) => error.code === "TEMPLATE_READ_ONLY" && error.exitCode === 3,
    );
    assert.ok(fs.existsSync(path.join(builtinDir, "builtin-only.tmpl")));
  });
});

test("不可写目录写入退 3 且不残留临时文件", () => {
  withStore(({ root, cwd }) => {
    const base = path.join(cwd, ".work-report");
    fs.mkdirSync(base, { recursive: true });
    fs.writeFileSync(path.join(base, "templates"), "not a directory");

    assert.throws(
      () => store.createTemplate("draft", "x", { cwd }),
      (error) => error.code === "TEMPLATE_WRITE_FAILED" && error.exitCode === 3,
    );
    assert.deepStrictEqual(
      fs.readdirSync(base).filter((name) => name.includes(".tmp-")),
      [],
    );

    if (process.getuid && process.getuid() !== 0) {
      const readOnly = path.join(root, "read-only");
      fs.mkdirSync(readOnly);
      fs.chmodSync(readOnly, 0o555);
      assert.throws(
        () => store.createTemplate("blocked", "x", { cwd: readOnly }),
        (error) => error.exitCode === 3,
      );
      assert.deepStrictEqual(
        fs.readdirSync(readOnly).filter((name) => name.includes(".tmp-")),
        [],
      );
    }
  });
});

test("draft 命名唯一，安装成功后清理草稿", () => {
  withStore(({ cwd }) => {
    const first = store.writeDraft("draft", "v1", { cwd });
    const second = store.writeDraft("draft", "v2", { cwd });
    assert.notStrictEqual(first.path, second.path);

    store.installDraft(first.path, { cwd });
    assert.strictEqual(store.loadTemplate("draft", { cwd }).content, "v1");
    assert.ok(!fs.existsSync(first.path));
    assert.ok(fs.existsSync(second.path));
    assert.strictEqual(store.discardDraft(second.path), true);
    assert.strictEqual(store.discardDraft(second.path), false);
  });
});

test("编辑器失败退 3 且保留 draft，成功走 VISUAL 兜底", () => {
  withStore(({ root, cwd }) => {
    const draft = store.writeDraft("edit", "x", { cwd });

    const fail = path.join(root, "editor-fail.js");
    fs.writeFileSync(fail, "process.exit(1);\n");
    assert.throws(
      () => store.openInEditor(draft.path, { env: { EDITOR: `${process.execPath} ${fail}` } }),
      (error) =>
        error.code === "TEMPLATE_EDITOR_FAILED" &&
        error.exitCode === 3 &&
        error.message.includes(draft.path),
    );
    assert.ok(fs.existsSync(draft.path));
    assert.throws(() => store.openInEditor(draft.path, { env: {} }), {
      code: "TEMPLATE_EDITOR_MISSING",
      exitCode: 3,
    });

    const ok = path.join(root, "editor-ok.js");
    fs.writeFileSync(ok, 'require("node:fs").writeFileSync(process.argv[2] + ".opened", "1");\n');
    assert.strictEqual(
      store.openInEditor(draft.path, { env: { VISUAL: `${process.execPath} ${ok}` } }).path,
      draft.path,
    );
    assert.ok(fs.existsSync(`${draft.path}.opened`));
  });
});

test("模板名校验边界与 Windows 保留名", () => {
  for (const name of ["a", "a-b", "a1", "x".repeat(32), "com0"]) {
    assert.strictEqual(store.validateTemplateName(name), true, name);
  }
  for (const name of [
    "",
    ".",
    "..",
    "a/b",
    "a\\b",
    "A",
    "-a",
    "a_",
    "a".repeat(33),
    "con",
    "CON",
    "prn",
    "aux",
    "nul",
    "com1",
    "COM9",
    "lpt1",
    "LPT9",
    null,
    123,
  ]) {
    assert.strictEqual(store.validateTemplateName(name), false, String(name));
  }
});

test("符号链接指向作用域外时拒绝加载", () => {
  withStore(({ root, cwd }) => {
    const outside = path.join(root, "outside.tmpl");
    fs.writeFileSync(outside, "outside");

    const dir = projectDir(cwd);
    fs.mkdirSync(dir, { recursive: true });
    fs.symlinkSync(outside, path.join(dir, "evil.tmpl"));

    assert.throws(
      () => store.loadTemplate("evil", { cwd }),
      (error) => error.code === "TEMPLATE_OUTSIDE_SCOPE" && error.exitCode === 3,
    );
  });
});
