#!/usr/bin/env node
const { resolveLocale, setLocale, t } = require("./src/i18n");

// 先于 program 解析语言，保证帮助文案与后续输出使用同一语言；
// 解析后从 argv 移除 --lang，避免 Commander 在无选项的子命令上报未知选项；
// 缺值不移除，交由 Commander 按未知选项报错（退出码 1）
function extractLangArg(argv) {
  const rest = [];
  let value;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--lang") {
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("-")) {
        value = next;
        index += 1;
        continue;
      }
      rest.push(arg);
      continue;
    }

    if (arg.startsWith("--lang=")) {
      value = arg.slice("--lang=".length);
      continue;
    }

    rest.push(arg);
  }

  return { value, rest };
}

const { value: langArg, rest } = extractLangArg(process.argv.slice(2));
const locale = resolveLocale(langArg);
if (!locale) {
  setLocale(resolveLocale());
  process.stderr.write(`${t("common.error.unsupportedLocale", { value: langArg })}\n`);
  process.exit(2);
}
setLocale(locale);
process.argv = [process.argv[0], process.argv[1], ...rest];

const { program } = require("./src/cli/program");

program.parseAsync().catch((error) => {
  console.error(t("common.errorPrefix", { message: (error && error.message) || error }));
  if (process.env.WORK_REPORT_DEBUG === "1" && error && error.stack) {
    console.error(error.stack);
  }
  process.exitCode = Number.isInteger(error && error.exitCode) ? error.exitCode : 1;
});
