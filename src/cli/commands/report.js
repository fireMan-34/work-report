const chalk = require("chalk");
const path = require("node:path");

const { getRepoName, inspectCandidates, listCommits, resolveProjectIdentity } = require("../../infra/git");
const { formatCreatedAt, readData } = require("../../infra/store");
const { classifyCommits, summarizeFolded } = require("../../domain/classify");
const { CODES, emitDiagnostic } = require("../../domain/diagnostics");
const { PERIOD_USAGE, formatDateKey, resolveRequestedPeriod } = require("../../domain/period");
const { renderRangeReport, renderReport } = require("../../domain/render");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");

const CLIPBOARD_TIMEOUT = 3000;

// clipboardy 为 ESM 包，CommonJS 中动态导入，并用真实超时兜底
async function copyToClipboard(text) {
  const clipboardModule = await import("clipboardy");
  const clipboard = clipboardModule.default || clipboardModule;

  let timer;
  try {
    await Promise.race([
      clipboard.write(text),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(t("report.clipboardTimeout"))), CLIPBOARD_TIMEOUT);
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

// 分类失败或候选超限时一律退回原始列表，保证不因识别问题丢数据
async function shortlistCommits(projectPath, commits, options, folded) {
  if (options.classify === false) {
    return commits.map((commit) => ({ commit, label: "" }));
  }

  const inspection = await inspectCandidates({ projectPath, commits });
  if (!inspection.ok || inspection.skipped) {
    const prefix = inspection.ok ? "ℹ️ " : "⚠️ ";
    console.error(
      `${prefix} ${t("report.classifySkipped", { path: projectPath, reason: inspection.reason })}`,
    );
    return commits.map((commit) => ({ commit, label: "" }));
  }

  const classified = classifyCommits(commits, { details: inspection.details });
  folded.push(...classified.folded);

  const labelByHash = new Map(
    [...classified.kept, ...classified.folded].map((item) => [item.commit.hash, item.label]),
  );
  const keptHashes = new Set(classified.kept.map((item) => item.commit.hash));

  return commits
    .filter((commit) => options.showNoise || keptHashes.has(commit.hash))
    .map((commit) => ({ commit, label: labelByHash.get(commit.hash) || "" }));
}

function registerReportCommand(program) {
  const command = program
    .command("report")
    .argument("[period]", t("report.argument.period", { usage: PERIOD_USAGE }))
    .description(t("report.description"))
    .option("--since <date>", t("report.option.since"))
    .option("--until <date>", t("report.option.until"))
    .option("--no-clipboard", t("report.option.noClipboard"))
    .option("--stdout", t("report.option.stdout"))
    .option("--show-noise", t("report.option.showNoise"))
    .option("--no-classify", t("report.option.noClassify"))
    .addHelpText("after", t("report.helpExamples"));

  withLangOption(command).action(async (period, options) => {
      let range;
      try {
        range = resolveRequestedPeriod(period, {
          since: options.since,
          until: options.until,
        });
      } catch (error) {
        console.error(t("common.errorPrefix", { message: error.message }));
        console.error(t("report.error.unsupportedPeriod", { usage: PERIOD_USAGE }));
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
      const folded = [];
      let degraded = false;

      for (const project of data.gitProjects) {
        const projectPath = path.resolve(project);
        const projectName = await getRepoName(projectPath);
        const identity = await resolveProjectIdentity(projectPath);
        for (const warning of identity.warnings) {
          if (warning.code === CODES.IDENTITY_ALL_AUTHORS) {
            degraded = true;
          }
          if (String(warning.code).startsWith("IDENTITY_")) {
            emitDiagnostic(warning.code, warning.params || {});
          }
        }

        const result = await listCommits({
          projectPath,
          since,
          until,
          authors: identity.authors,
        });
        if (!result.ok) {
          degraded = true;
          console.error(
            `⚠️  ${t("report.projectSkipped", { path: projectPath, reason: result.reason })}`,
          );
          continue;
        }

        // git log 默认新提交在前，日报按时间正序输出
        const commits = result.commits.slice().reverse();
        for (const item of await shortlistCommits(projectPath, commits, options, folded)) {
          const committedAt = new Date(item.commit.committerDate);
          if (Number.isNaN(committedAt.getTime())) continue;
          const date = formatDateKey(committedAt);
          const suffix = item.label ? `（${item.label}）` : "";
          const text = `${projectName}：${item.commit.subject}${suffix}`;
          works.push({ date, text });
          pushTo(worksByDate, date, text);
        }
      }

      const dayWorks = isDefault ? works.map((work) => work.text) : undefined;
      const groups = isDefault ? undefined : buildGroups(range, notesByDate, worksByDate);

      const hasContent = isDefault
        ? (notesByDate.get(range.startDate) || []).length > 0 || dayWorks.length > 0
        : groups.some((group) => group.notes.length > 0 || group.works.length > 0);

      // 折叠计数只在默认折叠时提示；--stdout 走 stderr，保持管道输出纯净
      const foldedHint =
        !options.showNoise && folded.length > 0
          ? t("report.foldedHint", { count: folded.length, summary: summarizeFolded(folded) })
          : "";
      const printFoldedHint = () => {
        if (!foldedHint) return;
        if (options.stdout) {
          console.error(foldedHint);
        } else {
          console.log(chalk.gray(foldedHint));
        }
      };

      // 空数据不生成日报、不碰剪贴板，直接给出下一步
      if (!hasContent) {
        const label = isDefault
          ? t("report.emptyToday")
          : t("report.emptyRange", {
              range:
                range.startDate === range.endDate
                  ? range.startDate
                  : `${range.startDate} ~ ${range.endDate}`,
            });
        console.log(chalk.yellow(`📝 ${label}`));
        console.log(t("report.emptyNextStep"));
        printFoldedHint();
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
      printFoldedHint();

      // 复制到剪贴板：只有真实写入成功才提示
      if (options.clipboard && !options.stdout) {
        try {
          await copyToClipboard(report);
          console.log(chalk.green(`\n${t("report.copied")}`));
        } catch (error) {
          degraded = true;
          console.error(`⚠️  ${t("report.error.copyFailed", { message: (error && error.message) || error })}`);
          console.error(t("report.error.copyFailedHint"));
        }
      }

      if (degraded) {
        process.exitCode = 4;
      }
    });
}

exports.registerReportCommand = registerReportCommand;
