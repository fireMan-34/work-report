const chalk = require("chalk");
const path = require("node:path");

const { getRepoName, listCommits, resolveIdentity } = require("../../infra/git");
const { formatCreatedAt, formatDate, readData } = require("../../infra/store");
const { renderReport } = require("../../domain/render");

const CLIPBOARD_TIMEOUT = 3000;

function startOfToday() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start;
}

// clipboardy 为 ESM 包，CommonJS 中动态导入，并用真实超时兜底
async function copyToClipboard(text) {
  const clipboardModule = await import("clipboardy");
  const clipboard = clipboardModule.default || clipboardModule;

  let timer;
  try {
    await Promise.race([
      clipboard.write(text),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("剪贴板写入超时")), CLIPBOARD_TIMEOUT);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function registerReportCommand(program) {
  program
    .command("report")
    .description("生成今日工作日志，并自动复制到剪贴板")
    .option("--no-copy", "只输出日报，不复制到剪贴板")
    .action(async (options) => {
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

      // 空数据不生成日报、不碰剪贴板，直接给出下一步
      if (todayNotes.length === 0 && dayWorks.length === 0) {
        console.log(chalk.yellow("📝 今日暂无工作记录"));
        console.log('下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目');
        if (degraded) {
          process.exitCode = 4;
        }
        return;
      }

      const report = renderReport({ todayNotes, dayWorks });

      // 输出日志
      console.log(chalk.blue("\n" + "=".repeat(40)));
      console.log(report);
      console.log(chalk.blue("=".repeat(40)));

      // 复制到剪贴板：只有真实写入成功才提示
      if (options.copy) {
        try {
          await copyToClipboard(report);
          console.log(chalk.green("\n✅ 日报已复制到剪贴板！直接粘贴使用"));
        } catch (error) {
          degraded = true;
          console.error(`⚠️  复制到剪贴板失败：${(error && error.message) || error}`);
          console.error("可重试，或用 work-report report --no-copy 直接复制终端输出");
        }
      }

      if (degraded) {
        process.exitCode = 4;
      }
    });
}

exports.registerReportCommand = registerReportCommand;
