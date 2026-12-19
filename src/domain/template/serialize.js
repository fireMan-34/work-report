// 模板数据序列化：JSON 与最小 YAML 发射器，不引入依赖

const CONTROL_PATTERN = /[\u0000-\u001f\u007f]/;
const NUMBER_PATTERN = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[Tt ]|$)/;
const RESERVED_WORDS = /^(?:true|false|null|yes|no|on|off|~)$/i;
const INDICATOR_START = /^[-?:,\[\]{}#&*!|>'"%@`]/;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isMultiline(value) {
  return typeof value === "string" && value.includes("\n") && !value.includes("\r");
}

function formatString(value) {
  if (value === "") return '""';
  if (value !== value.trim()) return quote(value);
  if (CONTROL_PATTERN.test(value)) return quote(value);
  if (value.includes(":") || value.includes("#")) return quote(value);
  if (/^-\s/.test(value)) return quote(value);
  if (RESERVED_WORDS.test(value)) return quote(value);
  if (NUMBER_PATTERN.test(value) || DATE_PATTERN.test(value)) return quote(value);
  if (!/[\p{L}\p{N}]/u.test(value)) return quote(value);
  if (INDICATOR_START.test(value)) return quote(value);
  return value;
}

function quote(value) {
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(
    /[\u0000-\u001f\u007f]/g,
    (char) => {
      if (char === "\n") return "\\n";
      if (char === "\r") return "\\r";
      if (char === "\t") return "\\t";
      if (char === "\b") return "\\b";
      if (char === "\f") return "\\f";
      return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
    },
  );
  return `"${escaped}"`;
}

function formatScalar(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return formatString(value);
  return "null";
}

function pushBlockLines(value, indent, lines) {
  const pad = " ".repeat(indent);
  for (const line of value.split("\n")) {
    lines.push(line === "" ? "" : pad + line);
  }
}

function emitMapping(object, keys, indent, lines) {
  const pad = " ".repeat(indent);

  for (const key of keys) {
    const value = object[key];
    const label = `${pad}${formatString(key)}:`;

    if (isRecord(value)) {
      const innerKeys = Object.keys(value).filter((name) => value[name] !== undefined);
      if (!innerKeys.length) {
        lines.push(`${label} {}`);
      } else {
        lines.push(label);
        emitMapping(value, innerKeys, indent + 2, lines);
      }
      continue;
    }

    if (Array.isArray(value)) {
      if (!value.length) {
        lines.push(`${label} []`);
      } else {
        lines.push(label);
        emitSequence(value, indent + 2, lines);
      }
      continue;
    }

    if (isMultiline(value)) {
      lines.push(`${label} |-`);
      pushBlockLines(value, indent + 2, lines);
      continue;
    }

    lines.push(`${label} ${formatScalar(value)}`);
  }
}

function emitSequence(array, indent, lines) {
  const pad = " ".repeat(indent);

  for (const item of array) {
    if (isRecord(item)) {
      const keys = Object.keys(item).filter((name) => item[name] !== undefined);
      if (!keys.length) {
        lines.push(`${pad}- {}`);
        continue;
      }

      // 首个键与 "- " 同行，其余键保持 indent + 2
      const itemLines = [];
      emitMapping(item, keys, indent + 2, itemLines);
      itemLines[0] = `${pad}- ${itemLines[0].slice(indent + 2)}`;
      lines.push(...itemLines);
      continue;
    }

    if (Array.isArray(item)) {
      if (!item.length) {
        lines.push(`${pad}- []`);
      } else {
        lines.push(`${pad}-`);
        emitSequence(item, indent + 2, lines);
      }
      continue;
    }

    if (isMultiline(item)) {
      lines.push(`${pad}- |-`);
      pushBlockLines(item, indent + 2, lines);
      continue;
    }

    lines.push(`${pad}- ${formatScalar(item)}`);
  }
}

function emitYaml(payload) {
  if (isRecord(payload)) {
    const keys = Object.keys(payload).filter((key) => payload[key] !== undefined);
    if (!keys.length) return "{}";
    const lines = [];
    emitMapping(payload, keys, 0, lines);
    return lines.join("\n");
  }

  if (Array.isArray(payload)) {
    if (!payload.length) return "[]";
    const lines = [];
    emitSequence(payload, 0, lines);
    return lines.join("\n");
  }

  if (isMultiline(payload)) {
    const lines = ["|-"];
    pushBlockLines(payload, 2, lines);
    return lines.join("\n");
  }

  return formatScalar(payload);
}

function serializeTemplateData(payload, format) {
  if (format === "json") return `${JSON.stringify(payload, null, 2)}\n`;
  if (format === "yaml") return `${emitYaml(payload)}\n`;
  throw new Error(`不支持的序列化格式：${format}`);
}

exports.serializeTemplateData = serializeTemplateData;
