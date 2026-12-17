const chalk = require("chalk");

const { formatCreatedAt, formatDate, readData, saveData } = require("../../infra/store");

function registerNoteCommand(program) {
  program
    .command("note")
    .argument("<action>", "动作：add(添加) / remove(删除) / list(列出)")
    .argument("[content]", "工作内容（add时必填）")
    .description('记录工作笔记：add "内容" | remove 序号 | list')
    .action(async (action, content) => {
      const data = await readData();
      const now = new Date();

      // 添加笔记
      if (action === "add") {
        if (!content) {
          console.log(chalk.red('❌ 请输入工作内容：work-report note add "今日工作"'));
          return;
        }
        data.notes.push({
          id: now.getTime(),
          createdAt: formatCreatedAt(now),
          date: formatDate(now),
          time: now.toLocaleTimeString(),
          content: content,
        });
        await saveData(data);
        console.log(chalk.green("✅ 笔记添加成功！"));
      }

      // 删除笔记
      else if (action === "remove") {
        const idx = Number(content) - 1;
        if (isNaN(idx) || idx < 0 || idx >= data.notes.length) {
          console.log(chalk.red("❌ 无效序号！先用 work-report note list 查看"));
          return;
        }
        const delNote = data.notes.splice(idx, 1);
        await saveData(data);
        console.log(chalk.green(`✅ 删除笔记：${delNote[0].content}`));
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
          .forEach((note, index) => {
            console.log(
              `${chalk.gray(index + 1)}. ${note.date} ${note.time} - ${chalk.white(note.content)}`,
            );
          });
        console.log("");
      } else {
        console.log(chalk.red("❌ 无效动作！支持 add / remove / list"));
      }
    });
}

exports.registerNoteCommand = registerNoteCommand;
