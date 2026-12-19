const chalk = require("chalk");
const path = require("node:path");

const { getRepoName, inspectCandidates, listCommits, resolveProjectIdentity } = require("../../infra/git");
const { formatCreatedAt, readData } = require("../../infra/store");
const { TemplateStoreError } = require("../../infra/templates");
const { classifyCommits } = require("../../domain/classify");
const { CODES, emitDiagnostic } = require("../../domain/diagnostics");
const { PERIOD_USAGE, resolveRequestedPeriod } = require("../../domain/period");
const { buildReportJson } = require("../../domain/report-json");
const { buildReportModel } = require("../../domain/report-model");
const { serializeTemplateData } = require("../../domain/template/serialize");
const {
  DEFAULT_VIEW,
  buildFoldedHint,
  isSupportedView,
  renderView,
} = require("../../domain/views");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");
const {
  buildSerializablePayload,
  loadValidatedTemplate,
  registerReportTemplateCommand,
  renderTemplateDocument,
} = require("./report-template");

const CLIPBOARD_TIMEOUT = 3000;
const TEMPLATE_FORMATS = ["text", "json", "yaml"];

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

// 模板校验/渲染诊断统一写 stderr，避免污染模板正文
function printTemplateDiagnostics(diagnostics) {
  for (const diagnostic of diagnostics || []) {
    console.error(
      t("template.validate.diagnostic", {
        line: diagnostic.line,
        column: diagnostic.column,
        message: diagnostic.message,
      }),
    );
  }
}

// 分类失败或候选超限时一律退回原始列表，保证不因识别问题丢数据
async function shortlistCommits(
  projectPath,
  commits,
  options,
  folded,
  includeNoise = false,
  warnings = [],
) {
  if (options.classify === false) {
    return {
      items: commits.map((commit) => ({ commit, tag: "", noiseKind: null })),
      failed: false,
    };
  }

  const inspection = await inspectCandidates({ projectPath, commits });
  if (!inspection.ok || inspection.skipped) {
    warnings.push({ code: CODES.CLASSIFY_SKIPPED, params: { path: projectPath } });
    const prefix = inspection.ok ? "ℹ️ " : "⚠️ ";
    console.error(
      `${prefix} ${t("report.classifySkipped", { path: projectPath, reason: inspection.reason })}`,
    );
    return {
      items: commits.map((commit) => ({ commit, tag: "", noiseKind: null })),
      failed: !inspection.ok,
    };
  }

  const classified = classifyCommits(commits, { details: inspection.details });
  folded.push(...classified.folded);

  const infoByHash = new Map();
  for (const item of classified.kept) {
    infoByHash.set(item.commit.hash, { tag: item.tag || "", noiseKind: null });
  }
  for (const item of classified.folded) {
    infoByHash.set(item.commit.hash, { tag: "", noiseKind: item.kind });
  }
  const keptHashes = new Set(classified.kept.map((item) => item.commit.hash));

  return {
    items: commits
      .filter((commit) => includeNoise || options.showNoise || keptHashes.has(commit.hash))
      .map((commit) => ({
        commit,
        ...(infoByHash.get(commit.hash) || { tag: "", noiseKind: null }),
      })),
    failed: false,
  };
}

