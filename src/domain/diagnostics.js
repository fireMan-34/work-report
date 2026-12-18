const fs = require("node:fs");

const { t } = require("../i18n");

const CODES = {
  IDENTITY_ALL_AUTHORS: "IDENTITY_ALL_AUTHORS",
  IDENTITY_NAME_ONLY_MATCH: "IDENTITY_NAME_ONLY_MATCH",
  IDENTITY_REGEX_FALLBACK: "IDENTITY_REGEX_FALLBACK",
  IDENTITY_RESTORED_FROM_MIRROR: "IDENTITY_RESTORED_FROM_MIRROR",
  PROJECT_PATH_MISSING: "PROJECT_PATH_MISSING",
  PROJECT_NOT_REPO: "PROJECT_NOT_REPO",
  PROJECT_SKIPPED: "PROJECT_SKIPPED",
  CLASSIFY_SKIPPED: "CLASSIFY_SKIPPED",
};

const LEVELS = {
  warning: "⚠️  ",
  info: "ℹ️  ",
};

function formatDiagnostic(code, params = {}, level = "warning") {
  const prefix = LEVELS[level] || "";
  return `${prefix}${t(`diagnostics.${code}`, { ...params, code })}`;
}

function emitDiagnostic(code, params = {}, level = "warning") {
  fs.writeSync(2, `${formatDiagnostic(code, params, level)}\n`);
}

module.exports = {
  CODES,
  ...CODES,
  LEVELS,
  emitDiagnostic,
  formatDiagnostic,
};
