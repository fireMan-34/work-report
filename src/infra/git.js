const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT = 15000;
const GIT_MAX_BUFFER = 10 * 1024 * 1024;
const RECORD_SEPARATOR = "\x1e";
const FIELD_SEPARATOR = "\x1f";

// 身份按项目路径缓存，避免同一进程内重复调用 git config
const identityCache = new Map();

function runGit(args, cwd) {
  return execFileAsync("git", args, {
    cwd,
    timeout: GIT_TIMEOUT,
    maxBuffer: GIT_MAX_BUFFER,
    windowsHide: true,
  });
}

function toReason(error) {
  if (!error) return "未知错误";
  if (error.code === "ENOENT") return "未找到 git 可执行文件";
  if (error.killed || error.signal === "SIGTERM") return "git 命令执行超时";
  const stderr = String(error.stderr || "").trim();
  if (stderr) return stderr.split("\n")[0];
  return error.message || "git 命令执行失败";
}

// 仓库名优先取远程地址，其次取仓库根目录名（worktree 也能正确退化）
async function getRepoName(projectPath) {
  try {
    const { stdout } = await runGit(["config", "--get", "remote.origin.url"], projectPath);
    const url = stdout.trim().replace(/\.git$/, "");
    const name = url.split(/[\\/:]/).pop();
    if (name) return name;
  } catch (error) {
    // 无远程地址或路径不可用，回退到仓库根目录名
  }

  try {
    const { stdout } = await runGit(["rev-parse", "--show-toplevel"], projectPath);
    return path.basename(stdout.trim());
  } catch (error) {
    return path.basename(path.resolve(projectPath));
  }
}

async function loadIdentity(projectPath) {
  if (!fs.existsSync(projectPath)) {
    return { ok: false, reason: `路径不存在：${projectPath}` };
  }

  let name;
  try {
    const { stdout } = await runGit(["config", "--get", "user.name"], projectPath);
    name = stdout.trim();
  } catch (error) {
    return { ok: false, reason: toReason(error) };
  }
  if (!name) return { ok: false, reason: "未配置 user.name" };

  let email = "";
  try {
    const { stdout } = await runGit(["config", "--get", "user.email"], projectPath);
    email = stdout.trim();
  } catch (error) {
    // 邮箱非必需
  }

  return { ok: true, name, email };
}

// 身份按被追踪项目解析，不继承启动目录
async function resolveIdentity(projectPath) {
  const key = path.resolve(projectPath);
  if (!identityCache.has(key)) {
    identityCache.set(key, await loadIdentity(projectPath));
  }
  return identityCache.get(key);
}

function parseCommits(stdout) {
  return stdout
    .split(RECORD_SEPARATOR)
    .map((chunk) => chunk.replace(/^\n/, ""))
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      const [hash, parents, committerDate, subject] = chunk.split(FIELD_SEPARATOR);
      return {
        hash,
        parents: parents ? parents.split(" ").filter(Boolean) : [],
        subject: subject || "",
        committerDate,
      };
    });
}

// 只取分支与远程引用，stash 不在范围内；since/until 由调用方显式传入
async function listCommits({ projectPath, since, until, author } = {}) {
  if (!fs.existsSync(projectPath)) {
    return { ok: false, reason: `路径不存在：${projectPath}` };
  }

  const format = `--format=%H${FIELD_SEPARATOR}%P${FIELD_SEPARATOR}%cI${FIELD_SEPARATOR}%s${RECORD_SEPARATOR}`;
  const args = ["log", "--branches", "--remotes", format];
  if (since) args.push(`--since=${since}`);
  if (until) args.push(`--until=${until}`);
  if (author) args.push(`--author=${author}`);

  try {
    const { stdout } = await runGit(args, projectPath);
    return { ok: true, commits: parseCommits(stdout) };
  } catch (error) {
    return { ok: false, reason: toReason(error) };
  }
}

exports.getRepoName = getRepoName;
exports.listCommits = listCommits;
exports.resolveIdentity = resolveIdentity;
