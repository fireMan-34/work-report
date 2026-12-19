// 模板字段白名单：继承 --json schemaVersion 1，只描述可访问字段与类型，不含任何渲染逻辑

const SCHEMA_VERSION = 1;

const RESERVED_KEYS = ["templateName", "templateVersion"];

function defineField(name, type, options = {}) {
  return {
    name,
    type,
    nullable: options.nullable === true,
    optional: options.optional === true,
    element: options.element || null,
    fields: options.fields || null,
    variants: options.variants || null,
    discriminator: options.discriminator || null,
  };
}

const IDENTITY_FIELDS = [
  defineField("id", "string"),
  defineField("name", "string"),
  defineField("email", "string"),
  defineField("label", "string"),
];

const AUTHOR_FIELDS = [defineField("name", "string"), defineField("email", "string")];

// 联合类型两侧字段全部 optional：静态允许访问，渲染期缺值为空串
const NOTE_FIELDS = [
  defineField("type", "string", { optional: true }),
  defineField("order", "number", { optional: true }),
  defineField("at", "number", { optional: true }),
  defineField("content", "string", { optional: true }),
];

const COMMIT_FIELDS = [
  defineField("type", "string", { optional: true }),
  defineField("order", "number", { optional: true }),
  defineField("at", "number", { optional: true }),
  defineField("hash", "string", { optional: true }),
  defineField("project", "string", { optional: true }),
  defineField("subject", "string", { optional: true }),
  defineField("tag", "string", { optional: true }),
  defineField("noise", "string", { optional: true, nullable: true }),
];

const ITEM_ELEMENT = {
  name: "item",
  type: "union",
  nullable: false,
  optional: false,
  element: null,
  fields: null,
  variants: [
    { value: "note", fields: NOTE_FIELDS },
    { value: "commit", fields: COMMIT_FIELDS },
  ],
  discriminator: "type",
};

// days[] 与 months[].days[] 共用元素定义；展示字段只有模板数据提供，故 optional
const DAY_FIELDS = [
  defineField("date", "string"),
  defineField("weekday", "string", { optional: true }),
  defineField("displayDate", "string", { optional: true }),
  defineField("items", "array", { element: ITEM_ELEMENT }),
];

const TEMPLATE_SCHEMA = {
  name: "root",
  type: "object",
  nullable: false,
  optional: false,
  element: null,
  variants: null,
  discriminator: null,
  fields: [
    defineField("schemaVersion", "number"),
    defineField("period", "object", {
      fields: [
        defineField("kind", "string", { nullable: true }),
        defineField("startDate", "string"),
        defineField("endDate", "string", { nullable: true }),
        defineField("days", "number"),
      ],
    }),
    defineField("identity", "object", {
      fields: [
        defineField("defaultIdentityId", "string", { nullable: true }),
        defineField("identities", "array", {
          element: { type: "object", fields: IDENTITY_FIELDS },
        }),
        defineField("repoBindings", "openMap"),
      ],
    }),
    defineField("projects", "array", {
      element: {
        type: "object",
        fields: [
          defineField("path", "string"),
          defineField("name", "string"),
          defineField("identity", "object", {
            fields: [
              defineField("source", "string"),
              defineField("ids", "array", { element: { type: "string" } }),
              defineField("authors", "array", {
                element: { type: "object", fields: AUTHOR_FIELDS },
              }),
              defineField("exact", "boolean"),
            ],
          }),
        ],
      },
    }),
    defineField("days", "array", {
      element: { type: "object", fields: DAY_FIELDS },
    }),
    // months 只出现在模板数据，不进入 --json，故整体 optional
    defineField("months", "array", {
      optional: true,
      element: {
        type: "object",
        fields: [
          defineField("month", "string"),
          defineField("displayMonth", "string"),
          defineField("days", "array", { element: { type: "object", fields: DAY_FIELDS } }),
        ],
      },
    }),
    defineField("stats", "object", {
      fields: [
        defineField("dayCount", "number"),
        defineField("noteCount", "number"),
        defineField("commitCount", "number"),
        defineField("noiseCount", "number"),
        defineField("noiseByKind", "array", {
          element: {
            type: "object",
            fields: [defineField("kind", "string"), defineField("count", "number")],
          },
        }),
      ],
    }),
    defineField("warnings", "array", {
      element: {
        type: "object",
        fields: [defineField("code", "string"), defineField("params", "openMap")],
      },
    }),
    defineField("degraded", "boolean"),
  ],
};

