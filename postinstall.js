// 安装后执行的 effect
const { existsSync, writeFileSync, mkdirSync } = require("fs-extra");
const { getGitAuthor } = require("./util/git");

if (!existsSync(".data")) {
  mkdirSync(".data");
}
if (!existsSync(".data/meta.json")) {
  writeFileSync(
    ".data/meta.json",
    JSON.stringify(
      {
        notes: [],
        gitProjects: [],
      },
      null,
      2,
    ),
    { encoding: "utf-8" },
  );
}

const meta = require("./.data/meta.json");

if (!meta.author) {
  meta.author = getGitAuthor();
}

writeFileSync(".data/meta.json", JSON.stringify(meta, null, 2), {
  encoding: "utf-8",
});

console.log(`正在初始化项目...`);

console.log("你可以通过 work-report --help 查看帮助");

console.log(`当前项目安装位置: ${__dirname}`);
