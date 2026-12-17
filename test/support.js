const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const GIT_UTIL = path.join(ROOT, "util", "git.js");

// 剪贴板在无图形环境不可用，用空实现替换 copy-paste，只验证报告文本
const COPY_PASTE_STUB = "module.exports = { copy: async () => {} };\n";

// 沙箱复刻整个仓库时跳过的运行时目录
const EXCLUDED_ENTRIES = new Set([".git", "node_modules", ".data", "test"]);

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "work-report-test-"));
}

function dataDir(dir) {
  return path.join(dir, ".data");
}

// 数据层改造前先注入约定路径，当前代码不读取，CLI 仍写入沙箱内的 .data
function sandboxEnv(dir) {
  return { ...process.env, WORK_REPORT_DATA_DIR: dataDir(dir) };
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
      if (name.startsWith(".") || name === "copy-paste") continue;
      fs.symlinkSync(path.join(sourceModules, name), path.join(targetModules, name), "dir");
    }
  }

  const stubDir = path.join(targetModules, "copy-paste");
  fs.mkdirSync(stubDir);
  fs.writeFileSync(path.join(stubDir, "index.js"), COPY_PASTE_STUB);
  fs.writeFileSync(
    path.join(stubDir, "package.json"),
    JSON.stringify({ name: "copy-paste", version: "0.0.0", main: "index.js" }),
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

function commit(dir, filename, message) {
  fs.writeFileSync(path.join(dir, filename), `${message}\n`);
  execFileSync("git", ["add", filename], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", message], { cwd: dir });
}

// 让 util/git.js 在指定工作目录下执行，确保 git config 读到该仓库的本地配置
function evalGitUtil(cwd, expression) {
  const script = `console.log(require(${JSON.stringify(GIT_UTIL)}).${expression})`;
  const result = spawnSync(process.execPath, ["-e", script], {
    cwd,
    encoding: "utf-8",
    env: sandboxEnv(cwd),
  });
  if (result.status !== 0) {
    throw new Error(`调用 util/git.js 失败: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function runCli(dir, args, extraEnv = {}) {
  return spawnSync(process.execPath, ["index.js", ...args], {
    cwd: dir,
    encoding: "utf-8",
    env: { ...sandboxEnv(dir), ...extraEnv },
  });
}

function readMeta(dir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir(dir), "meta.json"), "utf-8"));
}

function writeGitConfig(dir, content) {
  fs.mkdirSync(path.join(dir, ".git"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".git", "config"), content);
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = {
  createTempDir,
  createSandbox,
  initGitRepo,
  commit,
  evalGitUtil,
  runCli,
  readMeta,
  writeGitConfig,
  cleanup,
};
