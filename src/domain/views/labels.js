// 视图层唯一的 t() 出口：模型只存 tag / kind 编码，文案在这里解析
const { t } = require("../../i18n");

const TAG_KEYS = {
  merge: "classify.merge",
  "merge-conflict": "classify.mergeConflict",
};

const NOISE_KEYS = {
  empty: "classify.noise.empty",
  "redundant-merge": "classify.noise.redundantMerge",
  duplicate: "classify.noise.duplicate",
  snapshot: "classify.noise.snapshot",
};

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

exports.foldedHint = foldedHint;
exports.foldedSummary = foldedSummary;
exports.noiseLabel = noiseLabel;
exports.tagLabel = tagLabel;
