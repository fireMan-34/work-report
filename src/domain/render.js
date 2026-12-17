const { NEXT_LINE } = require("../../constants");

// 拼接日报正文：先当日笔记，再当日 Git 提交
function renderReport({ todayNotes, dayWorks }) {
  let report = ``;
  report += `${todayNotes.map((n, i) => `${i + 1}. ${n.content}`).join(NEXT_LINE) || ""}${todayNotes.length > 0 ? NEXT_LINE : ""}`;
  report += `${dayWorks.length > 0 ? dayWorks.map((n, i) => `${todayNotes.length + i + 1}. ${n}`).join(NEXT_LINE) : ""}${NEXT_LINE}`;
  return report;
}

exports.renderReport = renderReport;
