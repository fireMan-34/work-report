const chalk = require("chalk");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const { readData, saveData } = require("../../infra/store");
const { withLangOption } = require("../lang");

// 校验当前目录是否为Git项目
function isGitRepo() {
  return fs.existsSync(path.join(process.cwd(), ".git"));
}

function confirmClear() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question("确认清空 Git 项目追踪列表？(y/N) ", (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

function registerGitCommand(program) {
  const command = program
    .command("git")
    .argument("<action>", "动作：add(添加追踪) / remove(移除追踪) / list(列出) / clear(清空)")
    .description("追踪当前路径的Git项目 | 移除追踪")
    .option("-y, --yes", "清空追踪列表时跳过确认");

  withLangOption(command).action(async (action, options) => {
      const data = await readData();
      const currentPath = process.cwd();

      if (action === "add") {
        if (!isGitRepo()) {
          console.error(chalk.red("❌ 当前目录不是Git项目！"));
          process.exitCode = 2;
          return;
        }
        if (data.gitProjects.includes(currentPath)) {
          console.log(chalk.yellow("⚠️  当前项目已在追踪列表中"));
          return;
        }
        data.gitProjects.push(currentPath);
        await saveData(data);
        console.log(chalk.green(`✅ 成功追踪Git项目：`));
        console.log(chalk.green(currentPath));
      } else if (action === "remove") {
        const index = data.gitProjects.indexOf(currentPath);
        if (index === -1) {
          console.log(chalk.yellow("⚠️  当前项目未被追踪"));
          return;
        }
        data.gitProjects.splice(index, 1);
        await saveData(data);
        console.log(chalk.green(`✅ 已移除Git项目追踪：`));
        console.log(chalk.green(currentPath));
      } else if (action === "list") {
        console.log(chalk.blue("\n" + "=".repeat(40)));
        console.log(chalk.blue("Git项目追踪列表："));
        data.gitProjects.forEach((p, i) => {
          console.log(`${i + 1}. ${p}`);
        });
      } else if (action === "clear") {
        if (!options.yes) {
          if (!process.stdin.isTTY) {
            console.error("❌ 非交互环境清空追踪列表需要加 --yes 确认");
            process.exitCode = 2;
            return;
          }
          const confirmed = await confirmClear();
          if (!confirmed) {
            console.log(chalk.yellow("⚠️  已取消清空追踪列表"));
            return;
          }
        }
        data.gitProjects = [];
        await saveData(data);
        console.log(chalk.green(`✅ 已清空Git项目追踪列表`));
      } else {
        console.error(chalk.red("❌ 无效动作！仅支持 add / remove /list"));
        process.exitCode = 2;
      }
    });
}

exports.registerGitCommand = registerGitCommand;
