const chalk = require("chalk");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const { readData, saveData } = require("../../infra/store");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");

// 校验当前目录是否为Git项目
function isGitRepo() {
  return fs.existsSync(path.join(process.cwd(), ".git"));
}

function confirmClear() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(t("git.confirmClear"), (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

function registerGitCommand(program) {
  const command = program
    .command("git")
    .argument("<action>", t("git.argument.action"))
    .description(t("git.description"))
    .option("-y, --yes", t("git.option.yes"));

  withLangOption(command).action(async (action, options) => {
      const data = await readData();
      const currentPath = process.cwd();

      if (action === "add") {
        if (!isGitRepo()) {
          console.error(chalk.red(t("git.error.notRepo")));
          process.exitCode = 2;
          return;
        }
        if (data.gitProjects.includes(currentPath)) {
          console.log(chalk.yellow(t("git.alreadyTracked")));
          return;
        }
        data.gitProjects.push(currentPath);
        await saveData(data);
        console.log(chalk.green(t("git.added")));
        console.log(chalk.green(currentPath));
      } else if (action === "remove") {
        const index = data.gitProjects.indexOf(currentPath);
        if (index === -1) {
          console.log(chalk.yellow(t("git.notTracked")));
          return;
        }
        data.gitProjects.splice(index, 1);
        await saveData(data);
        console.log(chalk.green(t("git.removed")));
        console.log(chalk.green(currentPath));
      } else if (action === "list") {
        console.log(chalk.blue("\n" + "=".repeat(40)));
        console.log(chalk.blue(t("git.listTitle")));
        data.gitProjects.forEach((p, i) => {
          console.log(`${i + 1}. ${p}`);
        });
      } else if (action === "clear") {
        if (!options.yes) {
          if (!process.stdin.isTTY) {
            console.error(t("git.error.needYes"));
            process.exitCode = 2;
            return;
          }
          const confirmed = await confirmClear();
          if (!confirmed) {
            console.log(chalk.yellow(t("git.clearCancelled")));
            return;
          }
        }
        data.gitProjects = [];
        await saveData(data);
        console.log(chalk.green(t("git.cleared")));
      } else {
        console.error(chalk.red(t("git.error.invalidAction")));
        process.exitCode = 2;
      }
    });
}

exports.registerGitCommand = registerGitCommand;
