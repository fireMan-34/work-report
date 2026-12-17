const { basename, join } = require("path");
const { readFileSync } = require("fs");

const { NEXT_LINE_REGEXP } = require("../constants");

let __author;

const getGitAuthor = () => {
  if (__author) return __author;
  const { execSync } = require("child_process");
  __author = execSync("git config user.name")
    .toString()
    .trim()
    .replace(NEXT_LINE_REGEXP, "");
  return __author;
};

const getGitRepoName = (projectPath) => {
  try {
    const configPath = join(projectPath, ".git", "config");
    const config = readFileSync(configPath, "utf-8");

    // 匹配远程仓库地址
    // 匹配远程仓库URL
    const urlMatch = config.match(/url\s*=\s*(.+)/);
    if (!urlMatch) return path.basename(gitPath);

    const url = urlMatch[1];
    // 截取仓库名（兼容 HTTPS / SSH 两种格式）
    const repoName = url
      .replace(/\.git$/, "")
      .split(/[\\/:]/)
      .pop();

    return repoName || path.basename(gitPath);
  } catch (error) {
    return basename(projectPath);
  }
};

const getGitProjectDayReport = (projectPath) => {
  const { execSync } = require("child_process");
  const date = new Date();
  const sinceData = date.getFullYear() + "-" + (date.getMonth() + 1) + "-" + date.getDate() + "T" + "00:00"
  const dayReport = execSync(
    `git log --all --since='${sinceData}' --pretty=format:%s --author=${getGitAuthor()}`,
    {
      cwd: projectPath,
    },
  ).toString();
  return dayReport;
};

exports.getGitAuthor = getGitAuthor;

exports.getGitRepoName = getGitRepoName;

exports.getGitProjectDayReport = getGitProjectDayReport;
