// 视图注册表：CLI 只关心视图名，空态/包装/折叠提示/剪贴板编排保持共用
const { renderRangeReport, renderReport } = require("../render");
const { renderIm } = require("./im");
const { buildFoldedHint, toDailyReportInput, toRangeReportInput } = require("./plain");
const { renderWeekly } = require("./weekly");

const VIEW_NAMES = ["plain", "im", "weekly"];
const DEFAULT_VIEW = "plain";

function isSupportedView(name) {
  return VIEW_NAMES.includes(name);
}

function renderView(name, { model, title, isDefault }) {
  if (name === "im") return renderIm(model);
  if (name === "weekly") return renderWeekly({ model, title });
  if (isDefault) return renderReport(toDailyReportInput(model));
  return renderRangeReport(toRangeReportInput(model, title));
}

exports.DEFAULT_VIEW = DEFAULT_VIEW;
exports.VIEW_NAMES = VIEW_NAMES;
exports.buildFoldedHint = buildFoldedHint;
exports.isSupportedView = isSupportedView;
exports.renderView = renderView;
