// plain 视图：把模型直接投影成 render.js 的入参，不排序、不重排采集顺序
const {
  foldedHint,
  foldedSummary,
  noiseLabel,
  subjectPlaceholder,
  tagLabel,
} = require("./labels");

function commitSuffix(commit) {
  if (commit.tag) return `（${tagLabel(commit.tag)}）`;
  if (commit.noiseKind) return `（${noiseLabel(commit.noiseKind)}）`;
  return "";
}

function commitText(commit) {
  return `${commit.title}${subjectPlaceholder(commit)}${commitSuffix(commit)}`;
}

function findDay(model, date) {
  return model.days.find((day) => day.date === date);
}

// 默认日报沿用旧顺序：按采集顺序（order）输出全部提交，而不是按日期分组
function orderedCommits(model) {
  const commits = [];
  for (const day of model.days) {
    for (const commit of day.commits) {
      commits[commit.order - 1] = commit;
    }
  }
  return commits.filter(Boolean);
}

function toDailyReportInput(model) {
  const day = findDay(model, model.period.startDate);
  return {
    todayNotes: day ? day.notes : [],
    dayWorks: orderedCommits(model).map(commitText),
  };
}

// title 由 period.js 在模型外生成，避免把本地化字符串放进模型
function toRangeReportInput(model, title) {
  return {
    title,
    groups: model.days.map((day) => ({
      date: day.date,
      notes: day.notes,
      works: day.commits.map(commitText),
    })),
  };
}

function buildFoldedHint(model) {
  const summary = foldedSummary(model.stats.foldedByKind);
  return foldedHint(model.stats.foldedCount, summary);
}

exports.buildFoldedHint = buildFoldedHint;
exports.toDailyReportInput = toDailyReportInput;
exports.toRangeReportInput = toRangeReportInput;
