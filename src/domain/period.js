// 日期区间归一化为本地时区半开区间 [start, endExclusive)，周边界固定为周一
const { t } = require("../i18n");

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const RANGE_SEPARATOR = "..";
const DAY_MS = 24 * 60 * 60 * 1000;

const PERIOD_USAGE = "today / yesterday / week / month / YYYY-MM-DD / YYYY-MM-DD..YYYY-MM-DD";

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfDay(date) {
  const start = new Date(date.getTime());
  start.setHours(0, 0, 0, 0);
  return start;
}

// 按日历日加减，跨月/跨年/DST 都不依赖毫秒数
function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return startOfDay(next);
}

function startOfMonth(date) {
  const start = new Date(date.getTime());
  start.setDate(1);
  return startOfDay(start);
}

function addMonths(date, months) {
  const next = new Date(date.getTime());
  next.setMonth(next.getMonth() + months);
  return startOfDay(next);
}

// 周一为一周起点，周日归入上一周
function startOfWeek(date) {
  const start = startOfDay(date);
  const weekday = start.getDay();
  return addDays(start, weekday === 0 ? -6 : 1 - weekday);
}

// 以日历日序号比较，避免用毫秒差在 DST 时区算错天数
function dayNumber(date) {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

// 严格校验 YYYY-MM-DD，2026-02-30 这类不存在的日期直接报错，不交给 git 猜测
function parseDate(text) {
  const raw = String(text == null ? "" : text).trim();
  const match = DATE_PATTERN.exec(raw);
  if (!match) {
    throw new RangeError(
      t("period.error.invalidDate", { value: raw || t("period.error.emptyDate") }),
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new RangeError(t("period.error.dateNotExist", { value: raw }));
  }

  return date;
}

function isLastDayOfMonth(date) {
  return addDays(date, 1).getMonth() !== date.getMonth();
}

function buildTitle(kind, start, endInclusive, days) {
  const startKey = formatDateKey(start);
  const endKey = formatDateKey(endInclusive);
  if (startKey === endKey) return t("period.title.day", { date: startKey });

  const range = `${startKey} ~ ${endKey}`;
  if (kind === "week" || (days === 7 && start.getDay() === 1)) {
    return t("period.title.week", { range });
  }

  const fullMonth =
    start.getDate() === 1 &&
    start.getMonth() === endInclusive.getMonth() &&
    isLastDayOfMonth(endInclusive);
  if (kind === "month" || fullMonth) return t("period.title.month", { range });

  return t("period.title.range", { range });
}

function buildPeriod(kind, start, endExclusive) {
  const endInclusive = addDays(endExclusive, -1);
  const days = dayNumber(endInclusive) - dayNumber(start) + 1;
  return {
    kind,
    start,
    endExclusive,
    startDate: formatDateKey(start),
    endDate: formatDateKey(endInclusive),
    days,
    title: buildTitle(kind, start, endInclusive, days),
  };
}

function resolveRange(sinceText, untilText) {
  const start = parseDate(sinceText);
  const until = parseDate(untilText);
  if (dayNumber(until) < dayNumber(start)) {
    throw new RangeError(
      t("period.error.endBeforeStart", { range: `${sinceText}${RANGE_SEPARATOR}${untilText}` }),
    );
  }
  return buildPeriod("range", start, addDays(until, 1));
}

// now 可注入，测试用固定时钟；不传时取当前时间
function resolvePeriod(input, { now = new Date() } = {}) {
  const raw = String(input == null ? "" : input).trim();
  const keyword = raw.toLowerCase();
  const today = startOfDay(now);

  if (!raw || keyword === "today") {
    return buildPeriod("day", today, addDays(today, 1));
  }
  if (keyword === "yesterday") {
    const start = addDays(today, -1);
    return buildPeriod("day", start, addDays(start, 1));
  }
  if (keyword === "week") {
    const start = startOfWeek(now);
    return buildPeriod("week", start, addDays(start, 7));
  }
  if (keyword === "month") {
    const start = startOfMonth(now);
    return buildPeriod("month", start, addMonths(start, 1));
  }

  if (raw.includes(RANGE_SEPARATOR)) {
    const parts = raw.split(RANGE_SEPARATOR);
    if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
      throw new RangeError(
        t("period.error.invalidRange", { raw }),
      );
    }
    return resolveRange(parts[0], parts[1]);
  }

  return resolveRange(raw, raw);
}

// 位置参数与 --since/--until 互斥；只给 --since 到今日，只给 --until 取当日
function resolveRequestedPeriod(period, { since, until } = {}, { now = new Date() } = {}) {
  const hasPeriod = period != null && String(period).trim() !== "";
  if (hasPeriod && (since || until)) {
    throw new RangeError(t("period.error.mutuallyExclusive"));
  }

  if (since && until) return resolveRange(since, until);
  if (since) return resolveRange(since, formatDateKey(startOfDay(now)));
  if (until) return resolveRange(until, until);
  return resolvePeriod(period, { now });
}

exports.PERIOD_USAGE = PERIOD_USAGE;
exports.formatDateKey = formatDateKey;
exports.resolvePeriod = resolvePeriod;
exports.resolveRequestedPeriod = resolveRequestedPeriod;
