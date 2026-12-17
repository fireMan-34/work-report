const chalk = require("chalk");
const path = require("node:path");
const { copy } = require("copy-paste");

const { NEXT_LINE_REGEXP } = require("../../../constants");
const { getGitProjectDayReport, getGitRepoName } = require("../../../util/git");
const { readData, formatDate } = require("../../infra/store");
const { renderReport } = require("../../domain/render");

function registerReportCommand(program) {
  program
    .command("report")
    .description("生成今日工作日志，并自动复制到剪贴板")
    .action(async () => {
      const data = await readData();
      const today = formatDate(new Date());

      // 筛选今日数据
      const todayNotes = data.notes.filter((n) => n.date === today);
      const dayWorks = [];

      for (const project of data.gitProjects) {
        const projectPath = path.resolve(project);
        const projectName = getGitRepoName(projectPath);
        const projectGitLog = getGitProjectDayReport(projectPath, today);
        if (projectGitLog.length > 0) {
          const logs = projectGitLog.split(NEXT_LINE_REGEXP).reverse();
          dayWorks.push(...logs.map((log) => `${projectName}：${log}`));
        }
      }

      const report = renderReport({ todayNotes, dayWorks });

      // 输出日志
      console.log(chalk.blue("\n" + "=".repeat(40)));
      console.log(report);
      console.log(chalk.blue("=".repeat(40)));

      // 复制到剪贴板
      await copy(report);
      console.log(chalk.green("\n✅ 日报已复制到剪贴板！直接粘贴使用"));
    });
}

exports.registerReportCommand = registerReportCommand;
