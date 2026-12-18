const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const GIT_TIMEOUT = 15000;

function realpathOrNull(value) {
  try {
    return fs.realpathSync(value);
  } catch (error) {
    return null;
  }
}

// 仓库根只依赖 git rev-parse，供 store 与 git 共用，避免两者互相引用
function repoRootFromReal(realPath) {
  try {
    const stdout = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: realPath,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_TIMEOUT,
      windowsHide: true,
    });
    const root = stdout.trim();
    if (!root) return null;
    return realpathOrNull(root) || root;
  } catch (error) {
    return null;
  }
}

function repoRoot(projectPath) {
  const real = realpathOrNull(projectPath);
  if (!real) return null;
  return repoRootFromReal(real);
}

// 不存在或非仓库路径保留原样，仓库内路径统一归一到仓库根
function normalizeRepoPath(projectPath) {
  if (typeof projectPath !== "string" || !projectPath) return projectPath;
  const real = realpathOrNull(projectPath);
  if (!real) return projectPath;
  return repoRootFromReal(real) || projectPath;
}

exports.normalizeRepoPath = normalizeRepoPath;
exports.repoRoot = repoRoot;
