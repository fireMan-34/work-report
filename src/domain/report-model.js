// 报告模型：只承载采集事实与顺序，不生成任何本地化文本
const { formatDateKey } = require("./period");

function isWithin(date, period, upperBound) {
  if (date < period.startDate) return false;
  if (!upperBound) return true;
  return date <= upperBound;
}

// 无法解析的提交时间保持旧行为：直接跳过
function parseCommitDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return { key: formatDateKey(date), at: date.getTime() };
}

function noteTime(value) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

// 缺 createdAt 的笔记用当天 00:00 参与时间线排序，但不改变 JSON 的 at
function localDateStart(dateKey) {
  const parts = String(dateKey).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  if (
    date.getFullYear() !== parts[0] ||
    date.getMonth() !== parts[1] - 1 ||
    date.getDate() !== parts[2]
  ) {
    return 0;
  }
  return date.getTime();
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
  // 文本视图用的扁平时间线，保持采集顺序，at 为毫秒时间戳
  const events = [];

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
    const at = noteTime(note.createdAt);
    dayOf(note.date).notes.push({ order, content: note.content });
    events.push({
      kind: "note",
      order,
      date: note.date,
      at,
      timelineAt: at === 0 ? localDateStart(note.date) : at,
      content: note.content,
    });
  }

  for (const project of projects) {
    const name = (project && project.name) || "";
    const commits = Array.isArray(project && project.commits) ? project.commits : [];
    for (const commit of commits) {
      if (!commit) continue;
      const parsed = parseCommitDate(commit.committerDate);
      if (!parsed || !isWithin(parsed.key, period, period.endDate)) continue;
      order += 1;
      const title = `${name}：${commit.subject}`;
      dayOf(parsed.key).commits.push({
        order,
        title,
        subject: commit.subject,
        tag: commit.tag || "",
        noiseKind: commit.noiseKind || null,
      });
      events.push({
        kind: "commit",
        order,
        date: parsed.key,
        at: parsed.at,
        timelineAt: parsed.at,
        hash: commit.hash,
        project: name,
        subject: commit.subject,
        title,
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
    events,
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
