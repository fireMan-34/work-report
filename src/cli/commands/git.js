const chalk = require("chalk");
const fs = require("fs-extra");
const path = require("node:path");

const { readData, saveData } = require("../../infra/store");

// 校验当前目录是否为Git项目
function isGitRepo() {
  return fs.pathExistsSync(path.join(process.cwd(), ".git"));
}

function registerGitCommand(program) {
  program
    .command("git")
    .argument("<action>", "动作：add(添加追踪) / remove(移除追踪) / list(列出) / clear(清空)")
    .description("追踪当前路径的Git项目 | 移除追踪")
    .action(async (action) => {
      const data = await readData();
      const currentPath = process.cwd();

      if (action === "add") {
        if (!isGitRepo()) {
          console.log(chalk.red("❌ 当前目录不是Git项目！"));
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
        data.gitProjects = [];
        await saveData(data);
        console.log(chalk.green(`✅ 已清空Git项目追踪列表`));
      } else {
        console.log(chalk.red("❌ 无效动作！仅支持 add / remove /list"));
      }
    });
}

exports.registerGitCommand = registerGitCommand;
