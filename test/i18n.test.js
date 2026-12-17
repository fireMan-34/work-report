const assert = require("node:assert");
const { test } = require("node:test");

const i18n = require("../src/i18n");
const en = require("../src/i18n/messages/en");
const support = require("./support");

function withEnv(name, value, fn) {
  const previous = process.env[name];
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
  try {
    return fn();
  } finally {
    if (previous === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = previous;
    }
  }
}

test("未设置 WORK_REPORT_LANG 时默认 zh-CN 且不读取 LANG/LC_ALL", () => {
  const before = i18n.getLocale();
  try {
    withEnv("WORK_REPORT_LANG", undefined, () => {
      withEnv("LANG", "en_US.UTF-8", () => {
        withEnv("LC_ALL", "en_US.UTF-8", () => {
          assert.strictEqual(i18n.resolveLocale(), "zh-CN");
        });
      });
    });
  } finally {
    i18n.setLocale(before);
  }
});

test("resolveLocale 将 zh* 与 en* 归一化，C/POSIX/空归为中文", () => {
  assert.strictEqual(i18n.resolveLocale("zh"), "zh-CN");
  assert.strictEqual(i18n.resolveLocale("zh-TW"), "zh-CN");
  assert.strictEqual(i18n.resolveLocale("EN"), "en");
  assert.strictEqual(i18n.resolveLocale("en_US.UTF-8"), "en");
  assert.strictEqual(i18n.resolveLocale("C"), "zh-CN");
  assert.strictEqual(i18n.resolveLocale("POSIX"), "zh-CN");
  assert.strictEqual(i18n.resolveLocale(""), "zh-CN");
  assert.strictEqual(i18n.resolveLocale("  en  "), "en");
});

test("非法显式语言返回空串，非法环境变量被忽略", () => {
  assert.strictEqual(i18n.resolveLocale("fr-FR"), "");
  assert.strictEqual(i18n.resolveLocale("zh_CN.GBK"), "zh-CN");
  withEnv("WORK_REPORT_LANG", "fr-FR", () => {
    assert.strictEqual(i18n.resolveLocale(), "zh-CN");
  });
  withEnv("WORK_REPORT_LANG", "en", () => {
    assert.strictEqual(i18n.resolveLocale(), "en");
  });
});

test("setLocale 切换语言，非法语言不生效", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("en");
    assert.strictEqual(i18n.getLocale(), "en");
    i18n.setLocale("de");
    assert.strictEqual(i18n.getLocale(), "en");
    i18n.setLocale("zh-CN");
    assert.strictEqual(i18n.getLocale(), "zh-CN");
  } finally {
    i18n.setLocale(before);
  }
});

test("t 支持参数插值，缺键回退中文后仍缺则原样返回", () => {
  const before = i18n.getLocale();
  const saved = en["period.title.day"];
  try {
    i18n.setLocale("zh-CN");
    assert.strictEqual(
      i18n.t("period.title.day", { date: "2026-12-17" }),
      "2026-12-17 工作日报",
    );
    assert.strictEqual(i18n.t("missing.key"), "missing.key");

    delete en["period.title.day"];
    i18n.setLocale("en");
    assert.strictEqual(
      i18n.t("period.title.day", { date: "2026-12-17" }),
      "2026-12-17 工作日报",
    );
  } finally {
    en["period.title.day"] = saved;
    i18n.setLocale(before);
  }
});

test("zh-CN 与 en 的键集合严格一致", () => {
  const zhCN = require("../src/i18n/messages/zh-CN");
  assert.deepStrictEqual(Object.keys(en).sort(), Object.keys(zhCN).sort());
});

test("复数按 Intl.PluralRules 选择中文与英文分支", () => {
  const before = i18n.getLocale();
  try {
    i18n.setLocale("en");
    assert.match(
      i18n.t("report.foldedHint", { count: 1, summary: "Empty commit 1" }),
      /^Folded 1 noise item: Empty commit 1/,
    );
    assert.match(
      i18n.t("report.foldedHint", { count: 3, summary: "Empty commit 3" }),
      /^Folded 3 noise items: Empty commit 3/,
    );

    i18n.setLocale("zh-CN");
    assert.strictEqual(
      i18n.t("report.foldedHint", { count: 2, summary: "空提交 2" }),
      "已折叠 2 条噪音：空提交 2（用 work-report report --show-noise 查看）",
    );
  } finally {
    i18n.setLocale(before);
  }
});

test("默认 help 与各子命令 help 均显示 --lang", () => {
  const dir = support.createSandbox();
  try {
    for (const args of [["--help"], ["git", "--help"], ["note", "--help"], ["report", "--help"]]) {
      const result = support.runCli(dir, args);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes("--lang <locale>"), `${args.join(" ")}\n${result.stdout}`);
    }
  } finally {
    support.cleanup(dir);
  }
});

test("--lang en 时 help 中的 --lang 说明为英文", () => {
  const dir = support.createSandbox();
  try {
    const result = support.runCli(dir, ["--help", "--lang", "en"]);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("--lang <locale>"), result.stdout);
    assert.ok(result.stdout.includes("Output language"), result.stdout);
    assert.ok(!result.stdout.includes("输出语言"), result.stdout);
  } finally {
    support.cleanup(dir);
  }
});

test("CLI 接受 --lang，非法语言以退出码 2 结束", () => {
  const dir = support.createSandbox();
  try {
    const accepted = support.runCli(dir, ["note", "list", "--lang", "en"]);
    assert.strictEqual(accepted.status, 0, accepted.stderr);

    const invalid = support.runCli(dir, ["--lang", "fr", "--help"]);
    assert.strictEqual(invalid.status, 2, invalid.stderr);
    assert.ok(invalid.stderr.includes("不支持的语言"), invalid.stderr);
    assert.ok(invalid.stderr.includes("fr"), invalid.stderr);
    assert.strictEqual(invalid.stdout, "");
  } finally {
    support.cleanup(dir);
  }
});
