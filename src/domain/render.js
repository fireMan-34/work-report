const { NEXT_LINE } = require("../../constants");
const { t } = require("../i18n");

// 拼接日报正文：先当日笔记，再当日 Git 提交
function renderReport({ todayNotes, dayWorks }) {
  let report = ``;
  report += `${todayNotes.map((n, i) => `${i + 1}. ${n.content}`).join(NEXT_LINE) || ""}${todayNotes.length > 0 ? NEXT_LINE : ""}`;
  report += `${dayWorks.length > 0 ? dayWorks.map((n, i) => `${todayNotes.length + i + 1}. ${n}`).join(NEXT_LINE) : ""}${NEXT_LINE}`;
  return report;
}

// 拼接区间报告：标题 + 按日期分组的笔记与提交，空日期不输出
function renderRangeReport({ title, groups }) {
  const lines = [title];
  for (const group of groups) {
    const items = [...group.notes.map((n) => n.content), ...group.works];
    if (items.length === 0) continue;
    lines.push(t("render.sectionDate", { date: group.date }));
    items.forEach((item, i) => {
      lines.push(`${i + 1}. ${item}`);
    });
  }
  return `${lines.join(NEXT_LINE)}${NEXT_LINE}`;
}

exports.renderReport = renderReport;
exports.renderRangeReport = renderRangeReport;
