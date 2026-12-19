// 视图层唯一的 t() 出口：模型只存 tag / kind 编码，文案在这里解析
const { NOISE_KEYS, TAG_KEYS } = require("../classify");
const { t } = require("../../i18n");

function tagLabel(tag) {
  const key = TAG_KEYS[tag];
  return key ? t(key) : "";
}

function noiseLabel(kind) {
  const key = NOISE_KEYS[kind];
  return key ? t(key) : "";
}

// 与 classify.summarizeFolded 的文本保持一致，但输入改为未本地化的 kind 计数
function foldedSummary(foldedByKind) {
  return foldedByKind
    .map((item) => t("classify.foldedItem", { label: noiseLabel(item.kind), count: item.count }))
    .join(t("classify.foldedSeparator"));
}

function foldedHint(count, summary) {
  return t("report.foldedHint", { count, summary });
}

function commitSuffix(commit) {
  if (commit.tag) return `（${tagLabel(commit.tag)}）`;
  if (commit.noiseKind) return `（${noiseLabel(commit.noiseKind)}）`;
  return "";
}

// 空主题提交补占位；标签或噪音已能说明来源时不再叠加
function subjectPlaceholder(commit) {
  if (commit.subject !== "" || commit.tag || commit.noiseKind) return "";
  return t("report.subject.empty");
}

function imDayTitle(dateKey) {
  return t("report.im.title.day", { date: dateKey.slice(5) });
}

function imRangeTitle(startKey, endKey) {
  return t("report.im.title.range", { start: startKey.slice(5), end: endKey.slice(5) });
}

function weeklySummary({ days, notes, commits }) {
  return t("report.weekly.summary", {
    days,
    notes,
    commits,
    daysUnit: t("report.weekly.daysUnit", { count: days }),
    notesUnit: t("report.weekly.notesUnit", { count: notes }),
    commitsUnit: t("report.weekly.commitsUnit", { count: commits }),
  });
}

// 1=周一 … 7=周日，用 UTC 计算避免本地时区把日期挤到前一天
function weekdayLabel(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return t(`report.weekday.${weekday === 0 ? 7 : weekday}`);
}

exports.commitSuffix = commitSuffix;
exports.foldedHint = foldedHint;
exports.foldedSummary = foldedSummary;
exports.imDayTitle = imDayTitle;
exports.imRangeTitle = imRangeTitle;
exports.noiseLabel = noiseLabel;
exports.subjectPlaceholder = subjectPlaceholder;
exports.tagLabel = tagLabel;
exports.weekdayLabel = weekdayLabel;
exports.weeklySummary = weeklySummary;
