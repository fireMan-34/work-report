const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const { t } = require("../i18n");

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT = 15000;
const GIT_MAX_BUFFER = 10 * 1024 * 1024;
const RECORD_SEPARATOR = "\x1e";
const FIELD_SEPARATOR = "\x1f";
// 单项目候选超过该数量时放弃分类，避免逐条调用 git 拖垮日报
const CLASSIFY_CANDIDATE_LIMIT = 200;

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

// patch-id 需要把 diff 从 stdin 喂给 git，execFile 不支持，单独用 spawn
function runGitWithInput(args, cwd, input) {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, windowsHide: true });

    let stdout = "";
    let stderr = "";
    let size = 0;
    let settled = false;

    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      handler(value);
    };

    const timer = setTimeout(() => {
      child.kill();
      finish(reject, new Error(t("infra.git.error.timeout")));
    }, GIT_TIMEOUT);

    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > GIT_MAX_BUFFER) {
        child.kill();
        finish(reject, new Error(t("infra.git.error.bufferOverflow")));
        return;
      }
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish(reject, error));
    child.on("close", (code) => {
      if (code === 0) {
        finish(resolve, { stdout, stderr });
        return;
      }
      const error = new Error(t("infra.git.error.exitCode", { args: args.join(" "), code }));
      error.code = code;
      error.stderr = stderr;
      finish(reject, error);
    });

    child.stdin.on("error", () => {
      // git 提前退出时忽略 EPIPE
    });
    child.stdin.end(input);
  });
}

function toReason(error) {
  if (!error) return t("infra.git.error.unknown");
  if (error.code === "ENOENT") return t("infra.git.error.missing");
  if (error.killed || error.signal === "SIGTERM") return t("infra.git.error.timeout");
  const stderr = String(error.stderr || "").trim();
  if (stderr) return stderr.split("\n")[0];
  return error.message || t("infra.git.error.failed");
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
    return { ok: false, reason: t("infra.git.error.pathMissing", { path: projectPath }) };
  }

  let name;
  try {
    const { stdout } = await runGit(["config", "--get", "user.name"], projectPath);
    name = stdout.trim();
  } catch (error) {
    return { ok: false, reason: toReason(error) };
  }
  if (!name) return { ok: false, reason: t("infra.git.error.noUserName") };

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
      const [hash, parents, committerDate, subject, authorName, committerName] =
        chunk.split(FIELD_SEPARATOR);
      return {
        hash,
        parents: parents ? parents.split(" ").filter(Boolean) : [],
        subject: subject || "",
        committerDate,
        authorName: authorName || "",
        committerName: committerName || "",
      };
    });
}

// 只取分支与远程引用，stash 不在范围内；since/until 由调用方显式传入
async function listCommits({ projectPath, since, until, author } = {}) {
  if (!fs.existsSync(projectPath)) {
    return { ok: false, reason: t("infra.git.error.pathMissing", { path: projectPath }) };
  }

  const format = `--format=%H${FIELD_SEPARATOR}%P${FIELD_SEPARATOR}%cI${FIELD_SEPARATOR}%s${FIELD_SEPARATOR}%an${FIELD_SEPARATOR}%cn${RECORD_SEPARATOR}`;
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

// 单父提交与父提交 tree 相同即为空提交
async function isEmptyCommit(projectPath, commit) {
  const { stdout } = await runGit(
    ["diff-tree", "-r", "--name-only", "--no-commit-id", commit.parents[0], commit.hash],
    projectPath,
  );
  return stdout.trim() === "";
}

// 合并侧的非 merge 提交：firstParent..otherParent 之间的新增提交
async function listSideCommits(projectPath, commit) {
  const side = new Set();
  for (const parent of commit.parents.slice(1)) {
    const { stdout } = await runGit(
      ["rev-list", "--no-merges", `${commit.parents[0]}..${parent}`],
      projectPath,
    );
    for (const line of stdout.split("\n")) {
      if (line.trim()) side.add(line.trim());
    }
  }
  return [...side];
}

// -c 组合差异只列出“与所有父都不同”的文件；干净合并为空，带回冲突解决则非空
async function listCombinedFiles(projectPath, hash) {
  const { stdout } = await runGit(
    ["diff-tree", "-r", "-c", "--name-only", "--no-commit-id", hash],
    projectPath,
  );
  return stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

async function getPatchId(projectPath, hash) {
  const { stdout: patch } = await runGit(
    ["diff-tree", "-p", "--no-commit-id", "--root", hash],
    projectPath,
  );
  if (!patch.trim()) return "";
  const { stdout } = await runGitWithInput(["patch-id", "--stable"], projectPath, patch);
  return stdout.trim().split(/\s+/)[0] || "";
}

// 为候选集补齐分类所需信息；超限或探测失败时由调用方回退为“不分类”，绝不丢数据
async function inspectCandidates({ projectPath, commits, limit = CLASSIFY_CANDIDATE_LIMIT } = {}) {
  const list = Array.isArray(commits) ? commits : [];
  if (list.length > limit) {
    return {
      ok: true,
      skipped: true,
      reason: t("infra.git.skippedCandidates", { count: list.length, limit }),
    };
  }

  const details = new Map();
  try {
    for (const commit of list) {
      const detail = { empty: false };
      if (commit.parents.length === 1) {
        detail.empty = await isEmptyCommit(projectPath, commit);
      } else if (commit.parents.length > 1) {
        detail.sideCommits = await listSideCommits(projectPath, commit);
        detail.combinedFiles = await listCombinedFiles(projectPath, commit.hash);
      }
      details.set(commit.hash, detail);
    }

    // 只有同 subject 的候选才需要 patch-id，避免整批逐条计算
    const bySubject = new Map();
    for (const commit of list) {
      if (commit.parents.length > 1) continue;
      if (!bySubject.has(commit.subject)) bySubject.set(commit.subject, []);
      bySubject.get(commit.subject).push(commit);
    }
    for (const group of bySubject.values()) {
      if (group.length < 2) continue;
      for (const commit of group) {
        details.get(commit.hash).patchId = await getPatchId(projectPath, commit.hash);
      }
    }
  } catch (error) {
    return { ok: false, reason: toReason(error) };
  }

  return { ok: true, skipped: false, details };
}

exports.CLASSIFY_CANDIDATE_LIMIT = CLASSIFY_CANDIDATE_LIMIT;
exports.getRepoName = getRepoName;
exports.inspectCandidates = inspectCandidates;
exports.listCommits = listCommits;
exports.resolveIdentity = resolveIdentity;
