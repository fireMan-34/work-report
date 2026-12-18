const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const { runIdentityFlow } = require("../src/cli/commands/identity-flow");
const i18n = require("../src/i18n");
const support = require("./support");

const A = { id: "id_abcd1234", name: "Alice", email: "alice@example.com", label: "", createdAt: "" };
const B = { id: "id_efgh5678", name: "Bob", email: "bob@example.com", label: "", createdAt: "" };

function createHarness(data, { isTTY = true, answers = [], askError } = {}) {
  const dir = support.createTempDir();
  const metaFile = path.join(dir, "meta.json");
  const backupFile = path.join(dir, "meta.bak.json");
  const body = JSON.stringify(data, null, 2);
  fs.writeFileSync(metaFile, body);
  fs.writeFileSync(backupFile, body);

  let asked = 0;
  let loadCalls = 0;
  let saveCalls = 0;
  const questions = [];
  const outLines = [];

  const options = {
    isTTY,
    repoKey: "/repo/demo",
    ask: async (question) => {
      asked += 1;
      questions.push(question);
      if (askError) throw askError;
      if (answers.length === 0) throw new Error("unexpected ask");
      return answers.shift();
    },
    load: async () => {
      loadCalls += 1;
      return JSON.parse(fs.readFileSync(metaFile, "utf-8"));
    },
    save: async (next) => {
      saveCalls += 1;
      const text = JSON.stringify(next, null, 2);
      fs.writeFileSync(metaFile, text);
      fs.writeFileSync(backupFile, text);
    },
    out: (line) => outLines.push(String(line)),
    err: () => {},
  };

  return {
    dir,
    options,
    questions,
    outLines,
    get asked() {
      return asked;
    },
    get loadCalls() {
      return loadCalls;
    },
    get saveCalls() {
      return saveCalls;
    },
    readMeta() {
      return JSON.parse(fs.readFileSync(metaFile, "utf-8"));
    },
    unchanged() {
      return (
        fs.readFileSync(metaFile, "utf-8") === body &&
        fs.readFileSync(backupFile, "utf-8") === body
      );
    },
  };
}

function baseData(overrides = {}) {
  return {
    schemaVersion: 3,
    gitProjects: [],
    notes: [],
    identities: [A, B],
    defaultIdentityId: null,
    repoBindings: {},
    ...overrides,
  };
}

test("分支：无身份时提示先添加并退出 2，不写文件", async () => {
  const harness = createHarness(baseData({ identities: [] }));
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 2);
    assert.strictEqual(harness.asked, 0);
    assert.strictEqual(harness.saveCalls, 0);
    assert.ok(harness.unchanged());
  } finally {
    support.cleanup(harness.dir);
  }
});

test("分支：单身份未绑定需确认，首身份不自动设为默认", async () => {
  const harness = createHarness(baseData({ identities: [A] }), { answers: ["y"] });
  try {
    const code = await runIdentityFlow(harness.options);
    assert.strictEqual(code, 0);
    assert.strictEqual(harness.asked, 1);
    assert.strictEqual(harness.saveCalls, 1);

    const meta = harness.readMeta();
    assert.deepStrictEqual(meta.repoBindings, { "/repo/demo": [A.id] });
    assert.strictEqual(meta.defaultIdentityId, null);
  } finally {
    support.cleanup(harness.dir);
  }

  const cancelled = createHarness(baseData({ identities: [A] }), { answers: ["n"] });
  try {
    assert.strictEqual(await runIdentityFlow(cancelled.options), 0);
    assert.strictEqual(cancelled.saveCalls, 0);
    assert.ok(cancelled.unchanged());
  } finally {
    support.cleanup(cancelled.dir);
  }
});

test("分支：多身份未绑定时按编号选择", async () => {
  const harness = createHarness(baseData(), { answers: ["2"] });
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 0);
    assert.deepStrictEqual(harness.readMeta().repoBindings, { "/repo/demo": [B.id] });
    assert.strictEqual(harness.readMeta().defaultIdentityId, null);
  } finally {
    support.cleanup(harness.dir);
  }
});

test("分支：已绑定后可重选其他身份", async () => {
  const harness = createHarness(
    baseData({ repoBindings: { "/repo/demo": [A.id] } }),
    { answers: ["2"] },
  );
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 0);
    assert.deepStrictEqual(harness.readMeta().repoBindings, { "/repo/demo": [B.id] });
  } finally {
    support.cleanup(harness.dir);
  }
});

test("分支：q 或空回车取消且退出 0，不写文件", async () => {
  for (const answer of ["q", ""]) {
    const harness = createHarness(baseData(), { answers: [answer] });
    try {
      assert.strictEqual(await runIdentityFlow(harness.options), 0);
      assert.strictEqual(harness.saveCalls, 0);
      assert.ok(harness.unchanged());
    } finally {
      support.cleanup(harness.dir);
    }
  }
});

test("分支：非法输入最多 3 次，随后退出 2 且不写文件", async () => {
  const harness = createHarness(baseData(), { answers: ["x", "0", "99"] });
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 2);
    assert.strictEqual(harness.asked, 3);
    assert.strictEqual(harness.saveCalls, 0);
    assert.ok(harness.unchanged());
  } finally {
    support.cleanup(harness.dir);
  }
});

test("分支：Ctrl+C 返回 130 且不写文件", async () => {
  const error = new Error("SIGINT");
  error.code = "SIGINT";
  const harness = createHarness(baseData(), { askError: error });
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 130);
    assert.strictEqual(harness.saveCalls, 0);
    assert.ok(harness.unchanged());
  } finally {
    support.cleanup(harness.dir);
  }
});

test("分支：非 TTY 不调用 ask、不写文件并退出 2", async () => {
  const harness = createHarness(baseData(), { isTTY: false });
  try {
    assert.strictEqual(await runIdentityFlow(harness.options), 2);
    assert.strictEqual(harness.asked, 0);
    assert.strictEqual(harness.loadCalls, 0);
    assert.strictEqual(harness.saveCalls, 0);
    assert.ok(harness.unchanged());
  } finally {
    support.cleanup(harness.dir);
  }
});

test("英文文案：多身份选择提示为英文", async () => {
  const before = i18n.getLocale();
  const harness = createHarness(baseData(), { answers: ["1"] });
  try {
    i18n.setLocale("en");
    assert.strictEqual(await runIdentityFlow(harness.options), 0);
    assert.ok(harness.outLines.includes("Identities:"), harness.outLines.join("\n"));
    assert.ok(
      harness.questions[0].includes("Select the identity index to bind"),
      harness.questions[0],
    );
  } finally {
    i18n.setLocale(before);
    support.cleanup(harness.dir);
  }
});
