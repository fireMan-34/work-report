const fs = require("node:fs");

const { Option } = require("commander");

const { buildTemplateData } = require("../../domain/template/data");
const {
  collectDiagnostics,
  collectSelection,
  renderTemplate,
  validateTemplate,
} = require("../../domain/template/engine");
const { selectTemplateData } = require("../../domain/template/prune");
const {
  TemplateStoreError,
  createTemplate,
  importTemplate,
  installDraft,
  listTemplates,
  loadTemplate,
  openInEditor,
  removeTemplate,
  renameTemplate,
  writeDraft,
} = require("../../infra/templates");
const { t } = require("../../i18n");

const SKELETON = "{{!@version 1}}\n{{!@description }}\n";

function fail(message) {
  console.error(t("common.errorPrefix", { message }));
  process.exitCode = 2;
}

// 所有叶子共用：仓库错误按自带 exitCode 退出，其余异常继续上抛
async function run(action) {
  try {
    await action({ cwd: process.cwd() });
  } catch (error) {
    if (error instanceof TemplateStoreError) {
      console.error(t("common.errorPrefix", { message: error.message }));
      process.exitCode = error.exitCode;
      return;
    }
    throw error;
  }
}

// TTY 下删除前交互确认，仅明确 y/yes 视为确认
async function confirmRemove(name) {
  const readline = require("node:readline/promises");
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(t("template.remove.confirm", { name }));
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

function printDiagnostics(diagnostics) {
  for (const diagnostic of diagnostics) {
    console.error(
      t("template.validate.diagnostic", {
        line: diagnostic.line,
        column: diagnostic.column,
        message: diagnostic.message,
      }),
    );
  }
}

// 统计模板用到的能力，供 validate 汇报，不参与渲染
function collectCapabilities(ast) {
  const counts = { each: 0, if: 0, i18n: 0, path: 0 };
  const walk = (nodes) => {
    for (const node of nodes) {
      if (!node) continue;
      if (node.type in counts) counts[node.type] += 1;
      if (Array.isArray(node.children)) walk(node.children);
      if (Array.isArray(node.otherwise)) walk(node.otherwise);
    }
  };
  walk(ast && Array.isArray(ast.nodes) ? ast.nodes : []);
  return counts;
}

// --force 时先删同名模板；不存在则忽略
function overwrite(name, force, cwd) {
  if (!force) return;
  try {
    removeTemplate(name, { cwd });
  } catch (error) {
    if (!(error instanceof TemplateStoreError) || error.code !== "TEMPLATE_NOT_FOUND") throw error;
  }
}

function loadForValidate(name, cwd) {
  const template = loadTemplate(name, { cwd });
  return { template, result: validateTemplate(template.content) };
}

// 渲染前复校验：缓存 { ast, 诊断 }，键为路径 + mtime + size，文件改动后自动失效
const VALIDATED_CACHE = new Map();
const VALIDATED_CACHE_LIMIT = 32;

// 一次解析并存下解析期与语义期诊断，避免 text/json 两种模式串扰缓存
function validateContent(content) {
  const syntax = validateTemplate(content, { skipBody: true });
  const body = syntax.ok ? collectDiagnostics(syntax.ast) : [];
  return { ast: syntax.ast, diagnostics: { syntax: syntax.diagnostics, body } };
}

function loadValidatedTemplate(name, { cwd, checkBody = true } = {}) {
  const loaded = loadTemplate(name, { cwd });
  const stat = fs.statSync(loaded.path);
  const key = `${loaded.path}:${stat.mtimeMs}:${stat.size}`;

  let validated = VALIDATED_CACHE.get(key);
  if (!validated) {
    validated = validateContent(loaded.content);
    if (VALIDATED_CACHE.size >= VALIDATED_CACHE_LIMIT) {
      VALIDATED_CACHE.delete(VALIDATED_CACHE.keys().next().value);
    }
    VALIDATED_CACHE.set(key, validated);
  }

  const { syntax, body } = validated.diagnostics;
  // text 模式正文参与静态校验；json/yaml 只看语法，路径与类型问题降级为提示
  const blocking = checkBody ? [...syntax, ...body] : syntax;
  if (blocking.length) {
    const error = new TemplateStoreError(
      "TEMPLATE_INVALID",
      t("template.render.invalid", { name: loaded.name, count: blocking.length }),
      { path: loaded.path, exitCode: 6 },
    );
    error.diagnostics = blocking;
    throw error;
  }

  return { ...loaded, ast: validated.ast, diagnostics: checkBody ? [] : body };
}

function buildTemplatePayload(template, facts) {
  return buildTemplateData(facts, {
    templateName: template.name,
    templateVersion: template.ast.version,
  });
}

// json/yaml 只序列化正文引用到的字段；schemaVersion 属 --json 契约，模板产物不输出
function buildSerializablePayload(template, facts) {
  const payload = buildTemplatePayload(template, facts);
  const pruned = selectTemplateData(payload, collectSelection(template.ast));
  delete pruned.schemaVersion;
  return pruned;
}

// 文本模板里笔记整行为 i18n 键，续行按正文起始列对齐；json/yaml 是数据产物，不受影响
const CONTINUATION_INDENT_KEYS = ["report.note.line"];

function renderTemplateDocument(template, facts) {
  const result = renderTemplate(template.ast, buildTemplatePayload(template, facts), {
    continuationIndentKeys: CONTINUATION_INDENT_KEYS,
  });
  if (!result.ok) {
    const error = new TemplateStoreError("TEMPLATE_RENDER_FAILED", t("template.render.failed", {
      name: template.name,
    }), { path: template.path, exitCode: 7 });
    error.diagnostics = result.diagnostics;
    throw error;
  }
  return result.text;
}

function registerReportTemplateCommand(command) {
  const template = command
    .command("template")
    .description(t("template.description"))
    .addHelpText("after", t("template.helpExamples"));

  // 本命令只做分组：裸命令与非 --help 的解析错误统一退 2
  template.exitOverride((error) => {
    process.exit(error.exitCode === 0 ? 0 : 2);
  });

  template
    .command("list")
    .description(t("template.list.description"))
    .action(() =>
      run(({ cwd }) => {
        const entries = listTemplates({ cwd });
        if (entries.length === 0) {
          console.log(t("template.list.empty"));
          return;
        }
        console.log(t("template.list.title"));
        for (const entry of entries) {
          const line = t("template.list.item", {
            name: entry.name,
            source: entry.source,
          });
          console.log(
            entry.shadowed
              ? `${line}${t("template.list.shadowed", { source: entry.shadowedBy })}`
              : line,
          );
        }
      }),
    );

  template
    .command("show")
    .description(t("template.show.description"))
    .argument("<name>", t("template.argument.name"))
    .action((name) =>
      run(({ cwd }) => {
        const loaded = loadTemplate(name, { cwd });
        console.log(
          t("template.show.header", {
            name: loaded.name,
            source: loaded.source,
            path: loaded.path,
          }),
        );
        process.stdout.write(loaded.content);
      }),
    );

  template
    .command("validate")
    .description(t("template.validate.description"))
    .argument("<name>", t("template.argument.name"))
    .action((name) =>
      run(({ cwd }) => {
        const { template: loaded, result } = loadForValidate(name, cwd);
        if (!result.ok) {
          printDiagnostics(result.diagnostics);
          console.error(
            t("template.validate.failed", {
              name: loaded.name,
              count: result.diagnostics.length,
            }),
          );
          process.exitCode = 6;
          return;
        }
        const counts = collectCapabilities(result.ast);
        console.log(
          t("template.validate.ok", {
            name: loaded.name,
            each: counts.each,
            if: counts.if,
            i18n: counts.i18n,
          }),
        );
      }),
    );

  template
    .command("new")
    .alias("create")
    .description(t("template.create.description"))
    .argument("<name>", t("template.argument.name"))
    .option("--force", t("template.option.force"))
    .action((name, options) =>
      run(({ cwd }) => {
        overwrite(name, Boolean(options.force), cwd);
        const created = createTemplate(name, SKELETON, { cwd });
        console.log(t("template.create.created", { name: created.name, path: created.path }));
      }),
    );

  template
    .command("add")
    .alias("import")
    .description(t("template.import.description"))
    .argument("<name>", t("template.argument.name"))
    .argument("<file>", t("template.argument.file"))
    .option("--force", t("template.option.force"))
    .action((name, file, options) =>
      run(({ cwd }) => {
        overwrite(name, Boolean(options.force), cwd);
        const imported = importTemplate(name, file, { cwd });
        console.log(
          t("template.import.imported", { name: imported.name, path: imported.path }),
        );
      }),
    );

  template
    .command("rename")
    .description(t("template.rename.description"))
    .argument("<from>", t("template.argument.name"))
    .argument("<to>", t("template.argument.target"))
    .action((from, to) =>
      run(({ cwd }) => {
        const renamed = renameTemplate(from, to, { cwd });
        console.log(t("template.rename.renamed", { from, to: renamed.name }));
      }),
    );

  template
    .command("remove")
    .description(t("template.remove.description"))
    .argument("<name>", t("template.argument.name"))
    .option("-y, --yes", t("template.option.yes"))
    .addOption(new Option("--force", t("template.option.forceRemove")).hideHelp())
    .action((name, options) =>
      run(async ({ cwd }) => {
        if (!options.yes && !options.force) {
          if (!process.stdin.isTTY) {
            console.error(t("template.remove.confirmRequired"));
            process.exitCode = 2;
            return;
          }
          if (!(await confirmRemove(name))) {
            console.error(t("template.remove.cancelled"));
            return;
          }
        }
        removeTemplate(name, { cwd });
        console.log(t("template.remove.removed", { name }));
      }),
    );

  template
    .command("edit")
    .description(t("template.edit.description"))
    .argument("<name>", t("template.argument.name"))
    .action((name) =>
      run(({ cwd }) => {
        const loaded = loadTemplate(name, { cwd });
        const draft = writeDraft(name, loaded.content, { cwd });
        console.log(t("template.edit.draft", { path: draft.path }));

        // 编辑器非零退出视为放弃：原模板不动、草稿保留、退 0；SIGINT 仍按 130 上抛
        try {
          openInEditor(draft.path);
        } catch (error) {
          if (
            error instanceof TemplateStoreError &&
            error.code === "TEMPLATE_EDITOR_FAILED" &&
            error.exitCode !== 130
          ) {
            console.error(t("template.edit.notSaved", { path: draft.path }));
            return;
          }
          throw error;
        }

        let content;
        try {
          content = fs.readFileSync(draft.path, "utf-8");
        } catch (error) {
          throw new TemplateStoreError("TEMPLATE_READ_FAILED", t("template.edit.readFailed"), {
            path: draft.path,
            cause: error,
          });
        }

        const result = validateTemplate(content);
        if (!result.ok) {
          printDiagnostics(result.diagnostics);
          console.error(t("template.edit.invalid", { path: draft.path }));
          process.exitCode = 6;
          return;
        }

        installDraft(draft.path, { cwd });
        console.log(t("template.edit.installed", { name }));
      }),
    );
}

exports.registerReportTemplateCommand = registerReportTemplateCommand;
exports.loadValidatedTemplate = loadValidatedTemplate;
exports.buildTemplatePayload = buildTemplatePayload;
exports.buildSerializablePayload = buildSerializablePayload;
exports.renderTemplateDocument = renderTemplateDocument;