const TEMPLATE_DATA_KEYS = [...TEMPLATE_SCHEMA.fields.map((field) => field.name), ...RESERVED_KEYS];

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*/;

function syntaxError(index) {
  return { ok: false, code: "SYNTAX", index };
}

// 路径语法：ident ("." ident | "[]")*，示例 days[].items[].content
function parseTemplatePath(path) {
  if (typeof path !== "string" || path.length === 0) return syntaxError(0);

  const segments = [];
  let cursor = 0;
  while (cursor < path.length) {
    const rest = path.slice(cursor);
    const match = IDENT.exec(rest);
    if (!match) return syntaxError(cursor);

    const name = match[0];
    if (RESERVED_KEYS.includes(name)) {
      return { ok: false, code: "RESERVED_KEY", index: cursor, segment: name };
    }
    segments.push({ kind: "field", name });
    cursor += name.length;

    while (path[cursor] === "[" && path[cursor + 1] === "]") {
      segments.push({ kind: "index" });
      cursor += 2;
    }

    if (cursor === path.length) break;
    if (path[cursor] !== ".") return syntaxError(cursor);
    cursor += 1;
    if (cursor === path.length) return syntaxError(cursor);
  }

  return { ok: true, segments };
}

function fieldNames(node) {
  if (!node) return [];

  const names = [];
  if (node.type === "object") {
    for (const field of node.fields) names.push(field.name);
  } else if (node.type === "union") {
    for (const variant of node.variants) {
      for (const field of variant.fields) {
        if (!names.includes(field.name)) names.push(field.name);
      }
    }
  }
  return names;
}

function findField(node, name) {
  if (!node) return null;
  if (node.type === "object") {
    return node.fields.find((field) => field.name === name) || null;
  }
  if (node.type === "union") {
    for (const variant of node.variants) {
      const field = variant.fields.find((item) => item.name === name);
      if (field) return field;
    }
  }
  return null;
}

// 相邻换位算一步的编辑距离，用于拼写建议
function damerauLevenshtein(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const distance = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      distance[i][j] = Math.min(
        distance[i - 1][j] + 1,
        distance[i][j - 1] + 1,
        distance[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        distance[i][j] = Math.min(distance[i][j], distance[i - 2][j - 2] + 1);
      }
    }
  }

  return distance[a.length][b.length];
}

// 同根前缀优先，其次编辑距离；阈值 max(1, floor(len/3))，唯一最小者才返回
function pickSuggestion(input, candidates) {
  if (!candidates.length) return null;

  const prefixed = candidates.filter(
    (name) => name.startsWith(input) || input.startsWith(name),
  );
  const pool = prefixed.length ? prefixed : candidates;
  const limit = Math.max(1, Math.floor(input.length / 3));

  let best = null;
  let bestDistance = Infinity;
  let bestCount = 0;
  for (const name of pool) {
    const distance = damerauLevenshtein(input, name);
    if (distance > limit) continue;
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
      bestCount = 1;
    } else if (distance === bestDistance) {
      bestCount += 1;
    }
  }

  return bestCount === 1 ? best : null;
}

function failure(code, index, extra = {}) {
  return { ok: false, code, index, ...extra };
}

// 解析路径并校验每一层：返回 { ok: true, field, segments, optional } 或 { ok: false, code, ... }
function resolveTemplatePath(path) {
  const parsed = parseTemplatePath(path);
  if (!parsed.ok) return parsed;

  let node = TEMPLATE_SCHEMA;
  let optional = false;

  for (let index = 0; index < parsed.segments.length; index += 1) {
    const segment = parsed.segments[index];

    if (segment.kind === "index") {
      if (node.type !== "array") {
        return failure("NOT_ARRAY", index, { segment: "[]", candidates: fieldNames(node) });
      }
      node = node.element;
      continue;
    }

    if (node.type === "openMap") {
      return failure("OPEN_MAP", index, { segment: segment.name, candidates: [] });
    }
    if (node.type === "array") {
      return failure("EXPECTED_INDEX", index, { segment: segment.name, candidates: [] });
    }
    if (node.type !== "object" && node.type !== "union") {
      return failure("NOT_OBJECT", index, { segment: segment.name, candidates: [] });
    }

    const field = findField(node, segment.name);
    if (!field) {
      const candidates = fieldNames(node);
      return failure("UNKNOWN_FIELD", index, {
        segment: segment.name,
        candidates,
        suggestion: pickSuggestion(segment.name, candidates),
      });
    }

    if (field.optional) optional = true;
    node = field;
  }

  return { ok: true, field: node, segments: parsed.segments, optional };
}

