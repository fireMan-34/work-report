// 模板文件仓库：只负责路径、文件系统与编辑器调用，不依赖模板引擎
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { resolveDataFile } = require("./store");

const EXTENSION = ".tmpl";
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const DRAFT_MARK = "__";

class TemplateStoreError extends Error {
  constructor(code, message, options = {}) {
    const detail = options.path ? `（${options.path}）` : "";
    super(`template: ${message}${detail}`);
    this.name = "TemplateStoreError";
    this.code = code;
    this.exitCode = options.exitCode || 3;
    this.path = options.path || null;
    if (options.cause) this.cause = options.cause;
  }
}

function validateTemplateName(name) {
  if (typeof name !== "string" || !NAME_PATTERN.test(name)) return false;
  if (name === "." || name === "..") return false;
  return !WINDOWS_RESERVED.test(name);
}

function ensureName(name) {
  if (!validateTemplateName(name)) {
    throw new TemplateStoreError("TEMPLATE_NAME_INVALID", `非法模板名：${name}`);
  }
}

function templateScopes({ cwd } = {}) {
  const project = path.resolve(cwd || process.cwd(), ".work-report", "templates");
  const globalDir = path.join(path.dirname(resolveDataFile()), "templates");
  const builtin = path.resolve(__dirname, "..", "templates");

  return [
    { source: "project", dir: project, readOnly: false },
    { source: "global", dir: globalDir, readOnly: false },
    { source: "builtin", dir: builtin, readOnly: true },
  ];
}

function templatePath(dir, name) {
  return path.join(dir, `${name}${EXTENSION}`);
}

function listNames(scope) {
  let stats;
  try {
    stats = fs.statSync(scope.dir);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `无法读取模板目录：${error.message}`, {
      path: scope.dir,
      cause: error,
    });
  }
  if (!stats.isDirectory()) return [];

  let entries;
  try {
    entries = fs.readdirSync(scope.dir, { withFileTypes: true });
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `无法读取模板目录：${error.message}`, {
      path: scope.dir,
      cause: error,
    });
  }

  const names = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(EXTENSION)) continue;
    const name = entry.name.slice(0, -EXTENSION.length);
    if (validateTemplateName(name)) names.push(name);
  }
  return names.sort();
}

function listTemplates({ cwd } = {}) {
  const entries = [];
  const sources = new Map();

  for (const scope of templateScopes({ cwd })) {
    for (const name of listNames(scope)) {
      const shadowedBy = sources.get(name) || null;
      if (!shadowedBy) sources.set(name, scope.source);
      entries.push({
        name,
        source: scope.source,
        path: templatePath(scope.dir, name),
        shadowed: Boolean(shadowedBy),
        shadowedBy,
      });
    }
  }

  return entries;
}

function findTemplate(name, cwd) {
  for (const scope of templateScopes({ cwd })) {
    const file = templatePath(scope.dir, name);
    if (fs.existsSync(file)) return { scope, file };
  }
  return null;
}

function assertInside(scope, file) {
  let realDir;
  let realFile;
  try {
    realDir = fs.realpathSync(scope.dir);
    realFile = fs.realpathSync(file);
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `无法解析模板路径：${error.message}`, {
      path: file,
      cause: error,
    });
  }

  const relative = path.relative(realDir, realFile);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new TemplateStoreError("TEMPLATE_OUTSIDE_SCOPE", "模板符号链接指向作用域外", {
      path: file,
    });
  }
}

function loadTemplate(name, { cwd } = {}) {
  ensureName(name);

  const found = findTemplate(name, cwd);
  if (!found) {
    throw new TemplateStoreError(
      "TEMPLATE_NOT_FOUND",
      `找不到模板：${name}（${templatePath(templateScopes({ cwd })[0].dir, name)}）`,
      { exitCode: 5 },
    );
  }

  assertInside(found.scope, found.file);

  let content;
  try {
    content = fs.readFileSync(found.file, "utf-8");
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `读取模板失败：${error.message}`, {
      path: found.file,
      cause: error,
    });
  }

  return {
    name,
    source: found.scope.source,
    path: found.file,
    content,
  };
}

