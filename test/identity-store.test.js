const assert = require("node:assert");
const { test } = require("node:test");

const store = require("../src/infra/store");

const A = { id: "id_abcd1234", name: "Alice", email: "alice@example.com" };
const B = { id: "id_efgh5678", name: "Bob", email: "bob@example.com" };
const C = { id: "id_ijkl9012", name: "Carol", email: "carol@example.com" };
const D = { id: "id_mnop3456", name: "Dave", email: "dave@example.com" };

function captureStderr(fn) {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(" "));
  try {
    return { value: fn(), lines };
  } finally {
    console.error = original;
  }
}

test("normalize 补齐身份字段并固定 schemaVersion 3", () => {
  const data = store.normalize({
    schemaVersion: 2,
    identities: [{ id: A.id, name: " Alice ", email: " alice@example.com " }],
  });

  assert.strictEqual(data.schemaVersion, 3);
  assert.deepStrictEqual(data.identities, [
    { id: A.id, name: "Alice", email: "alice@example.com", label: "", createdAt: "" },
  ]);
  assert.strictEqual(data.defaultIdentityId, null);
  assert.deepStrictEqual(data.repoBindings, {});
});

test("normalize 丢弃非法 id、无名无邮箱与非法邮箱的身份", () => {
  const { value, lines } = captureStderr(() =>
    store.normalize({
      identities: [
        { id: "id_short", name: "非法 id" },
        { id: "bad_abcd1234", name: "前缀错误" },
        { id: "id_zzzz9999" },
        { id: "id_yyyy8888", email: "not-an-email" },
        { id: "id_xxxx7777", name: "仅姓名" },
      ],
    }),
  );

  assert.deepStrictEqual(value.identities, [
    { id: "id_xxxx7777", name: "仅姓名", email: "", label: "", createdAt: "" },
  ]);
  assert.ok(lines.some((line) => line.includes("已跳过 4 条")), lines.join("\n"));
});

test("normalize 按邮箱小写或姓名去重身份", () => {
  const data = store.normalize({
    identities: [
      { id: A.id, name: "Alice", email: "Alice@Example.com" },
      { id: B.id, name: "Alice 2", email: "alice@example.com" },
      { id: C.id, name: "NoMail" },
      { id: D.id, name: "NoMail" },
    ],
  });

  assert.deepStrictEqual(
    data.identities.map((identity) => identity.id),
    [A.id, C.id],
  );
  assert.strictEqual(data.identities[0].email, "Alice@Example.com");
});

test("normalize 将悬空默认身份置为 null 并告警", () => {
  const { value, lines } = captureStderr(() =>
    store.normalize({
      identities: [A],
      defaultIdentityId: "id_zzzz9999",
    }),
  );

  assert.strictEqual(value.defaultIdentityId, null);
  assert.ok(lines.some((line) => line.includes("默认身份不存在")), lines.join("\n"));
});

test("normalize 校验 repoBindings：绝对路径、数组归一与悬空 id 剔除", () => {
  const data = store.normalize({
    identities: [A, B],
    defaultIdentityId: A.id,
    repoBindings: {
      "/repo/ok": A.id,
      "/repo/list": [A.id, "id_zzzz9999", A.id, B.id],
      "relative/path": A.id,
      "/repo/ghost": "id_zzzz9999",
      "/repo/number": 42,
    },
  });

  assert.deepStrictEqual(data.repoBindings, {
    "/repo/ok": [A.id],
    "/repo/list": [A.id, B.id],
  });
});

test("normalize 按 id 去重，保留首条并计入跳过", () => {
  const { value, lines } = captureStderr(() =>
    store.normalize({
      identities: [A, { ...B, id: A.id }],
      defaultIdentityId: A.id,
      repoBindings: { "/repo/demo": A.id },
    }),
  );

  assert.deepStrictEqual(
    value.identities.map((identity) => identity.id),
    [A.id],
  );
  assert.strictEqual(value.defaultIdentityId, A.id);
  assert.deepStrictEqual(value.repoBindings, { "/repo/demo": [A.id] });
  assert.ok(lines.some((line) => line.includes("已跳过 1 条")), lines.join("\n"));
});

test("normalize 去重后悬空的 default 与 binding id 被剔除", () => {
  const { value, lines } = captureStderr(() =>
    store.normalize({
      identities: [A, { id: D.id, name: "Alice D", email: "ALICE@example.com" }],
      defaultIdentityId: D.id,
      repoBindings: { "/repo/demo": [D.id, A.id] },
    }),
  );

  assert.deepStrictEqual(
    value.identities.map((identity) => identity.id),
    [A.id],
  );
  assert.strictEqual(value.defaultIdentityId, null);
  assert.deepStrictEqual(value.repoBindings, { "/repo/demo": [A.id] });
  assert.ok(lines.some((line) => line.includes("默认身份不存在")), lines.join("\n"));
});

test("normalize 对已归一数据幂等", () => {
  const source = {
    schemaVersion: 2,
    notes: [{ id: 1700000000000, content: "笔记" }],
    gitProjects: ["/repo/demo"],
    identities: [A, B, { ...B, id: C.id }],
    defaultIdentityId: A.id,
    repoBindings: {
      "/repo/demo": [A.id, "id_zzzz9999"],
      "/repo/other": B.id,
      "relative": A.id,
    },
  };

  const once = store.normalize(source);
  const twice = store.normalize(once);

  assert.deepStrictEqual(twice, once);
  assert.strictEqual(JSON.stringify(twice), JSON.stringify(once));
});

test("normalize 以不可枚举字段带出原始 schemaVersion", () => {
  const data = store.normalize({ schemaVersion: 5, notes: [] });

  assert.strictEqual(data.schemaVersion, 3);
  assert.strictEqual(data.rawSchemaVersion, 5);
  assert.ok(!JSON.stringify(data).includes("rawSchemaVersion"));
});