// 三路输出分派：只看显式传入的选项，默认值（--view plain、--format text）不触发冲突
function resolveOutputMode(options, command) {
  const explicit = (name) => command.getOptionValueSource(name) === "cli";
  const hasTemplate = explicit("template");

  if (options.json && explicit("view")) return { error: "report.error.jsonViewConflict" };
  if (options.json && hasTemplate) return { error: "report.error.jsonTemplateConflict" };
  if (explicit("view") && hasTemplate) return { error: "report.error.viewTemplateConflict" };
  if (explicit("format") && !hasTemplate) return { error: "report.error.formatNeedsTemplate" };

  if (hasTemplate) return { mode: "template" };
  if (options.json) return { mode: "json" };
  return { mode: "view" };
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
    .option("--view <name>", t("report.option.view"), DEFAULT_VIEW)
    .option("--json", t("report.option.json"))
    .option("--template <name>", t("report.option.template"))
    .option("--format <format>", t("report.option.format"), "text")
    .addHelpText("after", t("report.helpExamples"));

  registerReportTemplateCommand(command);

  withLangOption(command).action(async (period, options) => {
      const output = resolveOutputMode(options, command);
      if (output.error) {
        console.error(t(output.error));
        process.exitCode = 2;
        return;
      }

      if (!isSupportedView(options.view)) {
        console.error(t("report.error.invalidView", { value: options.view }));
        process.exitCode = 2;
        return;
      }

      if (output.mode === "template" && !TEMPLATE_FORMATS.includes(options.format)) {
        console.error(t("report.error.invalidFormat", { value: options.format }));
        process.exitCode = 2;
        return;
      }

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

      const notes = data.notes.map((note) => ({
        date: note.date,
        content: note.content,
        createdAt: note.createdAt,
      }));
      const projects = [];
      const folded = [];
      const warnings = [];
      let degraded = false;

      for (const project of data.gitProjects) {
        const projectPath = path.resolve(project);
        const projectName = await getRepoName(projectPath);
        const identity = await resolveProjectIdentity(projectPath);
        for (const warning of identity.warnings) {
          const code = warning.code;
          if (code === CODES.IDENTITY_ALL_AUTHORS) {
            degraded = true;
          }
          if (options.json || String(code).startsWith("IDENTITY_")) {
            emitDiagnostic(code, warning.params || {});
          }
          warnings.push({ code, params: warning.params || {} });
        }

        const projectEntry = {
          path: projectPath,
          name: projectName,
          identity: {
            source: identity.source,
            ids: identity.ids,
            authors: identity.authors,
            exact: identity.exact,
          },
          commits: [],
        };

        const result = await listCommits({
          projectPath,
          since,
          until,
          authors: identity.authors,
        });
        if (!result.ok) {
          degraded = true;
          warnings.push({ code: CODES.PROJECT_SKIPPED, params: { path: projectPath } });
          projects.push(projectEntry);
          console.error(
            `⚠️  ${t("report.projectSkipped", { path: projectPath, reason: result.reason })}`,
          );
          continue;
        }

        // git log 默认新提交在前，日报按时间正序输出
        const commits = result.commits.slice().reverse();
        // JSON 始终携带噪音；模板只在 --show-noise 时把噪音放进数据
        const includeNoise =
          output.mode === "json" || (output.mode === "template" && Boolean(options.showNoise));
        const shortlist = await shortlistCommits(
          projectPath,
          commits,
          options,
          folded,
          includeNoise,
          warnings,
        );
        if (shortlist.failed) {
          degraded = true;
        }
        for (const item of shortlist.items) {
          const committedAt = new Date(item.commit.committerDate);
          if (Number.isNaN(committedAt.getTime())) continue;
          projectEntry.commits.push({
            hash: item.commit.hash,
            subject: item.commit.subject,
            committerDate: item.commit.committerDate,
            tag: item.tag,
            noiseKind: item.noiseKind,
          });
        }
        projects.push(projectEntry);
      }

      const model = buildReportModel({
        period: {
          kind: range.kind,
          startDate: range.startDate,
          // 默认日报旧行为只传 --since，不设提交上界
          endDate: isDefault ? null : range.endDate,
          notesEndDate: range.endDate,
          days: range.days,
        },
        notes,
        projects,
        folded,
        warnings,
        degraded,
      });

      const hasContent = model.stats.noteCount > 0 || model.stats.commitCount > 0;

      // 折叠计数只在默认折叠的文本视图提示；--json、模板与 --stdout 保持输出纯净
      const foldedHint =
        output.mode === "view" && !options.showNoise && model.stats.foldedCount > 0
          ? buildFoldedHint(model)
          : "";
      const printFoldedHint = () => {
        if (!foldedHint) return;
        if (options.stdout) {
          console.error(foldedHint);
        } else {
          console.log(chalk.gray(foldedHint));
        }
      };

      // 空数据不生成日报、不碰剪贴板；JSON 与模板自行决定空数据输出
      if (output.mode === "view" && !hasContent) {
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
        if (model.degraded) {
          process.exitCode = 4;
        }
        return;
      }

      if (output.mode === "json") {
        const payload = buildReportJson({ model, data, projects });
        process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      } else if (output.mode === "template") {
        let template;
        let document;
        try {
          template = loadValidatedTemplate(options.template, {
            cwd: process.cwd(),
            checkBody: options.format === "text",
          });
          // json/yaml 跳过正文静态校验，路径与类型问题只提示，不阻断输出
          printTemplateDiagnostics(template.diagnostics);
          // json/yaml 只序列化正文引用到的字段，字段值不做任何格式化
          document =
            options.format === "text"
              ? renderTemplateDocument(template, { model, data, projects })
              : serializeTemplateData(
                  buildSerializablePayload(template, { model, data, projects }),
                  options.format,
                );
        } catch (error) {
          if (!(error instanceof TemplateStoreError)) throw error;
          printTemplateDiagnostics(error.diagnostics);
          console.error(t("common.errorPrefix", { message: error.message }));
          process.exitCode = error.exitCode;
          return;
        }

        process.stdout.write(document);

        // 只有 text 走剪贴板；json/yaml 是数据产物，不复制
        if (options.format === "text" && options.clipboard && !options.stdout) {
          try {
            await copyToClipboard(document);
            console.error(t("report.copied"));
          } catch (error) {
            degraded = true;
            console.error(`⚠️  ${t("report.error.copyFailed", { message: (error && error.message) || error })}`);
            console.error(t("report.error.copyFailedHint"));
          }
        }
      } else {
        const report = renderView(options.view, {
          model,
          title: range.title,
          isDefault,
        });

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
      }

      if (model.degraded || degraded) {
        process.exitCode = 4;
      }
    });
}

exports.registerReportCommand = registerReportCommand;
exports.resolveOutputMode = resolveOutputMode;
