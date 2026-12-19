// 模板数据：在 --json 白名单之上追加模板元信息与本地化展示字段
const i18n = require("../../i18n");
const { buildReportJson } = require("../report-json");
const { TEMPLATE_DATA_KEYS } = require("./schema");

// 展示值统一按 UTC 解析，避免本地时区与 DST 把日期和星期挤错
const DISPLAY_OPTIONS = {
  weekday: { weekday: "short" },
  date: { month: "short", day: "numeric" },
  month: { year: "numeric", month: "long" },
};

// Intl.DateTimeFormat 构造开销较大，按 locale + 用途缓存
const FORMATTERS = new Map();

function formatterFor(locale, kind) {
  const cacheKey = `${locale}#${kind}`;
  let formatter = FORMATTERS.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...DISPLAY_OPTIONS[kind], timeZone: "UTC" });
    FORMATTERS.set(cacheKey, formatter);
  }
  return formatter;
}

// 只接受 YYYY-MM-DD；不存在的日期（如 2026-02-31）返回 null
function parseDateKey(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

// 非法日期降级为空串，不抛错
function formatDisplay(value, kind, locale) {
  const date = parseDateKey(value);
  return date ? formatterFor(locale, kind).format(date) : "";
}

function buildDays(days, locale) {
  return days.map((day) => ({
    date: day.date,
    weekday: formatDisplay(day.date, "weekday", locale),
    displayDate: formatDisplay(day.date, "date", locale),
    items: day.items,
  }));
}

// months 为模板专属字段：按 days 的先后顺序分月，月内保持原有日序
function buildMonths(days, locale) {
  const months = [];
  const byKey = new Map();

  for (const day of days) {
    const month = day.date.slice(0, 7);
    let entry = byKey.get(month);
    if (!entry) {
      entry = { month, displayMonth: formatDisplay(`${month}-01`, "month", locale), days: [] };
      byKey.set(month, entry);
      months.push(entry);
    }
    entry.days.push(day);
  }

  return months;
}

function buildTemplateData({ model, data, projects }, { templateName, templateVersion } = {}) {
  const json = buildReportJson({ model, data, projects });
  const locale = i18n.getLocale();
  const days = buildDays(json.days, locale);
  const months = buildMonths(days, locale);
  const templateData = {};

  // 键序由 TEMPLATE_DATA_KEYS 固定，保留键排在末尾；days/months 需单独生成，不能走 json[key]
  for (const key of TEMPLATE_DATA_KEYS) {
    if (key === "templateName") {
      templateData[key] = templateName;
    } else if (key === "templateVersion") {
      templateData[key] = templateVersion;
    } else if (key === "days") {
      templateData[key] = days;
    } else if (key === "months") {
      templateData[key] = months;
    } else {
      templateData[key] = json[key];
    }
  }

  return templateData;
}

exports.buildTemplateData = buildTemplateData;
