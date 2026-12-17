const { Option } = require("commander");

const { t } = require("../i18n");

// 全局与有选项的叶子命令注册隐藏的 --lang，保证选项出现在子命令之后也能解析；
// note 没有任何选项，一旦注册 Commander 会改写 help 的用法行，故由入口统一解析 argv
function withLangOption(command) {
  return command.addOption(new Option("--lang <locale>", t("cli.option.lang")).hideHelp());
}

exports.withLangOption = withLangOption;
