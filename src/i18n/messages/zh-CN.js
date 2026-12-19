// 中文文案为 2.0.0 现网字符串的逐字副本，改动前请先确认对应测试
module.exports = {
  "cli.description": "全局工作记录工具：Git追踪+工作笔记+日报生成",
  "cli.option.lang": "输出语言：zh-CN / en（默认 zh-CN，也可用 WORK_REPORT_LANG）",
  "cli.helpDaily":
    "\n日常路径：\n" +
    '  1. 记录笔记：work-report note add "今日工作"\n' +
    "  2. 追踪项目：work-report git add\n" +
    "  3. 生成日报：work-report report\n" +
    "\n示例：\n" +
    "  $ work-report identity add Alice alice@example.com\n" +
    "  $ work-report identity bind 1\n" +
    "  $ work-report whoami\n",

  "common.errorPrefix": "❌ {message}",
  "common.error.unsupportedLocale": "❌ 不支持的语言：{value}（可选：zh-CN / en）",

  "git.argument.action": "动作：add(添加追踪) / remove(移除追踪) / list(列出) / clear(清空)",
  "git.description": "追踪当前路径的Git项目 | 移除追踪",
  "git.option.yes": "清空追踪列表时跳过确认",
  "git.confirmClear": "确认清空 Git 项目追踪列表？(y/N) ",
  "git.error.notRepo": "❌ 当前目录不是Git项目！",
  "git.alreadyTracked": "⚠️  当前项目已在追踪列表中",
  "git.added": "✅ 成功追踪Git项目：",
  "git.notTracked": "⚠️  当前项目未被追踪",
  "git.removed": "✅ 已移除Git项目追踪：",
  "git.listTitle": "Git项目追踪列表：",
  "git.list.columns": "路径 | 身份 | 来源",
  "git.list.identityNone": "未配置",
  "git.list.source.binding": "仓库绑定",
  "git.list.source.default": "默认身份",
  "git.list.source.config": "项目配置",
  "git.list.source.all": "全部作者",
  "git.list.source.none": "未配置",
  "git.error.needYes": "❌ 非交互环境清空追踪列表需要加 --yes 确认",
  "git.clearCancelled": "⚠️  已取消清空追踪列表",
  "git.cleared": "✅ 已清空Git项目追踪列表",
  "git.error.invalidAction": "❌ 无效动作！仅支持 add / remove /list",

  "note.argument.action": "动作：add(添加) / remove(删除) / list(列出)",
  "note.argument.content": "工作内容（add 时必填，可多词）",
  "note.description": '记录工作笔记：add "内容" | remove 序号 | list',
  "note.error.requireContent": '❌ 请输入工作内容：work-report note add "今日工作"',
  "note.added": "✅ 笔记添加成功！",
  "note.error.invalidIndex": "❌ 无效序号！先用 work-report note list 查看",
  "note.removed": "✅ 删除笔记：{content}（{date} {time}）",
  "note.empty": "📝 暂无工作笔记",
  "note.listTitle": "📝 所有工作笔记：",
  "note.error.invalidAction": "❌ 无效动作！支持 add / remove / list",

  "identity.description": "管理身份：list / add / use / bind / whoami（无参数进入交互绑定）",
  "identity.list.description": "列出全部身份",
  "identity.list.empty": "📝 暂无身份",
  "identity.listTitle": "身份列表：",
  "identity.list.item": "{index}. {identity}（{id}）{marker}",
  "identity.list.defaultMark": "（默认）",
  "identity.add.description": "添加身份；首个身份不会自动设为默认",
  "identity.add.argument.name": "身份名称",
  "identity.add.argument.email": "邮箱（可选，用于精确匹配）",
  "identity.add.added": "✅ 已添加身份 {identity}（{id}）",
  "identity.add.error.nameRequired": "❌ 请输入身份名称",
  "identity.add.error.emailInvalid": "❌ 邮箱格式非法：{email}",
  "identity.add.error.duplicate": "❌ 身份已存在：{identity}",
  "identity.use.description": "把指定身份设为默认身份",
  "identity.use.argument.target": "身份 id 或 list 中的序号",
  "identity.use.used": "✅ 默认身份已设为 {identity}",
  "identity.use.error.notFound": "❌ 身份不存在：{target}",
  "identity.bind.description": "绑定当前仓库到身份；无参数进入交互选择",
  "identity.bind.argument.targets": "身份 id 或序号，可多个",
  "identity.bind.option.remove": "移除当前仓库的绑定",
  "identity.bind.bound": "✅ 已将当前仓库绑定到：{identities}",
  "identity.bind.removed": "✅ 已移除当前仓库绑定：{identities}",
  "identity.bind.removedAll": "✅ 已移除当前仓库的全部绑定",
  "identity.bind.error.notFound": "❌ 身份不存在：{target}",
  "identity.whoami.description": "查看当前仓库的身份来源",
  "identity.whoami.source": "身份来源：{source}",
  "identity.whoami.authors": "作者：{authors}",
  "identity.whoami.ids": "身份 ID：{ids}",
  "identity.whoami.none": "作者：未配置",
  "identity.whoami.all": "作者：全部作者",
  "identity.flow.nonTTY": "❌ 非交互环境请使用 work-report identity bind <id|序号>",
  "identity.flow.noIdentities": "⚠️  暂无身份，请先执行 work-report identity add <name> [email]",
  "identity.flow.currentBinding": "当前仓库已绑定：{identity}",
  "identity.flow.confirmSingle": "确认将 {identity} 绑定到当前仓库？(y/N) ",
  "identity.flow.choose": "请选择要绑定的身份序号（q 取消）：",
  "identity.flow.bound": "✅ 已将 {identity} 绑定到当前仓库",
  "identity.flow.cancelled": "⚠️  已取消",
  "identity.flow.invalid": "❌ 无效输入，请重试（剩余 {remaining} 次）",
  "identity.flow.tooManyAttempts": "❌ 输入错误次数过多，已取消",
  "identity.flow.interrupted": "⚠️  已中断",

  "report.argument.period": "日报/周报/月报区间：{usage}，缺省为今日",
  "report.description": "生成工作日报/周报/月报，并复制到剪贴板",
  "report.option.since": "区间起始日期（YYYY-MM-DD），与位置参数互斥",
  "report.option.until": "区间结束日期（YYYY-MM-DD），与位置参数互斥",
  "report.option.noClipboard": "只输出日报，不复制到剪贴板",
  "report.option.stdout": "只输出纯文本日报，不复制、不加分隔线",
  "report.option.showNoise": "展示被折叠的噪音项（空提交/冗余合并/重复/自动快照）",
  "report.option.noClassify": "关闭噪音识别，回退为原始提交列表",
  "report.option.view": "输出视图：plain / im / weekly（默认 plain）",
  "report.option.json": "输出 schemaVersion 1 的 JSON（隐含 --stdout 与 --no-clipboard，不能与 --view 同用）",
  "report.option.template": "用指定模板渲染报告（不能与 --json、--view 同用）",
  "report.option.format": "模板输出格式：text / json / yaml（默认 text）",
  "report.helpExamples":
    "\n示例：\n" +
    "  $ work-report report                          今日日报（默认）\n" +
    "  $ work-report report yesterday                昨日日报\n" +
    "  $ work-report report week                     本周周报\n" +
    "  $ work-report report month                    本月月报\n" +
    "  $ work-report report 2026-12-15               指定日期\n" +
    "  $ work-report report 2026-12-01..2026-12-07   指定区间\n" +
    "  $ work-report report --since 2026-12-01 --until 2026-12-07\n" +
    "  $ work-report report week --no-clipboard      只输出，不复制到剪贴板\n" +
    "  $ work-report report week --show-noise        连同空提交/冗余合并/重复/自动快照一起看\n" +
    "  $ work-report report week --no-classify       关闭噪音识别，回退原始提交列表\n" +
    "\n" +
    "注意：按提交者时间过滤，rebase 会把提交归到新日期。\n" +
    "噪音识别为启发式推断：冲突整段取一边与干净合并无法区分，squash/rebase 无可靠信号，\n" +
    "这两类默认保留；自动快照名单见 src/domain/classify.js 的 DEFAULT_SNAPSHOT_RULES。\n",
  "report.clipboardTimeout": "剪贴板写入超时",
  "report.classifySkipped": "本项目未做噪音识别，按原始提交输出：{path}（{reason}）",
  "report.identityFailed": "无法解析项目身份，已按全部作者统计：{path}（{reason}）",
  "report.projectSkipped": "跳过项目：{path}（{reason}）",
  "report.foldedHint": {
    other: "已折叠 {count} 条噪音：{summary}（用 work-report report --show-noise 查看）",
  },
  "report.subject.empty": "（无主题）",
  "report.note.line": "非代码工作内容：{content}",
  "report.emptyToday": "今日暂无工作记录",
  "report.emptyRange": "{range} 暂无工作记录",
  "report.emptyNextStep":
    '下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目',
  "report.copied": "✅ 日报已复制到剪贴板！直接粘贴使用",
  "report.error.copyFailed": "复制到剪贴板失败：{message}",
  "report.error.copyFailedHint":
    "可重试，或用 work-report report --no-clipboard 直接复制终端输出",
  "report.error.unsupportedPeriod": "支持的区间：{usage}",
  "report.error.invalidView": "❌ 不支持的视图：{value}（可选：plain / im / weekly）",
  "report.error.jsonViewConflict": "❌ --json 不能与 --view 同时使用",
  "report.error.jsonTemplateConflict": "❌ --json 不能与 --template 同时使用",
  "report.error.viewTemplateConflict": "❌ --view 不能与 --template 同时使用",
  "report.error.formatNeedsTemplate": "❌ --format 只能与 --template 一起使用",
  "report.error.invalidFormat": "❌ 不支持的模板格式：{value}（可选：text / json / yaml）",
  "report.im.title.day": "{date} 工作日报",
  "report.im.title.range": "{start} ~ {end} 工作记录",
  "report.weekly.summary": "共 {days} {daysUnit}有记录：{notes} {notesUnit}，{commits} {commitsUnit}",
  "report.weekly.daysUnit": { one: "天", other: "天" },
  "report.weekly.notesUnit": { one: "条笔记", other: "条笔记" },
  "report.weekly.commitsUnit": { one: "条提交", other: "条提交" },
  "report.weekday.1": "周一",
  "report.weekday.2": "周二",
  "report.weekday.3": "周三",
  "report.weekday.4": "周四",
  "report.weekday.5": "周五",
  "report.weekday.6": "周六",
  "report.weekday.7": "周日",

  "template.description": "管理模板：列出、查看、校验、新建、导入、改名、删除与编辑",
  "template.helpExamples":
    "\n示例：\n" +
    "  $ work-report report template list\n" +
    "  $ work-report report template show daily\n" +
    "  $ work-report report template validate daily\n" +
    "  $ work-report report template new my-daily\n" +
    "  $ work-report report template add my-daily ./my-daily.tmpl --force\n" +
    "  $ work-report report template remove my-daily --yes\n" +
    "  $ work-report report template edit my-daily\n",
  "template.argument.name": "模板名（小写字母、数字与连字符，最长 32）",
  "template.argument.target": "新模板名",
  "template.argument.file": "要导入的模板文件路径",
  "template.option.force": "覆盖同名模板",
  "template.option.yes": "跳过删除确认（非交互环境必须显式给出）",
  "template.option.forceRemove": "--yes 的隐藏别名，兼容已有脚本",
  "template.list.description": "列出项目、全局与内置三层模板",
  "template.list.title": "模板列表：",
  "template.list.empty": "暂无模板",
  "template.list.item": "  {name}（{source}）",
  "template.list.shadowed": "（被 {source} 遮蔽）",
  "template.show.description": "输出模板原文",
  "template.show.header": "# {name}（{source}）：{path}",
  "template.validate.description": "校验模板语法与字段路径",
  "template.validate.diagnostic": "第 {line} 行第 {column} 列：{message}",
  "template.validate.failed": "❌ 模板校验失败：{name}（{count} 处问题）",
  "template.validate.ok": "✅ 模板校验通过：{name}（each {each} / if {if} / i18n {i18n}）",
  "template.create.description": "在项目层新建模板骨架",
  "template.create.created": "✅ 已创建模板：{name}（{path}）",
  "template.import.description": "把外部文件导入为模板",
  "template.import.imported": "✅ 已导入模板：{name}（{path}）",
  "template.rename.description": "重命名模板",
  "template.rename.renamed": "✅ 已重命名模板：{from} → {to}",
  "template.remove.description": "删除模板；非交互环境需 --yes，内置模板只读",
  "template.remove.removed": "✅ 已删除模板：{name}",
  "template.remove.confirm": "确认删除模板 {name}？(y/N) ",
  "template.remove.confirmRequired": "❌ 非交互环境删除模板需要 --yes",
  "template.remove.cancelled": "⚠️  已取消删除",
  "template.edit.description": "在编辑器中修改模板，校验通过后安装",
  "template.edit.draft": "草稿：{path}",
  "template.edit.readFailed": "读取草稿失败",
  "template.edit.invalid": "❌ 草稿未通过校验，已保留：{path}",
  "template.edit.notSaved": "⚠️  编辑器未保存退出，模板未改动；草稿保留：{path}",
  "template.edit.installed": "✅ 已安装模板：{name}",
  "template.render.invalid": "模板未通过校验：{name}（{count} 处问题）",
  "template.render.failed": "模板渲染失败：{name}",

  "period.error.invalidDate": "无效日期：{value}（应为 YYYY-MM-DD）",
  "period.error.dateNotExist": "无效日期：{value}（该日期不存在）",
  "period.error.emptyDate": "(空)",
  "period.error.endBeforeStart": "结束日期早于起始日期：{range}",
  "period.error.invalidRange": "无效日期区间：{raw}（示例：2026-12-01..2026-12-07）",
  "period.error.mutuallyExclusive": "位置参数 period 与 --since/--until 不能同时使用",
  "period.title.day": "{date} 工作日报",
  "period.title.week": "{range} 工作周报",
  "period.title.month": "{range} 工作月报",
  "period.title.range": "{range} 工作报告",

  "classify.noise.empty": "空提交",
  "classify.noise.redundantMerge": "冗余合并",
  "classify.noise.duplicate": "重复提交",
  "classify.noise.snapshot": "自动快照",
  "classify.merge": "合并",
  "classify.mergeConflict": "可能含冲突解决的合并",
  "classify.foldedItem": "{label} {count}",
  "classify.foldedSeparator": "、",

  "render.sectionDate": "【{date}】",

  "infra.git.error.unknown": "未知错误",
  "infra.git.error.missing": "未找到 git 可执行文件",
  "infra.git.error.timeout": "git 命令执行超时",
  "infra.git.error.failed": "git 命令执行失败",
  "infra.git.error.pathMissing": "路径不存在：{path}",
  "infra.git.error.noUserName": "未配置 user.name",
  "infra.git.error.bufferOverflow": "git 输出超过缓冲上限",
  "infra.git.error.exitCode": "git {args} 退出码 {code}",
  "infra.git.skippedCandidates": {
    other: "候选提交 {count} 条超过 {limit} 条上限",
  },

  "infra.store.skipped": {
    other: "⚠️  已跳过 {count} 条无法解析的数据",
  },
  "infra.store.error.backupFailed": "⚠️  数据文件损坏且备份失败：{file}（{message}）",
  "infra.store.error.schemaTooNew":
    "数据文件版本 {version} 高于当前支持的 {supported}，已拒绝写入（请升级 work-report）",
  "infra.store.corruptBackedUp": "⚠️  数据文件损坏，已备份为 {backup}",
  "infra.store.migrated": "已迁移旧数据到 {file}（原文件保留：{legacy}）",
  "infra.store.legacyUnreadable": "⚠️  旧数据文件无法解析，已忽略并继续：{legacy}（{message}）",
  "infra.store.legacyNotObject": "内容不是 JSON 对象",
  "infra.store.identityDefaultDropped": "⚠️  默认身份不存在，已重置为 null：{id}",
  "infra.store.identityRestored":
    "⚠️  IDENTITY_RESTORED_FROM_MIRROR：已从 meta.bak.json 恢复身份字段 {fields}",
  "infra.store.backupIgnored": "meta.bak.json 已忽略：{file}（{message}）",

  "diagnostics.IDENTITY_ALL_AUTHORS": "IDENTITY_ALL_AUTHORS：未配置身份，已按全部作者统计：{path}",
  "diagnostics.IDENTITY_NAME_ONLY_MATCH":
    "IDENTITY_NAME_ONLY_MATCH：身份 {name} 无邮箱，仅按姓名精确匹配",
  "diagnostics.IDENTITY_REGEX_FALLBACK":
    "IDENTITY_REGEX_FALLBACK：作者标识含无法安全构造的字符，已放弃 --author 预过滤：{value}",
  "diagnostics.IDENTITY_RESTORED_FROM_MIRROR":
    "IDENTITY_RESTORED_FROM_MIRROR：已从 meta.bak.json 恢复身份字段：{fields}",
  "diagnostics.PROJECT_PATH_MISSING": "PROJECT_PATH_MISSING：路径不存在：{path}",
  "diagnostics.PROJECT_NOT_REPO": "PROJECT_NOT_REPO：不是 Git 仓库：{path}",
  "diagnostics.PROJECT_SKIPPED": "PROJECT_SKIPPED：项目不可用：{path}",

  "template.diag.UNCLOSED_BLOCK": "块 {{#{name}}} 未闭合，应以 {{/{name}}} 闭合",
  "template.diag.MISMATCHED_CLOSE":
    "闭合标签 {{/{name}}} 与栈顶开标签 {{/{openName}}} 不匹配（开标签在第 {openLine} 行第 {openColumn} 列）",
  "template.diag.MISMATCHED_CLOSE_ORPHAN": "闭合标签 {{/{name}}} 没有对应的开标签",
  "template.diag.UNEXPECTED_ELSE": "意外的 {{else}}：当前不在 if 块内，或该 if 已有 else",
  "template.diag.UNKNOWN_BLOCK": "未知块：{{#{name}}}",
  "template.diag.BAD_CLOSE": "无法识别的闭合标签：{text}",
  "template.diag.BAD_PATH": "非法路径：{path}",
  "template.diag.UNKNOWN_PATH": "未知路径：{path}",
  "template.diag.UNKNOWN_PATH_HINT": "未知路径：{path}（是否想写 {suggestion}）",
  "template.diag.RESERVED_PATH": "路径使用了保留键：{path}",
  "template.diag.OPEN_MAP": "动态键映射不能下钻：{path}",
  "template.diag.TYPE_ERROR": "路径 {path} 的类型不支持此处用法（需要 {expected}）",
  "template.diag.I18N_KEY_MISSING": "i18n 文案键不存在：{key}",
  "template.diag.I18N_ARG_TYPE": "i18n 参数 {name} 必须是标量路径",
  "template.diag.TOO_DEEP": "嵌套深度超过 {max} 层",
  "template.diag.BAD_METADATA": "模板元数据 version 非法：{value}",
  "template.diag.BAD_TRIM": "模板元数据 trim 非法：{value}（仅支持 lines）",
};