function atomicWrite(file, content) {
  const dir = path.dirname(file);
  const temporary = path.join(
    dir,
    `.${path.basename(file)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );

  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(temporary, content, { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (error) {
    try {
      fs.unlinkSync(temporary);
    } catch (cleanupError) {
      // 临时文件未创建或已清理
    }
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `写入模板失败：${error.message}`, {
      path: file,
      cause: error,
    });
  }
}

function createTemplate(name, content = "", { cwd } = {}) {
  ensureName(name);

  const scope = templateScopes({ cwd })[0];
  const file = templatePath(scope.dir, name);
  if (fs.existsSync(file)) {
    throw new TemplateStoreError("TEMPLATE_EXISTS", `模板已存在：${name}`, { path: file });
  }

  atomicWrite(file, content);
  return { name, source: scope.source, path: file };
}

function importTemplate(name, sourcePath, { cwd } = {}) {
  ensureName(name);

  let content;
  try {
    content = fs.readFileSync(sourcePath, "utf-8");
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `读取导入文件失败：${error.message}`, {
      path: sourcePath,
      cause: error,
    });
  }

  return createTemplate(name, content, { cwd });
}

function renameTemplate(from, to, { cwd } = {}) {
  ensureName(from);
  ensureName(to);

  const found = findTemplate(from, cwd);
  if (!found) {
    throw new TemplateStoreError("TEMPLATE_NOT_FOUND", `找不到模板：${from}`, {
      path: templatePath(templateScopes({ cwd })[0].dir, from),
      exitCode: 5,
    });
  }
  if (found.scope.readOnly) {
    throw new TemplateStoreError("TEMPLATE_READ_ONLY", "内置模板只读，不能重命名", {
      path: found.file,
    });
  }

  const target = templatePath(found.scope.dir, to);
  if (fs.existsSync(target)) {
    throw new TemplateStoreError("TEMPLATE_EXISTS", `目标模板已存在：${to}`, { path: target });
  }

  try {
    fs.renameSync(found.file, target);
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `重命名模板失败：${error.message}`, {
      path: found.file,
      cause: error,
    });
  }

  return { name: to, source: found.scope.source, path: target };
}

function removeTemplate(name, { cwd } = {}) {
  ensureName(name);

  const found = findTemplate(name, cwd);
  if (!found) {
    throw new TemplateStoreError("TEMPLATE_NOT_FOUND", `找不到模板：${name}`, {
      path: templatePath(templateScopes({ cwd })[0].dir, name),
      exitCode: 5,
    });
  }
  if (found.scope.readOnly) {
    throw new TemplateStoreError("TEMPLATE_READ_ONLY", "内置模板只读，不能删除", {
      path: found.file,
    });
  }

  try {
    fs.unlinkSync(found.file);
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `删除模板失败：${error.message}`, {
      path: found.file,
      cause: error,
    });
  }

  return { name, source: found.scope.source, path: found.file };
}

function draftsDir(cwd) {
  return path.join(templateScopes({ cwd })[0].dir, ".drafts");
}

function writeDraft(name, content, { cwd } = {}) {
  ensureName(name);

  const dir = draftsDir(cwd);
  const stamp = `${process.pid}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  let file = path.join(dir, `${name}${DRAFT_MARK}${stamp}${EXTENSION}`);

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `创建草稿目录失败：${error.message}`, {
      path: dir,
      cause: error,
    });
  }

  let attempt = 0;
  while (fs.existsSync(file)) {
    attempt += 1;
    file = path.join(dir, `${name}${DRAFT_MARK}${stamp}_${attempt}${EXTENSION}`);
  }

  atomicWrite(file, content);
  return { name, path: file };
}

function installDraft(draftPath, { cwd } = {}) {
  const base = path.basename(draftPath);
  if (!base.endsWith(EXTENSION)) {
    throw new TemplateStoreError("TEMPLATE_NAME_INVALID", `草稿文件名非法：${base}`, {
      path: draftPath,
    });
  }

  const name = base.slice(0, -EXTENSION.length).split(DRAFT_MARK)[0];
  ensureName(name);

  let content;
  try {
    content = fs.readFileSync(draftPath, "utf-8");
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_READ_FAILED", `读取草稿失败：${error.message}`, {
      path: draftPath,
      cause: error,
    });
  }

  const target = templatePath(templateScopes({ cwd })[0].dir, name);
  atomicWrite(target, content);

  try {
    fs.unlinkSync(draftPath);
  } catch (error) {
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `清理草稿失败：${error.message}`, {
      path: draftPath,
      cause: error,
    });
  }

  return { name, source: "project", path: target };
}

function discardDraft(draftPath) {
  try {
    fs.unlinkSync(draftPath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw new TemplateStoreError("TEMPLATE_WRITE_FAILED", `丢弃草稿失败：${error.message}`, {
      path: draftPath,
      cause: error,
    });
  }
}

function openInEditor(draftPath, { env = process.env } = {}) {
  if (!fs.existsSync(draftPath)) {
    throw new TemplateStoreError("TEMPLATE_NOT_FOUND", "找不到草稿", {
      path: draftPath,
      exitCode: 5,
    });
  }

  const editor = env.EDITOR || env.VISUAL;
  if (!editor) {
    throw new TemplateStoreError("TEMPLATE_EDITOR_MISSING", "未配置 EDITOR 或 VISUAL", {
      path: draftPath,
    });
  }

  const result = spawnSync(`${editor} "${draftPath}"`, {
    shell: true,
    stdio: "ignore",
    env,
  });
  if (result.error || result.status !== 0) {
    const interrupted = result.signal === "SIGINT";
    const reason = result.error
      ? result.error.message
      : interrupted
        ? "收到 SIGINT"
        : `退出码 ${result.status}`;
    const error = new TemplateStoreError("TEMPLATE_EDITOR_FAILED", `编辑器执行失败：${reason}`, {
      path: draftPath,
      exitCode: interrupted ? 130 : 3,
    });
    error.draftPath = draftPath;
    throw error;
  }

  return { path: draftPath };
}

exports.TemplateStoreError = TemplateStoreError;
exports.templateScopes = templateScopes;
exports.listTemplates = listTemplates;
exports.loadTemplate = loadTemplate;
exports.validateTemplateName = validateTemplateName;
exports.createTemplate = createTemplate;
exports.importTemplate = importTemplate;
exports.renameTemplate = renameTemplate;
exports.removeTemplate = removeTemplate;
exports.writeDraft = writeDraft;
exports.installDraft = installDraft;
exports.discardDraft = discardDraft;
exports.openInEditor = openInEditor;