// 某容器路径下可用的字段名；容器无效时返回空数组
function candidatesFor(path) {
  const resolved = resolveTemplatePath(path);
  if (!resolved.ok) return [];
  return fieldNames(resolved.field);
}

function suggestField(path) {
  const resolved = resolveTemplatePath(path);
  if (resolved.ok) return null;
  return resolved.suggestion || null;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateNode(value, node, path, errors, options) {
  if (value === null) {
    if (!node.nullable) errors.push(`${path} 不应为 null`);
    return;
  }

  switch (node.type) {
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push(`${path} 应为 number`);
      }
      break;
    case "string":
      if (typeof value !== "string") errors.push(`${path} 应为 string`);
      break;
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${path} 应为 boolean`);
      break;
    case "openMap":
      if (!isPlainObject(value)) errors.push(`${path} 应为动态键映射`);
      break;
    case "array":
      if (!Array.isArray(value)) {
        errors.push(`${path} 应为 array`);
        break;
      }
      value.forEach((item, index) => {
        validateNode(item, node.element, `${path}[${index}]`, errors, options);
      });
      break;
    case "object":
      validateFields(value, node.fields, path, errors, options);
      break;
    case "union":
      validateUnion(value, node, path, errors, options);
      break;
    default:
      errors.push(`${path} 的 schema 类型未知：${node.type}`);
  }
}

function validateFields(value, fields, path, errors, options) {
  if (!isPlainObject(value)) {
    errors.push(`${path} 应为 object`);
    return;
  }

  const allowed = fields.map((field) => field.name);
  const keys = Object.keys(value);
  for (const key of keys) {
    const reserved = path === "$" && options.allowReserved && RESERVED_KEYS.includes(key);
    if (!allowed.includes(key) && !reserved) {
      const candidates = allowed.slice();
      const suggestion = pickSuggestion(key, candidates);
      errors.push(
        `${path}.${key} 不在白名单内${suggestion ? `，是否想写 ${path}.${suggestion}` : ""}`,
      );
    }
  }

  for (const field of fields) {
    if (field.optional) continue;
    if (!(field.name in value)) errors.push(`${path}.${field.name} 缺失`);
  }

  for (const field of fields) {
    if (field.name in value) {
      validateNode(value[field.name], field, `${path}.${field.name}`, errors, options);
    }
  }
}

function validateUnion(value, node, path, errors, options) {
  if (!isPlainObject(value)) {
    errors.push(`${path} 应为 object`);
    return;
  }

  const discriminator = node.discriminator;
  const matched = node.variants.find((variant) => variant.value === value[discriminator]);
  if (!matched) {
    errors.push(`${path}.${discriminator} 未命中联合类型`);
    return;
  }

  validateFields(value, matched.fields, path, errors, options);
}

function validateJsonShape(payload, options = {}) {
  const errors = [];
  validateNode(payload, TEMPLATE_SCHEMA, "$", errors, options);
  return errors;
}

function assertJsonShape(payload, options = {}) {
  const errors = validateJsonShape(payload, options);
  if (errors.length) {
    throw new Error(`JSON 结构与模板 schema 不一致：\n${errors.join("\n")}`);
  }
  return true;
}

exports.SCHEMA_VERSION = SCHEMA_VERSION;
exports.TEMPLATE_SCHEMA = TEMPLATE_SCHEMA;
exports.TEMPLATE_DATA_KEYS = TEMPLATE_DATA_KEYS;
exports.RESERVED_KEYS = RESERVED_KEYS;
exports.parseTemplatePath = parseTemplatePath;
exports.resolveTemplatePath = resolveTemplatePath;
exports.candidatesFor = candidatesFor;
exports.suggestField = suggestField;
exports.validateJsonShape = validateJsonShape;
exports.assertJsonShape = assertJsonShape;
