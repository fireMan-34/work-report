// im 视图：全局时间线，无编号，笔记先于同时刻的提交
const { NEXT_LINE } = require("../../../constants");
const { indentContinuation } = require("../note-text");
const {
  commitSuffix,
  imDayTitle,
  imRangeTitle,
  subjectPlaceholder,
} = require("./labels");

function isSingleDay(period) {
  return !period.endDate || period.endDate === period.startDate;
}

function sortAt(event) {
  return event.timelineAt === undefined ? event.at : event.timelineAt;
}

function compareTimeline(a, b) {
  const atA = sortAt(a);
  const atB = sortAt(b);
  if (atA !== atB) return atA - atB;
  if (a.kind !== b.kind) return a.kind === "note" ? -1 : 1;
  return a.order - b.order;
}

function lineOf(event) {
  if (event.kind === "note") return `- ${indentContinuation(event.content, 2)}`;
  return `- [${event.project}] ${event.subject}${subjectPlaceholder(event)}${commitSuffix(event)}`;
}

function renderIm(model) {
  const period = model.period;
  const title = isSingleDay(period)
    ? imDayTitle(period.startDate)
    : imRangeTitle(period.startDate, period.endDate);
  const lines = [title];
  for (const event of model.events.slice().sort(compareTimeline)) {
    lines.push(lineOf(event));
  }
  return `${lines.join(NEXT_LINE)}${NEXT_LINE}`;
}

exports.renderIm = renderIm;
