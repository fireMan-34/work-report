const chalk = require("chalk");
const path = require("node:path");

const { getRepoName, listCommits, resolveIdentity } = require("../../infra/git");
const { formatCreatedAt, readData } = require("../../infra/store");
const { PERIOD_USAGE, formatDateKey, resolveRequestedPeriod } = require("../../domain/period");
const { renderRangeReport, renderReport } = require("../../domain/render");

const CLIPBOARD_TIMEOUT = 3000;

const HELP_EXAMPLES = `
示例：
  $ work-report report                          今日日报（默认）
  $ work-report report yesterday                昨日日报
  $ work-report report week                     本周周报
  $ work-report report month                    本月月报
  $ work-report report 2026-12-15               指定日期
  $ work-report report 2026-12-01..2026-12-07   指定区间
  $ work-report report --since 2026-12-01 --until 2026-12-07
  $ work-report report week --no-clipboard      只输出，不复制到剪贴板

注意：按提交者时间过滤，rebase 会把提交归到新日期。
`;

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

function pushTo(map, key, value) {
  if (!map.has(key)) {
    map.set(key, []);
  }
  map.get(key).push(value);
}

// 区间标题只在非默认日报时输出，默认日报保持 2.0.0 的纯正文
function buildGroups(range, notesByDate, worksByDate) {
  const dates = new Set([...notesByDate.keys(), ...worksByDate.keys()]);
  return [...dates]
    .filter((date) => date >= range.startDate && date <= range.endDate)
    .sort()
    .map((date) => ({
      date,
      notes: notesByDate.get(date) || [],
      works: worksByDate.get(date) || [],
    }));
}

function registerReportCommand(program) {
  program
    .command("report")
    .argument("[period]", `日报/周报/月报区间：${PERIOD_USAGE}，缺省为今日`)
    .description("生成工作日报/周报/月报，并复制到剪贴板")
    .option("--since <date>", "区间起始日期（YYYY-MM-DD），与位置参数互斥")
    .option("--until <date>", "区间结束日期（YYYY-MM-DD），与位置参数互斥")
    .option("--no-clipboard", "只输出日报，不复制到剪贴板")
    .option("--stdout", "只输出纯文本日报，不复制、不加分隔线")
    .addHelpText("after", HELP_EXAMPLES)
    .action(async (period, options) => {
      let range;
      try {
        range = resolveRequestedPeriod(period, {
          since: options.since,
          until: options.until,
        });
      } catch (error) {
        console.error(`❌ ${error.message}`);
        console.error(`支持的区间：${PERIOD_USAGE}`);
        process.exitCode = 2;
        return;
      }

      // 无参数调用与 2.0.0 一致：只取当日，不额外传 --until
      const isDefault = period == null && !options.since && !options.until;
      const data = await readData();
      const since = formatCreatedAt(range.start);
      const until = isDefault
        ? undefined
        : formatCreatedAt(new Date(range.endExclusive.getTime() - 1));

      const notesByDate = new Map();
      for (const note of data.notes) {
        if (note.date < range.startDate || note.date > range.endDate) continue;
        pushTo(notesByDate, note.date, note);
      }

      const worksByDate = new Map();
      const works = [];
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
          until,
          author: identity.ok ? identity.name : undefined,
        });
        if (!result.ok) {
          degraded = true;
          console.error(`⚠️  跳过项目：${projectPath}（${result.reason}）`);
          continue;
        }

        // git log 默认新提交在前，日报按时间正序输出
        for (const commit of result.commits.slice().reverse()) {
          const committedAt = new Date(commit.committerDate);
          if (Number.isNaN(committedAt.getTime())) continue;
          const date = formatDateKey(committedAt);
          const text = `${projectName}：${commit.subject}`;
          works.push({ date, text });
          pushTo(worksByDate, date, text);
        }
      }

      const dayWorks = isDefault ? works.map((work) => work.text) : undefined;
      const groups = isDefault ? undefined : buildGroups(range, notesByDate, worksByDate);

      const hasContent = isDefault
        ? (notesByDate.get(range.startDate) || []).length > 0 || dayWorks.length > 0
        : groups.some((group) => group.notes.length > 0 || group.works.length > 0);

      // 空数据不生成日报、不碰剪贴板，直接给出下一步
      if (!hasContent) {
        const label = isDefault
          ? "今日暂无工作记录"
          : `${range.startDate === range.endDate ? range.startDate : `${range.startDate} ~ ${range.endDate}`} 暂无工作记录`;
        console.log(chalk.yellow(`📝 ${label}`));
        console.log('下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目');
        if (degraded) {
          process.exitCode = 4;
        }
        return;
      }

      const report = isDefault
        ? renderReport({ todayNotes: notesByDate.get(range.startDate) || [], dayWorks })
        : renderRangeReport({ title: range.title, groups });

      if (options.stdout) {
        process.stdout.write(report);
      } else {
        console.log(chalk.blue("\n" + "=".repeat(40)));
        console.log(report);
        console.log(chalk.blue("=".repeat(40)));
      }

      // 复制到剪贴板：只有真实写入成功才提示
      if (options.clipboard && !options.stdout) {
        try {
          await copyToClipboard(report);
          console.log(chalk.green("\n✅ 日报已复制到剪贴板！直接粘贴使用"));
        } catch (error) {
          degraded = true;
          console.error(`⚠️  复制到剪贴板失败：${(error && error.message) || error}`);
          console.error("可重试，或用 work-report report --no-clipboard 直接复制终端输出");
        }
      }

      if (degraded) {
        process.exitCode = 4;
      }
    });
}

exports.registerReportCommand = registerReportCommand;
