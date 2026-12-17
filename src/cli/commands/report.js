const chalk = require("chalk");
const path = require("node:path");
const { copy } = require("copy-paste");

const { getRepoName, listCommits, resolveIdentity } = require("../../infra/git");
const { formatCreatedAt, formatDate, readData } = require("../../infra/store");
const { renderReport } = require("../../domain/render");

function startOfToday() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start;
}

function registerReportCommand(program) {
  program
    .command("report")
    .description("生成今日工作日志，并自动复制到剪贴板")
    .action(async () => {
      const data = await readData();
      const today = formatDate(new Date());
      const since = formatCreatedAt(startOfToday());

      // 筛选今日数据
      const todayNotes = data.notes.filter((n) => n.date === today);
      const dayWorks = [];
      let degraded = false;

      for (const project of data.gitProjects) {
        const projectPath = path.resolve(project);
        const projectName = await getRepoName(projectPath);
        const identity = await resolveIdentity(projectPath);
        if (!identity.ok) {
          degraded = true;
          console.error(
            `⚠️  无法解析项目身份，已按全部作者统计：${projectPath}（${identity.reason}）`,
          );
        }

        const result = await listCommits({
          projectPath,
          since,
          author: identity.ok ? identity.name : undefined,
        });
        if (!result.ok) {
          degraded = true;
          console.error(`⚠️  跳过项目：${projectPath}（${result.reason}）`);
          continue;
        }

        // git log 默认新提交在前，日报按时间正序输出
        const logs = result.commits.slice().reverse().map((commit) => commit.subject);
        dayWorks.push(...logs.map((log) => `${projectName}：${log}`));
      }

      const report = renderReport({ todayNotes, dayWorks });

      // 输出日志
      console.log(chalk.blue("\n" + "=".repeat(40)));
      console.log(report);
      console.log(chalk.blue("=".repeat(40)));

      // 复制到剪贴板
      await copy(report);
      console.log(chalk.green("\n✅ 日报已复制到剪贴板！直接粘贴使用"));

      if (degraded) {
        process.exitCode = 4;
      }
    });
}

exports.registerReportCommand = registerReportCommand;
