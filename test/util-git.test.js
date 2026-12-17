const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const { getGitRepoName } = require("../util/git");
const support = require("./support");

test("getGitAuthor 读取当前仓库配置的作者名", () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    assert.strictEqual(support.evalGitUtil(dir, "getGitAuthor()"), "tester");
  } finally {
    support.cleanup(dir);
  }
});

test("getGitRepoName 兼容 HTTPS 远程地址", () => {
  const dir = support.createTempDir();
  try {
    support.writeGitConfig(
      dir,
      '[remote "origin"]\n\turl = https://github.com/fireMan-34/work-report.git\n',
    );
    assert.strictEqual(getGitRepoName(dir), "work-report");
  } finally {
    support.cleanup(dir);
  }
});

test("getGitRepoName 兼容 SSH 远程地址", () => {
  const dir = support.createTempDir();
  try {
    support.writeGitConfig(
      dir,
      '[remote "origin"]\n\turl = git@github.com:fireMan-34/work-report.git\n',
    );
    assert.strictEqual(getGitRepoName(dir), "work-report");
  } finally {
    support.cleanup(dir);
  }
});

test("getGitRepoName 无远程地址时回退为目录名", () => {
  const dir = support.createTempDir();
  try {
    support.writeGitConfig(dir, '[core]\n\trepositoryformatversion = 0\n');
    assert.strictEqual(getGitRepoName(dir), path.basename(dir));
  } finally {
    support.cleanup(dir);
  }
});

test("getGitRepoName 目录无 .git 时回退为目录名", () => {
  const dir = support.createTempDir();
  try {
    assert.strictEqual(getGitRepoName(dir), path.basename(dir));
  } finally {
    support.cleanup(dir);
  }
});

test("getGitProjectDayReport 返回当日当前作者的提交摘要", () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    support.commit(dir, "a.txt", "补冒烟测试");
    const report = support.evalGitUtil(dir, `getGitProjectDayReport(${JSON.stringify(dir)})`);
    assert.ok(report.includes("补冒烟测试"), `实际输出：${report}`);
  } finally {
    support.cleanup(dir);
  }
});

test("getGitProjectDayReport 无提交时返回空字符串", () => {
  const dir = support.createTempDir();
  try {
    support.initGitRepo(dir, { author: "tester" });
    const report = support.evalGitUtil(dir, `getGitProjectDayReport(${JSON.stringify(dir)})`);
    assert.strictEqual(report, "");
  } finally {
    support.cleanup(dir);
  }
});
