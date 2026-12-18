const chalk = require("chalk");
const path = require("node:path");
const readline = require("node:readline");

const { getRepoRoot, resolveProjectIdentity } = require("../../infra/git");
const { readData, saveData } = require("../../infra/store");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");

function confirmClear() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(t("git.confirmClear"), (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

function formatIdentity(authors) {
  if (authors.length === 0) return t("git.list.identityNone");
  return authors
    .map((author) => {
      if (!author.email) return author.name;
      return author.name ? `${author.name} <${author.email}>` : author.email;
    })
    .join(", ");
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
      const repoRoot = await getRepoRoot(currentPath);
      const targetPath = repoRoot || path.resolve(currentPath);

      if (action === "add") {
        if (!repoRoot) {
          console.error(chalk.red(t("git.error.notRepo")));
          process.exitCode = 2;
          return;
        }
        if (data.gitProjects.includes(repoRoot)) {
          console.log(chalk.yellow(t("git.alreadyTracked")));
          return;
        }
        data.gitProjects.push(repoRoot);
        await saveData(data);
        console.log(chalk.green(t("git.added")));
        console.log(chalk.green(repoRoot));
      } else if (action === "remove") {
        const index = data.gitProjects.indexOf(targetPath);
        if (index === -1) {
          console.log(chalk.yellow(t("git.notTracked")));
          return;
        }
        data.gitProjects.splice(index, 1);
        await saveData(data);
        console.log(chalk.green(t("git.removed")));
        console.log(chalk.green(targetPath));
      } else if (action === "list") {
        console.log(chalk.blue("\n" + "=".repeat(40)));
        console.log(chalk.blue(t("git.listTitle")));
        if (data.gitProjects.length > 0) {
          console.log(t("git.list.columns"));
        }
        for (const [index, project] of data.gitProjects.entries()) {
          const identity = await resolveProjectIdentity(project);
          const source = t(`git.list.source.${identity.source}`);
          console.log(
            `${index + 1}. ${project} | ${formatIdentity(identity.authors)} | ${source}`,
          );
        }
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
