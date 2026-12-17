# Work-Report CLI

> 全局工作记录工具：Git 追踪 + 工作笔记 + 日报生成

[![Version](https://img.shields.io/badge/version-2.1.0-blue.svg)](https://www.npmjs.com/package/@fireman34/work-report)
[![CI](https://github.com/fireMan-34/work-report/actions/workflows/ci.yml/badge.svg)](https://github.com/fireMan-34/work-report/actions/workflows/ci.yml)

## 简介

`work-report` 是一个命令行工作记录工具：追踪多个 Git 项目的提交，记录工作笔记，按日期区间聚合后生成日报、周报、月报，并把结果复制到剪贴板。

- 运行环境：Node.js ≥ 20、系统 Git（需为被追踪项目配置 `user.name`）
- 数据：本地单个 JSON 文件，不含服务端、Web 界面或云端同步
- 安装：`npm install -g @fireman34/work-report`

## 目录结构与分层

```
work-report/
├── index.js              # 入口：加载命令、捕获未处理异常、设置兜底退出码
├── constants.js          # 换行符常量
├── postinstall.js        # 保留的安装约定，安装阶段不写任何文件
├── src/
│   ├── cli/
│   │   ├── program.js    # 命令注册、版本号
│   │   └── commands/     # git.js / note.js / report.js：参数、输出、退出码
│   ├── domain/
│   │   ├── period.js     # 区间解析与报告标题
│   │   ├── classify.js   # 噪音识别
│   │   └── render.js     # 日报与区间报告拼装
│   └── infra/
│       ├── git.js        # git 命令封装、提交读取、作者身份
│       └── store.js      # 数据文件读写、归一化、迁移、损坏备份
└── test/                 # node:test 测试与沙箱工具
```

三层职责：

- **CLI 层**（`src/cli`）：解析参数、编排输出、决定退出码。不直接读文件、不拼 git 命令。
- **领域层**（`src/domain`）：纯函数，处理日期区间、噪音分类、文本渲染，不接触 IO。
- **基础设施层**（`src/infra`）：封装 `git` 子进程与数据文件读写，向上返回结构化成功/失败结果。

## 命令总览

共 8 个叶子命令：

| 命令 | 作用 |
| --- | --- |
| `work-report git add` | 把当前目录加入追踪列表（必须位于 Git 项目根目录） |
| `work-report git remove` | 把当前目录移出追踪列表 |
| `work-report git list` | 列出追踪的 Git 项目 |
| `work-report git clear` | 清空追踪列表，`-y, --yes` 跳过确认 |
| `work-report note add <内容...>` | 添加工作笔记，多词可不用引号 |
| `work-report note remove <序号>` | 删除笔记，序号与 `note list` 顺序一致（最新在前） |
| `work-report note list` | 列出全部笔记 |
| `work-report report [period]` | 生成日报/周报/月报，默认复制到剪贴板 |

### Git 项目追踪

```bash
work-report git add       # 添加当前 Git 项目
work-report git remove    # 移除当前项目
work-report git list      # 查看追踪列表
work-report git clear -y  # 清空列表，-y 跳过确认
```

`git add` 只检查当前目录下是否存在 `.git`；重复添加会提示「已在追踪列表中」。`git clear` 在非交互环境（stdin 不是 TTY）必须加 `--yes`，否则按用法错误退出。

### 工作笔记

```bash
work-report note add "完成了用户登录模块开发"
work-report note add 修复 登录 超时    # 多词自动以空格拼接
work-report note list
work-report note remove 1             # 1 是 note list 中的第一行
```

笔记写入时记录 `id`（毫秒时间戳）、`createdAt`（带时区偏移的 ISO 时间）、`date`（本地日期 `YYYY-MM-DD`）、`time`（本地时间）与 `content`。

### 生成报告

六种区间输入：

```bash
work-report report                            # 今日（默认）
work-report report today                      # 同上
work-report report yesterday                  # 昨日
work-report report week                       # 本周（周一至周日）
work-report report month                      # 本月
work-report report 2026-12-15                 # 指定日期
work-report report 2026-12-01..2026-12-07     # 指定区间
```

也可以用 `--since` / `--until` 表达区间，二者不能与位置参数 `period` 同时出现：

```bash
work-report report --since 2026-12-01                  # 起始日到今天
work-report report --until 2026-12-15                  # 仅当天
work-report report --since 2026-12-01 --until 2026-12-07
```

默认日报输出笔记与当日提交，不带标题：

```
========================================
1. 梳理测试范围
2. work-report：补冒烟测试
========================================
```

区间报告带标题和按日期分区：

```
2026-12-14 ~ 2026-12-20 工作周报
【2026-12-15】
1. work-report：周二提交
【2026-12-17】
1. work-report：周四提交
```

`report` 全部选项：

| 选项 | 说明 |
| --- | --- |
| `--since <date>` | 区间起始日期 `YYYY-MM-DD`，与位置参数互斥 |
| `--until <date>` | 区间结束日期 `YYYY-MM-DD`，与位置参数互斥 |
| `--no-clipboard` | 只输出，不写剪贴板 |
| `--stdout` | 只输出纯文本正文：不加分隔线、不写剪贴板；折叠提示走 stderr |
| `--show-noise` | 连同被折叠的空提交/冗余合并/重复提交/自动快照一起输出 |
| `--no-classify` | 关闭噪音识别，回退为原始提交列表 |

无数据时不生成报告、不碰剪贴板，只输出提示与下一步命令；退出码仍为 0（若同时存在降级则为 4）。

#### 统计口径

- **按提交者时间（committer date）过滤与分组**，不是作者时间。`git log --since/--until` 作用于 committer date，区间边界按本地时区取整日。
- **周首为周一**，周日归入上一周；`week` 固定 7 天；`month` 为自然月。
- **rebase 会把提交归到新日期**：rebase 重写 committer date，原本在区间内的提交可能移出区间，原本在外的可能移入。
- 每个被追踪项目使用**该项目自己的 `user.name`** 过滤作者，不继承执行命令所在目录的身份。无法解析身份时按全部作者统计，并计入降级。
- 统计范围是各项目的所有本地分支与远程引用，**不含 stash**。

#### 噪音识别

默认折叠四类噪音，并在报告末尾提示「已折叠 N 条噪音」：

| 类型 | 判定 |
| --- | --- |
| 空提交 | 单父提交且与父提交的树完全一致 |
| 冗余合并 | 合并侧的非 merge 提交全部已在候选集内，合并本身不引入新信息 |
| 重复提交 | subject 与 patch-id 同时相同（如 cherry-pick），只保留最早一条 |
| 自动快照 | 作者或提交者命中 `traeagent`，且 subject 完全等于 `feat: update workspace` |

局限：

- 冲突整段取一边（结果树等于某个父提交）与干净合并在 git 层面无法区分，因此不做识别，默认保留。
- squash / rebase 之后的提交没有可靠信号，默认全部保留。
- 干净合并标注「合并」，带回冲突解决内容的合并标注「可能含冲突解决的合并」，两者都不折叠。
- 单个项目候选提交超过 200 条时跳过识别，按原始列表输出并在 stderr 提示，不丢数据。
- 自动快照名单见 `src/domain/classify.js` 的 `DEFAULT_SNAPSHOT_RULES`，可按项目调整。

### 帮助与版本

```bash
work-report --help
work-report report --help
work-report --version
```

## 语言 / Language

2.x 只认命令行 `--lang` 与环境变量 `WORK_REPORT_LANG`，**不读取系统的 `LANG` / `LC_ALL`**，避免终端语言环境影响输出。

优先级：`--lang` > `WORK_REPORT_LANG` > 默认 `zh-CN`。

支持的语言（大小写不敏感，`zh*` 归一到 `zh-CN`，`en*` 归一到 `en`）：

| 取值 | 结果 |
| --- | --- |
| `zh-CN` / `zh` / `zh-TW` / `zh_CN.UTF-8` | 中文（默认） |
| `en` / `en-US` / `en_US.UTF-8` | English |
| `C` / `POSIX` / 空值 | 中文 |
| 其他 | 非法：`--lang` 在 stderr 报错并以退出码 2 结束；`WORK_REPORT_LANG` 被忽略 |

```bash
work-report report --lang en                 # 单次输出英文
work-report --lang en report week            # 选项也可放在子命令之前
WORK_REPORT_LANG=en work-report report       # 本次会话默认英文
work-report report --lang zh-CN              # 覆盖环境变量
```

帮助文案、报告标题与日期分区、提示与错误信息都跟随所选语言；报告正文里的项目名、提交信息、笔记内容保持原样。

## 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功；`report` 无数据也属于成功 |
| 1 | 未预期异常（入口统一打印 `❌`）；Commander 自身的未知命令、缺少必填参数、未知选项 |
| 2 | 用法错误：非法或不存在的日期、结束早于起始、位置参数与 `--since/--until` 同用、无效动作、`note add` 缺内容、`note remove` 序号越界、`git add` 不在 Git 项目、非交互环境 `git clear` 未加 `--yes`、非法 `--lang` |
| 3 | 数据文件损坏（备份成功或失败均返回 3） |
| 4 | 降级：追踪项目路径不存在或不是 Git 仓库、无法解析项目 `user.name`、剪贴板写入失败；已生成的报告仍会输出 |

## 数据存储

数据目录按以下优先级确定：

1. 环境变量 `WORK_REPORT_DATA_DIR`：`$WORK_REPORT_DATA_DIR/meta.json`
2. Windows：`%LOCALAPPDATA%\work-report\meta.json`（缺省 `~/AppData/Local`）
3. macOS：`~/Library/Application Support/work-report/meta.json`
4. Linux：`$XDG_DATA_HOME/work-report/meta.json`（缺省 `~/.local/share/work-report/meta.json`）

数据文件在首次运行时按需创建（安装阶段不写文件），结构为：

```json
{
  "schemaVersion": 2,
  "gitProjects": ["/abs/path/to/repo"],
  "notes": [
    {
      "id": 1766000000000,
      "createdAt": "2026-12-17T19:30:00.000+08:00",
      "date": "2026-12-17",
      "time": "19:30:00",
      "content": "梳理测试范围"
    }
  ]
}
```

- **迁移**：新位置的数据文件不存在、且安装目录下存在旧版 `.data/meta.json` 时，首次读取会归一化后写入新位置并提示，旧文件保留不动。
- **损坏**：JSON 解析失败或顶层不是对象时，把文件重命名为 `meta.json.corrupt-<时间戳>`，在 stderr 提示后以退出码 3 结束；不会自动重建，需要人工确认。
- **写入**：同目录临时文件 + rename，权限 `0600`；写前按真实路径去重，符号链接与相对路径不会产生重复项目。

## 技术栈与依赖

- Node.js ≥ 20（CI 覆盖 20 / 22 / 24）
- 运行时依赖：`chalk@4`（颜色）、`clipboardy@4`（剪贴板）、`commander@11`（命令解析）
- 剪贴板写入超时 3 秒；失败时报告照常输出，提示改用 `--no-clipboard`，退出码 4
- 无构建步骤，CommonJS 单包

## 开发与测试

```bash
git clone https://github.com/fireMan-34/work-report.git
cd work-report
npm ci
npm test                 # node --test，当前 88 条
npm run work-report -- --help
```

测试使用临时目录复刻 CLI，并通过 `WORK_REPORT_DATA_DIR` 注入沙箱数据目录，不会写入仓库自身的 `.data`；剪贴板在无图形环境下以空实现替换。

## 已知限制

- 只统计 Git 提交与手动笔记，不读取 PR、Issue、IM 等外部记录。
- 作者过滤依赖各项目 `user.name`，多身份（如不同邮箱）不会被合并统计。
- 日期归类使用本地时区，跨时区团队的提交可能落在不同日期。
- 噪音识别是启发式推断，对冲突取一边、squash/rebase 场景保持保守（保留原提交）。
- 无服务端与云端同步，多机使用需要自行同步数据文件。
