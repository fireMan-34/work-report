const { Command } = require("commander");

const pkg = require("../../package.json");
const { registerGitCommand } = require("./commands/git");
const { registerNoteCommand } = require("./commands/note");
const { registerReportCommand } = require("./commands/report");

// 初始化命令行工具，版本号以 package.json 为唯一来源
const program = new Command();
program
  .name("work-report")
  .description("全局工作记录工具：Git追踪+工作笔记+日报生成")
  .version(pkg.version);

registerGitCommand(program);
registerNoteCommand(program);
registerReportCommand(program);

exports.program = program;
