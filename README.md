# Work-Report CLI

> 全局工作记录工具：Git 追踪 + 工作笔记 + 日报生成

[![Version](https://img.shields.io/badge/version-2.9.0-blue.svg)](https://www.npmjs.com/package/@fireman34/work-report)
[![CI](https://github.com/fireMan-34/work-report/actions/workflows/ci.yml/badge.svg)](https://github.com/fireMan-34/work-report/actions/workflows/ci.yml)

2.9.0：多行笔记续行按正文起始列缩进（plain / im / weekly 与内置模板 text）
2.8.0：note 行前缀与模板空行清理（{{!@trim lines}}）
2.7.0：空主题提交在报告与内置模板中显示占位词（无主题 / No subject）

## 简介

`work-report` 是一个命令行工作记录工具：追踪多个 Git 项目的提交，记录工作笔记，按日期区间聚合后生成日报、周报、月报，并把结果复制到剪贴板。

- 运行环境：Node.js ≥ 20、系统 Git（`user.name` 可作为无身份配置时的回退）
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
│   │   └── commands/     # git.js / note.js / report.js / identity.js / identity-flow.js
│   ├── domain/
│   │   ├── period.js     # 区间解析与报告标题
│   │   ├── classify.js   # 噪音识别
│   │   ├── diagnostics.js # IDENTITY_* / PROJECT_* 诊断码与分级输出
│   │   └── render.js     # 日报与区间报告拼装
│   └── infra/
│       ├── git.js        # git 命令封装、提交读取、作者身份
│       ├── repo-root.js  # realpath + 仓库根归一
│       └── store.js      # 数据文件读写、归一化、迁移、损坏备份
└── test/                 # node:test 测试与沙箱工具
```

三层职责：

- **CLI 层**（`src/cli`）：解析参数、编排输出、决定退出码。不直接读文件、不拼 git 命令。
- **领域层**（`src/domain`）：纯函数，处理日期区间、噪音分类、文本渲染，不接触 IO。
- **基础设施层**（`src/infra`）：封装 `git` 子进程与数据文件读写，向上返回结构化成功/失败结果。

## 命令总览

共 21 个可见叶子命令（另有一个隐藏别名 `work-report whoami`）：

| 命令 | 作用 |
| --- | --- |
| `work-report git add` | 把当前目录加入追踪列表（必须位于 Git 项目根目录） |
| `work-report git remove` | 把当前目录移出追踪列表 |
| `work-report git list` | 列出追踪的 Git 项目、身份与来源 |
| `work-report git clear` | 清空追踪列表，`-y, --yes` 跳过确认 |
| `work-report note add <内容...>` | 添加工作笔记，多词可不用引号 |
| `work-report note remove <序号>` | 删除笔记，序号与 `note list` 顺序一致（最新在前） |
| `work-report note list` | 列出全部笔记 |
| `work-report report [period]` | 生成日报/周报/月报，默认复制到剪贴板 |
| `work-report identity` | 交互选择要绑定到当前仓库的身份 |
| `work-report identity list` | 列出全部身份 |
| `work-report identity add <name> [email]` | 添加身份；首个身份不会自动设为默认 |
| `work-report identity use <id 或序号>` | 设置默认身份 |
| `work-report identity bind [<id 或序号> ...] [--remove]` | 绑定/解绑当前仓库，多个身份按并集统计 |
| `work-report identity whoami` | 查看当前仓库的身份来源（`work-report whoami` 为隐藏别名） |

### Git 项目追踪

```bash
work-report git add       # 添加当前 Git 项目
work-report git remove    # 移除当前项目
work-report git list      # 查看追踪列表
work-report git clear -y  # 清空列表，-y 跳过确认
```

`git add` 会把子目录归一到仓库根；重复添加会提示「已在追踪列表中」。`git clear` 在非交互环境（stdin 不是 TTY）必须加 `--yes`，否则按用法错误退出。

### 身份管理

```bash
work-report identity add Alice alice@example.com
work-report identity add Bob                     # 无邮箱时按姓名精确匹配
work-report identity list
work-report identity use 1                       # 设为默认身份
work-report identity bind 1 2                    # 当前仓库绑定多个身份
work-report identity bind 2 --remove             # 移除指定绑定
work-report identity bind --remove               # 移除当前仓库全部绑定
work-report identity                             # 无参数进入交互选择
work-report identity whoami
```

- 身份解析优先级：仓库绑定 > 默认身份 > 项目 `git config` > 全部作者。无身份时按全部作者统计，并在报告降级（退出码 4）。
- 有邮箱的身份只按邮箱全等（大小写不敏感）匹配；无邮箱才按姓名全等，并提示 `IDENTITY_NAME_ONLY_MATCH`。
- `identity` 未加参数时走交互流程：无身份、单身份确认、多身份编号选择、已绑定重选、`q`/空回车取消、非法输入最多 3 次；Ctrl+C 返回 130，非 TTY 环境返回 2，取消或失败不写文件。首个身份不会自动设为默认。
- 隐藏别名 `work-report whoami` 与 `work-report identity whoami` 等价。

### 工作笔记

```bash
work-report note add "完成了用户登录模块开发"
work-report note add 修复 登录 超时    # 多词自动以空格拼接
work-report note add -- "- 依赖排查"   # 以 - 开头必须加 --，否则 commander 报 unknown option 并退 1
work-report note list
work-report note remove 1             # 1 是 note list 中的第一行
```

笔记写入时记录 `id`（毫秒时间戳）、`createdAt`（带时区偏移的 ISO 时间）、`date`（本地日期 `YYYY-MM-DD`）、`time`（本地时间）与 `content`。

笔记正文可以是多行：在 shell 中用引号包含换行符即可写入，行内不做 `- ` 剥离或转义。渲染规则如下：

- 首行保持原样，不加缩进。
- 续行缩进到该行正文的起始列：`plain` / `weekly` 取编号宽度，即编号位数 + 2（1–9 项 3 空格、10–99 项 4 空格、100 项及以上 5 空格），`im` 为 2 空格，内置 `daily` / `standup` 模板取前缀宽度（zh 10 空格、en 17 空格）。
- 纯空白行会被清空（不只是不补缩进），行尾空格与制表符原样保留。
- `plain` / `im` / `weekly` 保留空行；模板声明 `{{!@trim lines}}` 时会删除空行。
- `--json` 与模板 `--format json|yaml` 的 `content` 保持原文，不加缩进。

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
| `--view <plain\|im\|weekly>` | 输出视图，默认 `plain`；与区间参数互不影响 |
| `--json` | 输出 `schemaVersion: 1` 的 JSON；隐含 `--stdout` 与 `--no-clipboard`，不能与 `--view` 同用 |
| `--template <name>` | 用指定模板渲染报告；与 `--json`、`--view` 互斥 |
| `--format text\|json\|yaml` | 模板输出格式，默认 `text`；只在 `--template` 下合法，无模板时显式给出退 2 |

无数据时不生成报告、不碰剪贴板，只输出提示与下一步命令；退出码仍为 0（若同时存在降级则为 4）。

#### 报告视图（`--view`）

`report` 支持三种视图，默认 `plain`；视图与区间解耦，例如 `report week` 仍默认使用 `plain`：

| 视图 | 说明 |
| --- | --- |
| `plain` | 与 2.2.0 输出逐字节一致，已冻结。默认日报不带标题，区间报告带标题与 `【YYYY-MM-DD】` 分区 |
| `im` | 全局时间线，按笔记/提交时间升序排列，无编号；笔记行为 `- 内容`，提交行为 `- [项目] 内容（标签）` |
| `weekly` | 按天分段（`MM-DD 周X`），每天从 1 重新编号；首行为区间标题，第二行为摘要 `共 N 天有记录：N 条笔记，N 条提交` |

冻结例外：仅空主题提交会在 `plain` / `im` / `weekly` 中补「（无主题）」占位；非空主题路径逐字节不变，行为由新增的空主题 golden 锁定。

```bash
work-report report week --view im
work-report report week --view weekly --stdout --no-clipboard
```

`--view` 仅接受 `plain` / `im` / `weekly`；其他值在 stderr 提示「不支持的视图」，退出码为 2，stdout 为空。

#### JSON 输出（`--json`）

`--json` 输出 `schemaVersion: 1` 的机器可读对象；stdout 只有 JSON，警告文本走 stderr：

| 字段 | 说明 |
| --- | --- |
| `period` | `kind` / `startDate` / `endDate` / `days`；`endDate: null` 表示不限制日期上界（默认日报） |
| `identity` | 身份配置快照：`defaultIdentityId` / `identities` / `repoBindings` |
| `projects[]` | 项目 `path` / `name`，以及实际生效身份 `identity`（`source` / `ids` / `authors` / `exact`） |
| `days[]` | 按日期升序的 `date` 与 `items`；笔记带 `content`，提交带 `hash` / `project` / `subject` / `tag` / `noise` |
| `stats` | `dayCount` / `noteCount` / `commitCount` / `noiseCount` / `noiseByKind`；`commitCount` 含噪音条目 |
| `warnings[]` | 稳定警告码与参数，如 `CLASSIFY_SKIPPED`、`PROJECT_SKIPPED`、`IDENTITY_*` |
| `degraded` | 是否发生降级；分类探测失败时为 `true`，退出码 4 |

- 噪音条目始终出现在 `days[].items`，用 `noise` 标识（正常条目为 `null`）；`--show-noise` 只影响文本视图，不改变 JSON。
- JSON 下无数据也输出完整对象，不进入文本空态。
- `--json` 隐含 `--stdout` 与 `--no-clipboard`；与 `--view` 互斥，同时出现时 stderr 报错、退出码 2、stdout 为空。
- JSON 不含本地化文案，中英文 locale 下逐字节相同；不包含 `generatedAt`。

```bash
work-report report --json
work-report report week --json
```

#### 模板渲染（`--template` / `--format`）

`--template <name>` 用模板渲染报告；`--format` 决定产物形态，默认 `text`：

```bash
work-report report week --template daily
work-report report week --template daily --format text --stdout
work-report report week --template daily --format json --stdout
work-report report --template standup --format yaml --no-clipboard
```

- `--format text`：执行模板正文，输出渲染文本，复用剪贴板逻辑（`--stdout` 或 `--no-clipboard` 时不复制）。
- `--format json` / `yaml`：**只序列化模板数据，不执行模板正文**；按正文静态引用裁剪字段，除展示字段外字段值零格式化；两者都不写剪贴板。
- 模板分支不进入文本空态、不打印折叠提示；`--show-noise` 只影响模板数据本身。
- 诊断、警告、迁移提示与「已复制」提示一律走 stderr，stdout 只有文档。

模板数据在 `--json` 字段之上追加展示字段；`--format text` 使用全量数据，`--format json|yaml` 只输出正文引用到的字段：

| 字段 | 说明 |
| --- | --- |
| `days[].weekday` | 短星期，随 `--lang` 变化：`周一` / `Mon` |
| `days[].displayDate` | 短日期，随 `--lang` 变化：`12月15日` / `Dec 15` |
| `months[]` | 月 → 日两层：`month`（`YYYY-MM`）、`displayMonth`（`2026年12月` / `December 2026`）与 `days[]`；`months[].days[]` 与 `days[]` 完全同构 |

- 展示字段由内置 `Intl.DateTimeFormat` 按 UTC 生成，只存在于模板数据，不进入 `--json`；非法日期为空串。
- 其余字段与 `--json` 同源同值；`months` 按 `days` 的先后顺序分组，月内保持原有日序。
- `--format json|yaml` 的键集 = 模板正文静态引用路径 + `templateName` / `templateVersion`；未引用字段不输出，数组保长度（对象元素无引用输出 `{}`），不承诺跨模板或跨版本稳定。

`report template` 子命令：

| 子命令 | 用途 | 关键参数 |
| --- | --- | --- |
| `template list` | 列出项目 / 全局 / 内置三层模板，并标注遮蔽来源 | 无 |
| `template show <name>` | 输出模板原文、来源与路径 | 无 |
| `template validate <name>` | 校验模板语法与字段路径 | 无；失败退 6 |
| `template new <name>`（别名 `create`） | 在项目层新建模板骨架 | `--force` 覆盖同名模板 |
| `template add <name> <file>`（别名 `import`） | 把外部文件导入为模板 | `<file>` 源文件；`--force` 覆盖同名 |
| `template edit <name>` | 写草稿并在 `$EDITOR` / `$VISUAL` 中修改，校验通过后安装 | 校验失败保留草稿并退 6；编辑器非零退出视为放弃，草稿保留、退 0 |
| `template remove <name>` | 删除模板；内置模板只读 | `-y, --yes` 跳过确认（非交互环境必须显式给出，`--force` 为其隐藏别名） |
| `template rename <from> <to>` | 重命名模板 | 无 |

模板目录三层，同名时优先级从高到低：

1. 项目层：`<当前目录>/.work-report/templates/<name>.tmpl`
2. 全局层：`<数据目录>/templates/<name>.tmpl`；`WORK_REPORT_DATA_DIR` 可重定向整个数据目录（含模板）
3. 内置层：安装包内 `src/templates/<name>.tmpl`，只读，不可改名或删除

扩展名固定为 `.tmpl`，模板名只允许小写字母、数字与连字符，最长 32 位。

模板语法边界（不提供函数调用、运算符、`../` 与动态键）：

| 语法 | 说明 |
| --- | --- |
| `{{path}}` | 输出白名单字段，如 `{{period.startDate}}`、`{{days[].items[].content}}` |
| `{{#each path}}…{{/each}}` | 遍历数组，内层可直接访问元素字段并回退到外层作用域 |
| `{{#if path}}…{{else}}…{{/if}}` | 按真值选择分支；`else` 可有可无 |
| `{{#i18n "key" name=path}}` | 引用 i18n 文案，自闭合；自然语言必须走 i18n 键，不能硬编码 |
| `{{! 注释 }}` / `{{!@version 1}}` / `{{!@description …}}` | 注释与文件头元数据 |
| `{{!@trim lines}}` | 模板头声明；渲染后删除纯空白行，文末恰一个换行；默认关闭 |

内置 `daily` / `standup` 模板已处理空主题：提交主题为空时分别输出 `项目：（无主题）` 与 `（无主题）`；自定义模板输出由正文决定，`{{subject}}` 仍为空串，不自动兜底。

内置 `daily` / `standup` 的笔记行前缀来自公开键 `report.note.line`，只作用于笔记行，提交行不变；`plain` 视图与 `--json` 输出不带该前缀；模板数据版本仍为 1。多行笔记的续行在上述前缀的正文起始列对齐（zh 10 空格、en 17 空格），完整规则见「工作笔记」。

2.8.0 内置模板启用 trim 后不支持降级到 2.7.0（旧引擎读新模板会因缺键退 6）。

失败一律报错、不退让：模板不存在退 5；静态校验失败退 6；渲染期诊断退 7；模板文件读写与数据层错误同为退 3；`--json` 与 `--template`、`--view` 与 `--template` 互斥，退 2；显式 `--format` 但无 `--template` 也退 2。非交互环境删除模板未加 `--yes` 退 2；`edit` 中编辑器非零退出（含 `:cq`、Ctrl-C 之外的取消）视为放弃：不落盘、原模板不变、草稿保留并提示路径、退 0，真正收到 SIGINT 仍为 130。

`--format json|yaml` 跳过正文静态校验：路径、类型与 i18n 问题只在 stderr 提示，退出码不变；语法与元数据错误仍退 6。`template validate` 与 `--format text` 始终做完整正文校验。

模板 JSON 与 `--json` 的关系：两者同源，但属于两套契约，模板产物随正文变化。

- `--json`：带 `schemaVersion: 1`，字段固定，不含 `templateName` / `templateVersion`。
- 模板 `--format json|yaml`：强制带 `templateName` 与 `templateVersion`，**不含 `schemaVersion`**（正文引用也不输出）；键集由正文静态引用决定，数组保长度，展示字段随 `--lang` 变化。模板正文不可引用两个保留键（静态校验已拦截）。
- 脚本判定：有 `schemaVersion` 按 `--json` 契约解析；有 `templateName` 按模板产物解析；两者都没有或同时出现视为异常。

#### 统计口径

- **按提交者时间（committer date）过滤与分组**，不是作者时间。`git log --since/--until` 作用于 committer date，区间边界按本地时区取整日。
- **周首为周一**，周日归入上一周；`week` 固定 7 天；`month` 为自然月。
- **rebase 会把提交归到新日期**：rebase 重写 committer date，原本在区间内的提交可能移出区间，原本在外的可能移入。
- 每个被追踪项目按身份配置解析作者：仓库绑定 > 默认身份 > 项目 `git config` > 全部作者，不继承执行命令所在目录的身份。无身份时按全部作者统计，并计入降级。
- 有邮箱的身份只按邮箱全等（大小写不敏感）匹配；无邮箱才按姓名全等。多个绑定身份取并集，同一提交只统计一次。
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

号段声明：5–9 归模板相关错误，10–19 预留给核心后续使用。

**通用**

| 退出码 | 含义 | 引入版本 |
| --- | --- | --- |
| 0 | 成功；`report` 无数据也属于成功 | — |
| 1 | 未预期异常（入口统一打印 `❌`）；Commander 自身的未知命令、缺少必填参数、未知选项 | — |
| 2 | 用法错误：非法或不存在的日期、结束早于起始、位置参数与 `--since/--until` 同用、无效动作、`note add` 缺内容、`note remove` 序号越界、`git add` 不在 Git 项目、非交互环境 `git clear` / `report template remove` 未加 `--yes`、非法 `--lang`、`identity add` 名称/邮箱/重复校验失败、`identity use/bind` 身份不存在、非 TTY 环境直接执行 `identity` 或 `identity bind`；`--json`/`--view` 与 `--template` 互斥、显式 `--format` 但无 `--template`、非法 `--format` | — |
| 130 | 身份交互流程被 Ctrl+C 中断 | — |

**数据与降级**

| 退出码 | 含义 | 引入版本 |
| --- | --- | --- |
| 3 | 数据层错误：数据文件损坏（备份成功或失败均返回 3）；数据文件 `schemaVersion` 高于当前支持版本时拒绝写入，`meta.json` 与 `meta.bak.json` 均不改动；模板文件读写、重命名、删除与草稿操作失败同属 3 | — |
| 4 | 降级：追踪项目路径不存在或不是 Git 仓库、无法解析项目 `user.name`、分类探测失败、剪贴板写入失败；已生成的报告仍会输出 | — |

**模板**

| 退出码 | 含义 | 引入版本 |
| --- | --- | --- |
| 5 | 模板不存在（含 `show` / `validate` / `edit` / 渲染指定的模板） | 2.5.0 |
| 6 | 模板静态校验失败：语法、元数据、字段路径、类型、i18n 键与参数，或 `edit` 草稿未通过校验 | 2.5.0 |
| 7 | 模板渲染失败：渲染期诊断，如运行期类型不允许 | 2.5.0 |

`—` 表示 2.4.0 及之前已存在的退出码。

## 数据存储

数据目录按以下优先级确定：

1. 环境变量 `WORK_REPORT_DATA_DIR`：`$WORK_REPORT_DATA_DIR/meta.json`
2. Windows：`%LOCALAPPDATA%\work-report\meta.json`（缺省 `~/AppData/Local`）
3. macOS：`~/Library/Application Support/work-report/meta.json`
4. Linux：`$XDG_DATA_HOME/work-report/meta.json`（缺省 `~/.local/share/work-report/meta.json`）

数据文件在首次运行时按需创建（安装阶段不写文件），每个数据目录包含 `meta.json` 与同目录镜像 `meta.bak.json`，结构为：

```json
{
  "schemaVersion": 3,
  "gitProjects": ["/abs/path/to/repo"],
  "notes": [
    {
      "id": 1766000000000,
      "createdAt": "2026-12-17T19:30:00.000+08:00",
      "date": "2026-12-17",
      "time": "19:30:00",
      "content": "梳理测试范围"
    }
  ],
  "identities": [
    {
      "id": "id_abcd1234",
      "name": "Alice",
      "email": "alice@example.com",
      "label": "",
      "createdAt": "2026-12-17T19:30:00.000+08:00"
    }
  ],
  "defaultIdentityId": "id_abcd1234",
  "repoBindings": {
    "/abs/path/to/repo": ["id_abcd1234"]
  }
}
```

- **写入**：`saveData` 先写 `meta.json`，成功后再把同一份完整对象写入 `meta.bak.json`；均为同目录临时文件 + rename，权限 `0600`。读取命令不写、不更新镜像。
- **镜像恢复**：读取时仅在 `meta.json` 中某身份字段完全缺失、且 `meta.bak.json` 为 v3 且该字段有值时，才逐字段在内存恢复 `identities` / `defaultIdentityId` / `repoBindings` 并输出 `IDENTITY_RESTORED_FROM_MIRROR`；`notes` 与 `gitProjects` 始终以 `meta.json` 为准，显式 `identities: []` 不会从镜像复活。镜像损坏时静默忽略（`WORK_REPORT_DEBUG=1` 时输出一行）。
- **身份与镜像**：身份配置（`identities`、`defaultIdentityId`、`repoBindings`）保存在 `meta.json` 中，会随用户自行同步的 `meta.json` 一起迁移；`meta.bak.json` 只是本机写后兜底，不应作为跨机配置来源。
- **路径归一**：读取 `gitProjects` 时按仓库根归一（`realpath` + `git rev-parse --show-toplevel`），子目录与根只保留一条；只在内存归一，下一次写操作自然落盘。路径不存在或不是 Git 仓库时保留原样。
- **迁移**：新位置的数据文件不存在、且存在旧版 `.data/meta.json` 时，首次读取会归一化为 v3 后写入新位置并同时写镜像，旧文件只读不写不删。旧文件解析失败会告警，并以空 v3 启动。可用 `WORK_REPORT_LEGACY_FILE` 覆盖旧文件路径（便于迁移副本）。
- **升级前备份**：从 2.1.0 或更早版本升级前，建议先备份安装目录下的 `.data/meta.json`；升级后首次读取会迁移并保留原文件，但手工备份可避免误操作导致的数据丢失。
- **损坏**：JSON 解析失败或顶层不是对象时，把文件重命名为 `meta.json.corrupt-<时间戳>`，在 stderr 提示后以退出码 3 结束；不会自动重建，需要人工确认。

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
npm test                 # node --test，当前 325 条
npm run work-report -- --help
```

测试使用临时目录复刻 CLI，并通过 `WORK_REPORT_DATA_DIR` 注入沙箱数据目录，不会写入仓库自身的 `.data`；剪贴板在无图形环境下以空实现替换。

## 已知限制

- 只统计 Git 提交与手动笔记，不读取 PR、Issue、IM 等外部记录。
- 作者过滤按身份配置执行；多个绑定身份按并集统计，但同一项目内无法按提交拆分到不同身份。
- 日期归类使用本地时区，跨时区团队的提交可能落在不同日期。
- 噪音识别是启发式推断，对冲突取一边、squash/rebase 场景保持保守（保留原提交）。
- 无服务端与云端同步，多机使用需要自行同步数据文件。
- 浅克隆工作区不得直接推送：按推送协议需先补全历史（`git fetch --unshallow`，或 `--deepen` 到足够深度）再推送；不补全时改走 bundle 或人工路径。
