const { t } = require("../i18n");

// 全局与各叶子命令都注册 --lang，保证选项出现在子命令之后也能解析，并在 help 中可见
function withLangOption(command) {
  return command.option("--lang <locale>", t("cli.option.lang"));
}

exports.withLangOption = withLangOption;
