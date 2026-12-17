const chalk = require("chalk");

const { formatCreatedAt, formatDate, readData, saveData } = require("../../infra/store");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");

function registerNoteCommand(program) {
  const command = program
    .command("note")
    .argument("<action>", t("note.argument.action"))
    .argument("[content...]", t("note.argument.content"))
    .description(t("note.description"));

  withLangOption(command).action(async (action, contentParts) => {
      const data = await readData();
      const now = new Date();

      // 添加笔记：多词直接拼接，不再要求加引号
      if (action === "add") {
        const content = contentParts.join(" ").trim();
        if (!content) {
          console.error(chalk.red(t("note.error.requireContent")));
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
        console.log(chalk.green(t("note.added")));
      }

      // 删除笔记：序号与 list 展示顺序一致（最新在前）
      else if (action === "remove") {
        const index = Number(contentParts[0]) - 1;
        if (!Number.isInteger(index) || index < 0 || index >= data.notes.length) {
          console.error(chalk.red(t("note.error.invalidIndex")));
          process.exitCode = 2;
          return;
        }
        const target = data.notes.length - 1 - index;
        const [removed] = data.notes.splice(target, 1);
        await saveData(data);
        console.log(
          chalk.green(
            t("note.removed", {
              content: removed.content,
              date: removed.date,
              time: removed.time,
            }),
          ),
        );
      }

      // 列出所有笔记
      else if (action === "list") {
        if (data.notes.length === 0) {
          console.log(chalk.yellow(t("note.empty")));
          return;
        }
        console.log(chalk.blue(`\n${t("note.listTitle")}`));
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
        console.error(chalk.red(t("note.error.invalidAction")));
        process.exitCode = 2;
      }
    });
}

exports.registerNoteCommand = registerNoteCommand;
