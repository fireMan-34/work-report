// weekly 视图：按天分段，每天从 1 重新编号，段内笔记先于提交
const { NEXT_LINE } = require("../../../constants");
const { indentContinuation } = require("../note-text");
const {
  commitSuffix,
  subjectPlaceholder,
  weekdayLabel,
  weeklySummary,
} = require("./labels");

function compareCommits(a, b) {
  return a.at !== b.at ? a.at - b.at : a.order - b.order;
}

function renderWeekly({ model, title }) {
  const lines = [
    title,
    weeklySummary({
      days: model.stats.dayCount,
      notes: model.stats.noteCount,
      commits: model.stats.commitCount,
    }),
  ];

  for (const day of model.days) {
    let index = 0;
    const events = model.events.filter((event) => event.date === day.date);
    const notes = events.filter((event) => event.kind === "note");
    const commits = events.filter((event) => event.kind === "commit").sort(compareCommits);

    lines.push(`${day.date.slice(5)} ${weekdayLabel(day.date)}`);
    for (const note of notes) {
      index += 1;
      const prefix = `${index}. `;
      lines.push(`${prefix}${indentContinuation(note.content, prefix.length)}`);
    }
    for (const commit of commits) {
      index += 1;
      lines.push(`${index}. ${commit.subject}${subjectPlaceholder(commit)}${commitSuffix(commit)}`);
    }
  }

  return `${lines.join(NEXT_LINE)}${NEXT_LINE}`;
}

exports.renderWeekly = renderWeekly;
