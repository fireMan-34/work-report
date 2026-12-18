const { Command } = require("commander");

const pkg = require("../../package.json");
const { t } = require("../i18n");
const { withLangOption } = require("./lang");
const { registerGitCommand } = require("./commands/git");
const { registerIdentityCommand, whoamiAction } = require("./commands/identity");
const { registerNoteCommand } = require("./commands/note");
const { registerReportCommand } = require("./commands/report");

// 初始化命令行工具，版本号以 package.json 为唯一来源
const program = new Command();
program
  .name("work-report")
  .description(t("cli.description"))
  .version(pkg.version)
  .addHelpText("after", t("cli.helpDaily"));

withLangOption(program);

registerGitCommand(program);
registerIdentityCommand(program);
registerNoteCommand(program);
registerReportCommand(program);

const whoami = program
  .command("whoami", { hidden: true })
  .description(t("identity.whoami.description"));
withLangOption(whoami).action(whoamiAction);

exports.program = program;
