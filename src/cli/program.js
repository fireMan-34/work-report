const { Command } = require("commander");

const { registerGitCommand } = require("./commands/git");
const { registerNoteCommand } = require("./commands/note");
const { registerReportCommand } = require("./commands/report");

// 初始化命令行工具
const program = new Command();
program
  .name("work-report")
  .description("全局工作记录工具：Git追踪+工作笔记+日报生成")
  .version("1.0.0");

registerGitCommand(program);
registerNoteCommand(program);
registerReportCommand(program);

exports.program = program;
