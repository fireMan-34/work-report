const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");

// 剪贴板在无图形环境不可用，用空实现替换 clipboardy，只验证报告文本
const CLIPBOARD_STUB = "module.exports = { write: async () => {} };\n";

// 沙箱复刻整个仓库时跳过的运行时目录
const EXCLUDED_ENTRIES = new Set([".git", "node_modules", ".data", "test"]);

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "work-report-test-"));
}

function dataDir(dir) {
  return path.join(dir, ".data");
}

// 沙箱数据目录通过 WORK_REPORT_DATA_DIR 注入，避免写入仓库自身的 .data；语言固定为中文
function sandboxEnv(dir) {
  return { ...process.env, WORK_REPORT_DATA_DIR: dataDir(dir), WORK_REPORT_LANG: "zh-CN" };
}

// 在临时目录复刻一份 CLI，避免测试写入仓库自身的 .data
function createSandbox() {
  const dir = createTempDir();

  for (const name of fs.readdirSync(ROOT)) {
    if (EXCLUDED_ENTRIES.has(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(dir, name), { recursive: true });
  }

  const sourceModules = path.join(ROOT, "node_modules");
  const targetModules = path.join(dir, "node_modules");
  fs.mkdirSync(targetModules);

  if (fs.existsSync(sourceModules)) {
    for (const name of fs.readdirSync(sourceModules)) {
      if (name.startsWith(".") || name === "clipboardy") continue;
      fs.symlinkSync(path.join(sourceModules, name), path.join(targetModules, name), "dir");
    }
  }

  const stubDir = path.join(targetModules, "clipboardy");
  fs.mkdirSync(stubDir);
  fs.writeFileSync(path.join(stubDir, "index.js"), CLIPBOARD_STUB);
  fs.writeFileSync(
    path.join(stubDir, "package.json"),
    JSON.stringify({ name: "clipboardy", version: "0.0.0", main: "index.js" }),
  );

  return dir;
}

function initGitRepo(dir, { author = "tester", email = "tester@example.com", remote } = {}) {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.name", author], { cwd: dir });
  execFileSync("git", ["config", "user.email", email], { cwd: dir });
  execFileSync("git", ["config", "commit.gpgsign", "false"], { cwd: dir });
  if (remote) {
    execFileSync("git", ["remote", "add", "origin", remote], { cwd: dir });
  }
}

// committerDate 用于构造跨日期区间用例，如 2026-12-15T12:00:00+08:00
function commit(dir, filename, message, committerDate) {
  fs.writeFileSync(path.join(dir, filename), `${message}\n`);
  execFileSync("git", ["add", filename], { cwd: dir });
  const env = committerDate
    ? { ...process.env, GIT_AUTHOR_DATE: committerDate, GIT_COMMITTER_DATE: committerDate }
    : process.env;
  execFileSync("git", ["commit", "-q", "-m", message], { cwd: dir, env });
}

// 空主题提交：内容照常写入，仅提交消息为空
function commitEmptySubject(dir, filename, committerDate) {
  fs.writeFileSync(path.join(dir, filename), "empty-subject\n");
  execFileSync("git", ["add", filename], { cwd: dir });
  const env = committerDate
    ? { ...process.env, GIT_AUTHOR_DATE: committerDate, GIT_COMMITTER_DATE: committerDate }
    : process.env;
  execFileSync("git", ["commit", "-q", "--allow-empty-message", "-m", ""], { cwd: dir, env });
}

function runCli(dir, args, extraEnv = {}, cwd = dir) {
  return spawnSync(process.execPath, [path.join(dir, "index.js"), ...args], {
    cwd,
    encoding: "utf-8",
    env: { ...sandboxEnv(dir), ...extraEnv },
  });
}

function readMeta(dir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir(dir), "meta.json"), "utf-8"));
}

function readBackup(dir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir(dir), "meta.bak.json"), "utf-8"));
}

// data 为字符串时按原样写入，便于构造损坏内容
function writeMeta(dir, data) {
  fs.mkdirSync(dataDir(dir), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir(dir), "meta.json"),
    typeof data === "string" ? data : JSON.stringify(data, null, 2),
  );
}

// 写入 1.0 旧数据文件，返回路径用于只读校验
function seedLegacy(dir, data) {
  const file = path.join(dataDir(dir), "meta.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data, null, 2));
  return file;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function cleanup(dir) {
  // 沙箱子进程可能刚退出，EAGAIN 不在 rmSync 的重试范围内，单独重试
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      return;
    } catch (error) {
      if (attempt === 5 || error.code !== "EAGAIN") throw error;
      sleepSync(100);
    }
  }
}

module.exports = {
  createTempDir,
  createSandbox,
  initGitRepo,
  commit,
  commitEmptySubject,
  runCli,
  readMeta,
  readBackup,
  writeMeta,
  seedLegacy,
  cleanup,
};
