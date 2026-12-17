const chalk = require("chalk");

const { formatCreatedAt, formatDate, readData, saveData } = require("../../infra/store");

function registerNoteCommand(program) {
  program
    .command("note")
    .argument("<action>", "动作：add(添加) / remove(删除) / list(列出)")
    .argument("[content...]", "工作内容（add 时必填，可多词）")
    .description('记录工作笔记：add "内容" | remove 序号 | list')
    .action(async (action, contentParts) => {
      const data = await readData();
      const now = new Date();

      // 添加笔记：多词直接拼接，不再要求加引号
      if (action === "add") {
        const content = contentParts.join(" ").trim();
        if (!content) {
          console.error(chalk.red('❌ 请输入工作内容：work-report note add "今日工作"'));
          process.exitCode = 2;
          return;
        }
        data.notes.push({
          id: now.getTime(),
          createdAt: formatCreatedAt(now),
          date: formatDate(now),
          time: now.toLocaleTimeString(),
          content,
        });
        await saveData(data);
        console.log(chalk.green("✅ 笔记添加成功！"));
      }

      // 删除笔记：序号与 list 展示顺序一致（最新在前）
      else if (action === "remove") {
        const index = Number(contentParts[0]) - 1;
        if (!Number.isInteger(index) || index < 0 || index >= data.notes.length) {
          console.error(chalk.red("❌ 无效序号！先用 work-report note list 查看"));
          process.exitCode = 2;
          return;
        }
        const target = data.notes.length - 1 - index;
        const [removed] = data.notes.splice(target, 1);
        await saveData(data);
        console.log(
          chalk.green(`✅ 删除笔记：${removed.content}（${removed.date} ${removed.time}）`),
        );
      }

      // 列出所有笔记
      else if (action === "list") {
        if (data.notes.length === 0) {
          console.log(chalk.yellow("📝 暂无工作笔记"));
          return;
        }
        console.log(chalk.blue("\n📝 所有工作笔记："));
        data.notes
          .map((item) => item)
          .reverse()
          .forEach((note, i) => {
            console.log(
              `${chalk.gray(i + 1)}. ${note.date} ${note.time} - ${chalk.white(note.content)}`,
            );
          });
        console.log("");
      } else {
        console.error(chalk.red("❌ 无效动作！支持 add / remove / list"));
        process.exitCode = 2;
      }
    });
}

exports.registerNoteCommand = registerNoteCommand;
