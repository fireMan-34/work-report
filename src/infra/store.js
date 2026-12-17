const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { t } = require("../i18n");

const SCHEMA_VERSION = 3;
const LEGACY_FILE = path.join(__dirname, "..", "..", ".data", "meta.json");
const IDENTITY_ID_PATTERN = /^id_[a-z0-9]{8,16}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IDENTITY_FIELDS = ["identities", "defaultIdentityId", "repoBindings"];

// 数据文件位置：显式注入 > 各平台用户数据目录
function resolveDataFile() {
  if (process.env.WORK_REPORT_DATA_DIR) {
    return path.join(process.env.WORK_REPORT_DATA_DIR, "meta.json");
  }

  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "work-report", "meta.json");
  }

  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "work-report", "meta.json");
  }

  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(base, "work-report", "meta.json");
}

function pad(value, length = 2) {
  return String(value).padStart(length, "0");
}

// 本地日期 YYYY-MM-DD，不随 LANG 变化
function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 带本地时区偏移的 ISO 时间，如 2026-12-17T19:30:00.000+08:00
function formatCreatedAt(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
  return `${formatDate(date)}T${time}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// 兼容旧数据：缺字段补默认值，无法归一化的条目返回 null
function normalizeNote(note) {
  if (!isPlainObject(note) || typeof note.content !== "string") return null;

  const fromCreatedAt = typeof note.createdAt === "string" ? new Date(note.createdAt) : null;
  const created =
    fromCreatedAt && !Number.isNaN(fromCreatedAt.getTime())
      ? fromCreatedAt
      : new Date(Number(note.id));
  if (Number.isNaN(created.getTime())) return null;

  return {
    id: Number.isFinite(Number(note.id)) ? Number(note.id) : created.getTime(),
    createdAt:
      fromCreatedAt && !Number.isNaN(fromCreatedAt.getTime())
        ? note.createdAt
        : formatCreatedAt(created),
    date:
      typeof note.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(note.date)
        ? note.date
        : formatDate(created),
    time: typeof note.time === "string" ? note.time : created.toLocaleTimeString(),
    content: note.content,
  };
}

// 身份 id 非法、无名无邮箱或邮箱格式非法时丢弃该条
function normalizeIdentity(identity) {
  if (!isPlainObject(identity)) return null;

  const id = typeof identity.id === "string" ? identity.id.trim() : "";
  if (!IDENTITY_ID_PATTERN.test(id)) return null;

  const name = typeof identity.name === "string" ? identity.name.trim() : "";
  const email = typeof identity.email === "string" ? identity.email.trim() : "";
  if (!name && !email) return null;
  if (email && !EMAIL_PATTERN.test(email)) return null;

  return {
    id,
    name,
    email,
    label: typeof identity.label === "string" ? identity.label : "",
    createdAt: typeof identity.createdAt === "string" ? identity.createdAt : "",
  };
}

// 只保留绝对路径与仍存在的身份 id，单值统一归一为数组
function normalizeBindings(source, identityIds) {
  const bindings = {};
  if (!isPlainObject(source)) return bindings;

  for (const [rawPath, rawValue] of Object.entries(source)) {
    if (!path.isAbsolute(rawPath)) continue;

    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    const ids = [];
    for (const value of values) {
      if (typeof value !== "string" || !value || !identityIds.has(value)) continue;
      if (!ids.includes(value)) ids.push(value);
    }
    if (ids.length > 0) bindings[rawPath] = ids;
  }

  return bindings;
}

function normalize(data) {
  const source = isPlainObject(data) ? data : {};
  const notes = [];
  let skipped = 0;

  for (const raw of Array.isArray(source.notes) ? source.notes : []) {
    const note = normalizeNote(raw);
    if (note) {
      notes.push(note);
    } else {
      skipped += 1;
    }
  }

  const gitProjects = [];
  for (const project of Array.isArray(source.gitProjects) ? source.gitProjects : []) {
    if (typeof project === "string" && project) {
      gitProjects.push(project);
    } else {
      skipped += 1;
    }
  }

  const identities = [];
  const seenIdentities = new Set();
  for (const raw of Array.isArray(source.identities) ? source.identities : []) {
    const identity = normalizeIdentity(raw);
    if (!identity) {
      skipped += 1;
      continue;
    }

    // 有邮箱按邮箱小写去重，无邮箱按姓名去重；重复项不算损坏
    const key = identity.email ? identity.email.toLowerCase() : identity.name;
    if (seenIdentities.has(key)) continue;
    seenIdentities.add(key);
    identities.push(identity);
  }

  const identityIds = new Set(identities.map((identity) => identity.id));
  let defaultIdentityId =
    typeof source.defaultIdentityId === "string" && source.defaultIdentityId
      ? source.defaultIdentityId
      : null;
  if (defaultIdentityId && !identityIds.has(defaultIdentityId)) {
    console.error(t("infra.store.identityDefaultDropped", { id: defaultIdentityId }));
    defaultIdentityId = null;
  }

  if (skipped > 0) {
    console.error(t("infra.store.skipped", { count: skipped }));
  }

  const normalized = {
    schemaVersion: SCHEMA_VERSION,
    gitProjects,
    notes,
    identities,
    defaultIdentityId,
    repoBindings: normalizeBindings(source.repoBindings, identityIds),
  };

  // 原始版本以不可枚举字段带出：既不进入写入内容，也能在 readData 归一后继续阻止 saveData 降级写入
  const rawVersion = Number(source.rawSchemaVersion ?? source.schemaVersion);
  Object.defineProperty(normalized, "rawSchemaVersion", {
    value: Number.isFinite(rawVersion) ? rawVersion : 0,
    enumerable: false,
  });

  return normalized;
}

// 写入前按真实路径去重，避免软链/相对路径产生重复项目
function dedupeProjects(projects) {
  const seen = new Set();
  const result = [];

  for (const project of projects) {
    let resolved;
    try {
      resolved = fs.realpathSync(project);
    } catch (error) {
      resolved = path.resolve(project);
    }
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    result.push(resolved);
  }

  return result;
}

function backupCorrupt(file) {
  const backup = `${file}.corrupt-${Date.now()}`;
  try {
    fs.renameSync(file, backup);
  } catch (error) {
    fs.writeSync(2, `${t("infra.store.error.backupFailed", { file, message: error.message })}\n`);
    process.exit(3);
  }
  fs.writeSync(2, `${t("infra.store.corruptBackedUp", { backup })}\n`);
  process.exit(3);
}

function readJson(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch (error) {
    backupCorrupt(file);
  }
  if (!isPlainObject(parsed)) {
    backupCorrupt(file);
  }
  return parsed;
}

function backupFile(file) {
  return path.join(path.dirname(file), "meta.bak.json");
}

// 镜像只用于恢复，损坏时静默忽略；调试模式留一行线索
function readBackup(file) {
  const mirror = backupFile(file);
  if (!fs.existsSync(mirror)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(mirror, "utf-8"));
    if (!isPlainObject(parsed)) {
      throw new Error(t("infra.store.legacyNotObject"));
    }
    return parsed;
  } catch (error) {
    if (process.env.WORK_REPORT_DEBUG === "1") {
      fs.writeSync(2, `${t("infra.store.backupIgnored", { file: mirror, message: error.message })}\n`);
    }
    return null;
  }
}

function hasMirrorValue(field, value) {
  if (field === "identities") return Array.isArray(value) && value.length > 0;
  if (field === "defaultIdentityId") return typeof value === "string" && value.length > 0;
  return isPlainObject(value) && Object.keys(value).length > 0;
}

// 只补回完全缺失的身份字段；显式空值（如 identities: []）视为用户清空，不恢复
function restoreFromMirror(raw, mirror) {
  if (!isPlainObject(mirror) || Number(mirror.schemaVersion) !== SCHEMA_VERSION) return raw;

  const merged = { ...raw };
  const restored = [];
  for (const field of IDENTITY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, field)) continue;
    if (!hasMirrorValue(field, mirror[field])) continue;
    merged[field] = mirror[field];
    restored.push(field);
  }

  if (restored.length > 0) {
    fs.writeSync(2, `${t("infra.store.identityRestored", { fields: restored.join(", ") })}\n`);
  }

  return merged;
}

// 同目录临时文件 + rename，权限 0600
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch (cleanupError) {
      // 临时文件已不存在
    }
    throw error;
  }
}

function resolveLegacyFile() {
  return process.env.WORK_REPORT_LEGACY_FILE || LEGACY_FILE;
}

// 旧数据里的路径可能是仓库子目录：realpath 后取仓库根；路径不存在时原样保留
function toRepoRoot(project) {
  let resolved;
  try {
    resolved = fs.realpathSync(project);
  } catch (error) {
    return project;
  }

  try {
    const stdout = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: resolved,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const root = stdout.trim();
    if (root) {
      try {
        return fs.realpathSync(root);
      } catch (error) {
        return root;
      }
    }
  } catch (error) {
    // 不是 Git 仓库或 git 不可用，退回归一化后的路径
  }

  return resolved;
}

function migrateLegacy(file) {
  const legacy = resolveLegacyFile();

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(legacy, "utf-8"));
  } catch (error) {
    fs.writeSync(2, `${t("infra.store.legacyUnreadable", { legacy, message: error.message })}\n`);
    return;
  }
  if (!isPlainObject(parsed)) {
    fs.writeSync(
      2,
      `${t("infra.store.legacyUnreadable", { legacy, message: t("infra.store.legacyNotObject") })}\n`,
    );
    return;
  }

  const normalized = normalize(parsed);
  const projects = [];
  const seen = new Set();
  for (const project of normalized.gitProjects.map(toRepoRoot)) {
    if (seen.has(project)) continue;
    seen.add(project);
    projects.push(project);
  }
  normalized.gitProjects = projects;

  // 旧文件只读不写不删
  writeJson(file, normalized);
  writeJson(backupFile(file), normalized);
  console.log(t("infra.store.migrated", { file, legacy }));
}

async function readData() {
  const file = resolveDataFile();

  if (!fs.existsSync(file)) {
    const legacy = resolveLegacyFile();
    if (fs.existsSync(legacy)) {
      migrateLegacy(file);
    }
    if (!fs.existsSync(file)) {
      const empty = normalize(null);
      writeJson(file, empty);
      return empty;
    }
  }

  const raw = readJson(file);
  return normalize(restoreFromMirror(raw, readBackup(file)));
}

function createSchemaError(version) {
  const error = new Error(
    t("infra.store.error.schemaTooNew", { version, supported: SCHEMA_VERSION }),
  );
  error.code = "SCHEMA_TOO_NEW";
  error.schemaVersion = version;
  error.exitCode = 3;
  return error;
}

// 顶层 catch 固定把错误码置为 1，这里用一次性的 exit 钩子把拒写修正为 3
function refuseWrite(version) {
  process.exitCode = 3;
  process.once("exit", () => {
    process.exitCode = 3;
  });
  return createSchemaError(version);
}

async function saveData(data) {
  const file = resolveDataFile();
  const normalized = normalize(data);

  // 更高版本的数据文件只读，避免新版字段被当前版本覆盖
  if (normalized.rawSchemaVersion > SCHEMA_VERSION) {
    throw refuseWrite(normalized.rawSchemaVersion);
  }

  normalized.gitProjects = dedupeProjects(normalized.gitProjects);
  writeJson(file, normalized);
  writeJson(backupFile(file), normalized);
}

exports.SCHEMA_VERSION = SCHEMA_VERSION;
exports.formatCreatedAt = formatCreatedAt;
exports.formatDate = formatDate;
exports.normalize = normalize;
exports.readData = readData;
exports.saveData = saveData;
