#!/usr/bin/env node
const { Command } = require("commander");
const chalk = require("chalk");
const fs = require("fs-extra");
const path = require("path");
const { copy } = require("copy-paste");
const { getGitProjectDayReport, getGitRepoName } = require("./util/git");
const { NEXT_LINE_REGEXP, NEXT_LINE } = require("./constants");

// 初始化命令行工具
const program = new Command();
program
  .name("work-report")
  .description("全局工作记录工具：Git追踪+工作笔记+日报生成")
  .version("1.0.0");

// ====================== 配置：数据存储路径（用户主目录）======================
const DATA_DIR = path.join(__dirname, ".data");
const DATA_FILE = path.join(DATA_DIR, "meta.json");

// ====================== 工具函数：读取/保存数据 ======================
async function initData() {
  await fs.ensureDir(DATA_DIR);
  if (!(await fs.pathExists(DATA_FILE))) {
    await fs.writeJson(DATA_FILE, { gitProjects: [], notes: [] });
  }
}

async function readData() {
  await initData();
  return await fs.readJson(DATA_FILE);
}

async function saveData(data) {
  await fs.writeJson(DATA_FILE, data, { spaces: 2 });
}

// 校验当前目录是否为Git项目
function isGitRepo() {
  return fs.pathExistsSync(path.join(process.cwd(), ".git"));
}

// ====================== 命令1：git [add|remove] 追踪Git项目 ======================
program
  .command("git")
  .argument("<action>", "动作：add(添加追踪) / remove(移除追踪) / list(列出) / clear(清空)")
  .description("追踪当前路径的Git项目 | 移除追踪")
  .action(async (action) => {
    const data = await readData();
    const currentPath = process.cwd();

    if (action === "add") {
      if (!isGitRepo()) {
        console.log(chalk.red("❌ 当前目录不是Git项目！"));
        return;
      }
      if (data.gitProjects.includes(currentPath)) {
        console.log(chalk.yellow("⚠️  当前项目已在追踪列表中"));
        return;
      }
      data.gitProjects.push(currentPath);
      await saveData(data);
      console.log(chalk.green(`✅ 成功追踪Git项目：`));
      console.log(chalk.green(currentPath));
    } else if (action === "remove") {
      const index = data.gitProjects.indexOf(currentPath);
      if (index === -1) {
        console.log(chalk.yellow("⚠️  当前项目未被追踪"));
        return;
      }
      data.gitProjects.splice(index, 1);
      await saveData(data);
      console.log(chalk.green(`✅ 已移除Git项目追踪：`));
      console.log(chalk.green(currentPath));
    } else if (action === "list") { 
      console.log(chalk.blue("\n" + "=".repeat(40)));
      console.log(chalk.blue("Git项目追踪列表："));
      data.gitProjects.forEach((p, i) => {
        console.log(`${i + 1}. ${p}`);
      });
    } else if (action === "clear") { 
      data.gitProjects = [];
      await saveData(data);
      console.log(chalk.green(`✅ 已清空Git项目追踪列表`));
    }
    else {
      console.log(chalk.red("❌ 无效动作！仅支持 add / remove /list"));
    }
  });

// ====================== 命令2：note [add|remove|list] 工作笔记 ======================
program
  .command("note")
  .argument("<action>", "动作：add(添加) / remove(删除) / list(列出)")
  .argument("[content]", "工作内容（add时必填）")
  .description('记录工作笔记：add "内容" | remove 序号 | list')
  .action(async (action, content) => {
    const data = await readData();
    const today = new Date().toLocaleDateString();
    const now = new Date().toLocaleTimeString();

    // 添加笔记
    if (action === "add") {
      if (!content) {
        console.log(
          chalk.red('❌ 请输入工作内容：work-report note add "今日工作"'),
        );
        return;
      }
      data.notes.push({
        id: Date.now(),
        date: today,
        time: now,
        content: content,
      });
      await saveData(data);
      console.log(chalk.green("✅ 笔记添加成功！"));
    }

    // 删除笔记
    else if (action === "remove") {
      const idx = Number(content) - 1;
      if (isNaN(idx) || idx < 0 || idx >= data.notes.length) {
        console.log(chalk.red("❌ 无效序号！先用 work-report note list 查看"));
        return;
      }
      const delNote = data.notes.splice(idx, 1);
      await saveData(data);
      console.log(chalk.green(`✅ 删除笔记：${delNote[0].content}`));
    }

    // 列出所有笔记
    else if (action === "list") {
      if (data.notes.length === 0) {
        console.log(chalk.yellow("📝 暂无工作笔记"));
        return;
      }
      console.log(chalk.blue("\n📝 所有工作笔记："));
      data.notes.map(item => item).reverse().forEach((note, index) => {
        console.log(
          `${chalk.gray(index + 1)}. ${note.date} ${note.time} - ${chalk.white(note.content)}`,
        );
      });
      console.log("");
    } else {
      console.log(chalk.red("❌ 无效动作！支持 add / remove / list"));
    }
  });

// ====================== 命令3：report 生成今日日报+复制剪贴板 ======================
program
  .command("report")
  .description("生成今日工作日志，并自动复制到剪贴板")
  .action(async () => {
    const data = await readData();
    const today = new Date().toLocaleDateString();

    // 筛选今日数据
    const todayNotes = data.notes.filter((n) => n.date === today);
    const gitProjects = data.gitProjects;

    // 拼接日报内容
    let report = ``;
    const dayWorks = [];

    for (const project of gitProjects) {
      const projectPath = path.resolve(project);
      const projectName = getGitRepoName(projectPath);
      const projectGitLog = getGitProjectDayReport(projectPath, today);
      if (projectGitLog.length > 0) {
        const logs = projectGitLog.split(NEXT_LINE_REGEXP).reverse();
        dayWorks.push(...logs.map((log) => `${projectName}：${log}`));
      }
    }
    report += `${todayNotes.map((n, i) => `${i + 1}. ${n.content}`).join(NEXT_LINE) || ""}${todayNotes.length > 0 ? NEXT_LINE : ""}`;
    report += `${dayWorks.length > 0 ? dayWorks.map((n,i) => `${todayNotes.length + i + 1}. ${n}`).join(NEXT_LINE) : ''}${NEXT_LINE}`

    // 输出日志
    console.log(chalk.blue("\n" + "=".repeat(40)));
    console.log(report);
    console.log(chalk.blue("=".repeat(40)));

    // 复制到剪贴板
    await copy(report);
    console.log(chalk.green("\n✅ 日报已复制到剪贴板！直接粘贴使用"));
  });

// 解析命令行参数
program.parse();
