const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { t } = require("../i18n");

const SCHEMA_VERSION = 2;
const LEGACY_FILE = path.join(__dirname, "..", "..", ".data", "meta.json");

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

  if (skipped > 0) {
    console.error(t("infra.store.skipped", { count: skipped }));
  }

  return { schemaVersion: SCHEMA_VERSION, gitProjects, notes };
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

function migrateLegacy(file) {
  let legacy;
  try {
    legacy = JSON.parse(fs.readFileSync(LEGACY_FILE, "utf-8"));
  } catch (error) {
    return;
  }
  writeJson(file, normalize(legacy));
  console.log(t("infra.store.migrated", { file, legacy: LEGACY_FILE }));
}

async function readData() {
  const file = resolveDataFile();

  if (!fs.existsSync(file)) {
    if (fs.existsSync(LEGACY_FILE)) {
      migrateLegacy(file);
    }
    if (!fs.existsSync(file)) {
      writeJson(file, normalize(null));
      return normalize(null);
    }
  }

  return normalize(readJson(file));
}

async function saveData(data) {
  const file = resolveDataFile();
  const normalized = normalize(data);
  normalized.gitProjects = dedupeProjects(normalized.gitProjects);
  writeJson(file, normalized);
}

exports.formatCreatedAt = formatCreatedAt;
exports.formatDate = formatDate;
exports.readData = readData;
exports.saveData = saveData;
