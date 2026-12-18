// 报告模型：只承载采集事实与顺序，不生成任何本地化文本
const { formatDateKey } = require("./period");

function isWithin(date, period, upperBound) {
  if (date < period.startDate) return false;
  if (!upperBound) return true;
  return date <= upperBound;
}

// 无法解析的提交时间保持旧行为：直接跳过
function commitDateKey(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatDateKey(date);
}

function compareDate(a, b) {
  if (a.date === b.date) return 0;
  return a.date < b.date ? -1 : 1;
}

// facts 为采集结果：period / notes / projects / folded / warnings / degraded
// endDate 为 null 表示不设提交上界（默认日报沿用旧行为）；
// notesEndDate 只约束笔记，默认日报仍只统计当日笔记
// order 按采集顺序全局自增；days 仅保留有记录的日期并按日期升序
function buildReportModel(facts = {}) {
  const period = facts.period || {};
  const notes = Array.isArray(facts.notes) ? facts.notes : [];
  const projects = Array.isArray(facts.projects) ? facts.projects : [];
  const folded = Array.isArray(facts.folded) ? facts.folded : [];

  let order = 0;
  const dayMap = new Map();

  function dayOf(date) {
    if (!dayMap.has(date)) {
      dayMap.set(date, { date, notes: [], commits: [] });
    }
    return dayMap.get(date);
  }

  const notesEnd = period.notesEndDate || period.endDate;
  for (const note of notes) {
    if (!note || !note.date || !isWithin(note.date, period, notesEnd)) continue;
    order += 1;
    dayOf(note.date).notes.push({ order, content: note.content });
  }

  for (const project of projects) {
    const name = (project && project.name) || "";
    const commits = Array.isArray(project && project.commits) ? project.commits : [];
    for (const commit of commits) {
      if (!commit) continue;
      const date = commitDateKey(commit.committerDate);
      if (!date || !isWithin(date, period, period.endDate)) continue;
      order += 1;
      dayOf(date).commits.push({
        order,
        title: `${name}：${commit.subject}`,
        tag: commit.tag || "",
        noiseKind: commit.noiseKind || null,
      });
    }
  }

  const days = [...dayMap.values()].sort(compareDate);
  const noteCount = days.reduce((sum, day) => sum + day.notes.length, 0);
  const commitCount = days.reduce((sum, day) => sum + day.commits.length, 0);

  const foldedByKind = [];
  const kindIndex = new Map();
  for (const item of folded) {
    const kind = item && item.kind;
    if (!kind) continue;
    if (!kindIndex.has(kind)) {
      kindIndex.set(kind, foldedByKind.length);
      foldedByKind.push({ kind, count: 0 });
    }
    foldedByKind[kindIndex.get(kind)].count += 1;
  }
  const foldedCount = foldedByKind.reduce((sum, item) => sum + item.count, 0);

  return {
    period: {
      kind: period.kind,
      startDate: period.startDate,
      endDate: period.endDate,
      days: period.days,
    },
    days,
    stats: {
      noteCount,
      commitCount,
      dayCount: days.length,
      foldedCount,
      foldedByKind,
    },
    warnings: (Array.isArray(facts.warnings) ? facts.warnings : []).map((warning) => ({
      code: warning && warning.code,
      params: { ...((warning && warning.params) || {}) },
    })),
    degraded: Boolean(facts.degraded),
  };
}

exports.buildReportModel = buildReportModel;
