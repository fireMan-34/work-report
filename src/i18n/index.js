const en = require("./messages/en");
const zhCN = require("./messages/zh-CN");

const DEFAULT_LOCALE = "zh-CN";
const SUPPORTED_LOCALES = ["zh-CN", "en"];
const MESSAGES = { "zh-CN": zhCN, en };

let currentLocale = DEFAULT_LOCALE;

// zh* 归一到 zh-CN，en* 归一到 en；空值/C/POSIX 视为默认中文，其余返回空串表示不支持
function normalizeLocale(value) {
  const raw = String(value == null ? "" : value)
    .trim()
    .toLowerCase();
  if (!raw || raw === "c" || raw === "posix") return DEFAULT_LOCALE;
  if (raw.startsWith("zh")) return "zh-CN";
  if (raw.startsWith("en")) return "en";
  return "";
}

// 显式 --lang 优先；未提供时读 WORK_REPORT_LANG，非法值忽略并回退中文
function resolveLocale(explicit) {
  if (explicit !== undefined && explicit !== null) {
    return normalizeLocale(explicit);
  }
  return normalizeLocale(process.env.WORK_REPORT_LANG) || DEFAULT_LOCALE;
}

function setLocale(locale) {
  const next = normalizeLocale(locale);
  if (next) currentLocale = next;
  return currentLocale;
}

function getLocale() {
  return currentLocale;
}

function lookup(locale, key) {
  return Object.prototype.hasOwnProperty.call(MESSAGES[locale], key)
    ? MESSAGES[locale][key]
    : undefined;
}

function isPluralTable(value) {
  return typeof value === "object" && value !== null && typeof value.other === "string";
}

const pluralRules = new Map();

function selectPlural(locale, count) {
  if (!pluralRules.has(locale)) {
    pluralRules.set(locale, new Intl.PluralRules(locale));
  }
  return pluralRules.get(locale).select(Number.isFinite(count) ? count : 0);
}

function interpolate(template, params) {
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    params && params[name] != null ? String(params[name]) : match,
  );
}

// 缺键先回退中文，仍缺则原样返回 key；值为复数表时按 Intl.PluralRules 选分支
function t(key, params = {}) {
  let value = lookup(currentLocale, key);
  if (value === undefined) value = lookup(DEFAULT_LOCALE, key);
  if (value === undefined) return key;

  if (isPluralTable(value)) {
    value = value[selectPlural(currentLocale, Number(params.count))] || value.other;
  }
  return interpolate(String(value), params);
}

// 中英任一存在即视为可用文案键
function hasMessage(key) {
  if (typeof key !== "string" || key === "") return false;
  return lookup(DEFAULT_LOCALE, key) !== undefined || lookup("en", key) !== undefined;
}

exports.DEFAULT_LOCALE = DEFAULT_LOCALE;
exports.SUPPORTED_LOCALES = SUPPORTED_LOCALES;
exports.getLocale = getLocale;
exports.resolveLocale = resolveLocale;
exports.setLocale = setLocale;
exports.t = t;
exports.hasMessage = hasMessage;
