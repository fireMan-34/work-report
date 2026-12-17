const fs = require("fs-extra");
const path = require("node:path");

// 数据文件固定在包目录下的 .data，批次 3 再迁到用户目录
const DATA_DIR = path.join(__dirname, "..", "..", ".data");
const DATA_FILE = path.join(DATA_DIR, "meta.json");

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

exports.readData = readData;
exports.saveData = saveData;
