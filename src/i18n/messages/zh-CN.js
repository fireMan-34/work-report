// 中文文案为 2.0.0 现网字符串的逐字副本，改动前请先确认对应测试
module.exports = {
  "cli.description": "全局工作记录工具：Git追踪+工作笔记+日报生成",
  "cli.option.lang": "输出语言：zh-CN / en（默认 zh-CN，也可用 WORK_REPORT_LANG）",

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

  "report.argument.period": "日报/周报/月报区间：{usage}，缺省为今日",
  "report.description": "生成工作日报/周报/月报，并复制到剪贴板",
  "report.option.since": "区间起始日期（YYYY-MM-DD），与位置参数互斥",
  "report.option.until": "区间结束日期（YYYY-MM-DD），与位置参数互斥",
  "report.option.noClipboard": "只输出日报，不复制到剪贴板",
  "report.option.stdout": "只输出纯文本日报，不复制、不加分隔线",
  "report.option.showNoise": "展示被折叠的噪音项（空提交/冗余合并/重复/自动快照）",
  "report.option.noClassify": "关闭噪音识别，回退为原始提交列表",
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
  "report.emptyToday": "今日暂无工作记录",
  "report.emptyRange": "{range} 暂无工作记录",
  "report.emptyNextStep":
    '下一步：work-report note add "今日工作"，或用 work-report git add 追踪项目',
  "report.copied": "✅ 日报已复制到剪贴板！直接粘贴使用",
  "report.error.copyFailed": "复制到剪贴板失败：{message}",
  "report.error.copyFailedHint":
    "可重试，或用 work-report report --no-clipboard 直接复制终端输出",
  "report.error.unsupportedPeriod": "支持的区间：{usage}",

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
};
