// 模板引擎：解析模板源、静态诊断与渲染；字段路径复用 B1 的 schema 白名单
// 列追踪不变量：块节点的输出顺序必须与其内部 emit 顺序一致；只有叶子输出（text/path/i18n）
// 计数，块递归返回的字符串已在内部计过，不得重复计数，否则续行缩进列号会偏移。
const i18n = require("../../i18n");
const { indentContinuation } = require("../note-text");
const { TEMPLATE_SCHEMA, parseTemplatePath, suggestField } = require("./schema");

const MAX_DEPTH = 32;
const ARRAY_TYPES = new Set(["array"]);
const SCALAR_TYPES = new Set(["string", "number", "boolean"]);
const IF_TYPES = new Set(["string", "number", "boolean", "array"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function buildLineStarts(source) {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

// 行首偏移表二分，定位 1-based 行列
function locate(lineStarts, offset) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - lineStarts[low] + 1 };
}

function makeDiagnostic(ast, code, offset, length, params = {}, messageKey) {
  const { line, column } = locate(ast.lineStarts, offset);
  return {
    code,
    message: i18n.t(messageKey || `template.diag.${code}`, params),
    params,
    offset,
    line,
    column,
    length: Math.max(1, length || 1),
  };
}

function sortDiagnostics(diagnostics) {
  return diagnostics.sort((a, b) => a.offset - b.offset || a.code.localeCompare(b.code));
}

function schemaFieldNames(node) {
  if (!node) return [];
  if (node.type === "object") return node.fields.map((field) => field.name);
  if (node.type !== "union") return [];

  const names = [];
  for (const variant of node.variants) {
    for (const field of variant.fields) {
      if (!names.includes(field.name)) names.push(field.name);
    }
  }
  return names;
}

function schemaField(node, name) {
  if (node.type === "object") {
    return node.fields.find((field) => field.name === name) || null;
  }
  for (const variant of node.variants) {
    const field = variant.fields.find((item) => item.name === name);
    if (field) return field;
  }
  return null;
}

// 从当前作用域的 schema 节点出发解析路径
function resolveSchemaPath(node, segments) {
  let current = node;

  for (const segment of segments) {
    if (segment.kind === "index") {
      if (!current || current.type !== "array") return { ok: false, code: "UNKNOWN_PATH" };
      current = current.element;
      continue;
    }

    if (!current) return { ok: false, code: "UNKNOWN_PATH" };
    if (current.type === "openMap") return { ok: false, code: "OPEN_MAP" };
    if (current.type !== "object" && current.type !== "union") {
      return { ok: false, code: "UNKNOWN_PATH", candidates: schemaFieldNames(current) };
    }

    const field = schemaField(current, segment.name);
    if (!field) {
      return { ok: false, code: "UNKNOWN_PATH", candidates: schemaFieldNames(current) };
    }
    current = field;
  }

  return { ok: true, field: current };
}

function inspectScopedPath(scopeNode, path) {
  const parsed = parseTemplatePath(path);
  if (!parsed.ok) {
    return parsed.code === "RESERVED_KEY"
      ? { ok: false, code: "RESERVED_PATH" }
      : { ok: false, code: "BAD_PATH" };
  }

  const resolved = resolveSchemaPath(scopeNode, parsed.segments);
  if (!resolved.ok) return resolved;
  return { ok: true, field: resolved.field };
}

// 与运行时一致：先查当前 each 元素，再回退根数据
function inspectPathInScopes(scopes, path) {
  let last = null;
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const result = inspectScopedPath(scopes[index], path);
    if (result.ok) return result;
    last = result;
  }

  if (last && last.code === "UNKNOWN_PATH" && scopes.length === 1) {
    const suggestion = suggestField(path);
    if (suggestion) last.suggestion = suggestion;
  }
  return last || { ok: false, code: "BAD_PATH" };
}

function pathDiagnostic(ast, path, offset, length, result) {
  if (result.ok) return null;

  const params = { path };
  if (result.code === "UNKNOWN_PATH" && result.suggestion) {
    params.suggestion = result.suggestion;
    return makeDiagnostic(
      ast,
      "UNKNOWN_PATH",
      offset,
      length,
      params,
      "template.diag.UNKNOWN_PATH_HINT",
    );
  }
  return makeDiagnostic(ast, result.code, offset, length, params);
}

// 作用域求值：数组用 [] 展开；字段缺失返回 undefined
function readSegments(value, segments) {
  if (!segments.length) return value;

  const [head, ...tail] = segments;
  if (head.kind === "field") {
    if (!isRecord(value) || !Object.prototype.hasOwnProperty.call(value, head.name)) {
      return undefined;
    }
    return readSegments(value[head.name], tail);
  }

  if (!Array.isArray(value)) return undefined;
  const values = [];
  for (const item of value) {
    const resolved = readSegments(item, tail);
    if (Array.isArray(resolved)) values.push(...resolved);
    else values.push(resolved);
  }
  return values;
}

// 当前 each 元素优先，逐层回退到根数据
function lookupPath(scopes, path) {
  const parsed = parseTemplatePath(path);
  if (!parsed.ok) return undefined;

  const [first, ...rest] = parsed.segments;
  if (first.kind !== "field") return undefined;

  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    if (isRecord(scope) && Object.prototype.hasOwnProperty.call(scope, first.name)) {
      return readSegments(scope[first.name], rest);
    }
  }
  return undefined;
}

function toText(value) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(toText).join("");
  if (typeof value === "object") return "";
  return String(value);
}

function parseMetadata(source, ast, diagnostics) {
  let scan = 0;
  while (scan < source.length && /\s/.test(source[scan])) scan += 1;
  if (!source.startsWith("{{!@", scan)) return 0;

  let cursor = scan;
  while (cursor < source.length && source.startsWith("{{!@", cursor)) {
    const close = source.indexOf("}}", cursor + 2);
    if (close === -1) {
      diagnostics.push(
        makeDiagnostic(ast, "BAD_METADATA", cursor, source.length - cursor, {
          value: source.slice(cursor),
        }),
      );
      return source.length;
    }

    const body = source.slice(cursor + 4, close).trim();
    if (/^version\b/.test(body)) {
      const version = /^version\s+(\S+)$/.exec(body);
      const value = version ? version[1] : body;
      if (!version || !/^\d+$/.test(value) || Number(value) < 1) {
        diagnostics.push(
          makeDiagnostic(ast, "BAD_METADATA", cursor, close + 2 - cursor, { value }),
        );
      } else {
        ast.version = Number(value);
      }
    } else if (/^trim\b/.test(body)) {
      // 只认 trim lines；重复声明幂等，非法值按元数据错误处理
      if (/^trim\s+lines$/.test(body)) {
        ast.trimLines = true;
      } else {
        diagnostics.push(
          makeDiagnostic(ast, "BAD_TRIM", cursor, close + 2 - cursor, { value: body }),
        );
      }
    } else {
      const description = /^description(?:\s+([\s\S]*))?$/.exec(body);
      if (description) ast.description = (description[1] || "").trim();
    }

    cursor = close + 2;
    let next = cursor;
    while (next < source.length && /\s/.test(source[next])) next += 1;
    if (!source.startsWith("{{!@", next)) break;
    cursor = next;
  }

  // 元数据头之后的一个换行属于头部，不进入输出
  if (source.startsWith("\r\n", cursor)) return cursor + 2;
  if (source[cursor] === "\n") return cursor + 1;
  return cursor;
}

function parseTemplate(input) {
  const source = input == null ? "" : String(input);
  const ast = {
    type: "template",
    version: 1,
    trimLines: false,
    description: null,
    nodes: [],
    sourceLength: source.length,
    lineStarts: buildLineStarts(source),
  };

  const diagnostics = [];
  const stack = [];
  let current = ast.nodes;

  const start = parseMetadata(source, ast, diagnostics);
  let cursor = start;

  function pushText(text, offset) {
    if (!text) return;
    current.push({ type: "text", value: text, start: offset, end: offset + text.length });
  }

  function pushBlock(name, node, tagStart) {
    current.push(node);
    if (stack.length + 1 > MAX_DEPTH) {
      diagnostics.push(
        makeDiagnostic(ast, "TOO_DEEP", tagStart, node.tagLength, { max: MAX_DEPTH }),
      );
    }
    stack.push({ name, node, parent: current });
    current = node.children;
  }

  while (cursor < source.length) {
    const open = source.indexOf("{{", cursor);
    if (open === -1) {
      pushText(source.slice(cursor), cursor);
      break;
    }
    pushText(source.slice(cursor, open), cursor);

    const close = source.indexOf("}}", open + 2);
    if (close === -1) {
      diagnostics.push(
        makeDiagnostic(ast, "BAD_PATH", open, source.length - open, {
          path: source.slice(open),
        }),
      );
      pushText(source.slice(open), open);
      break;
    }

    const raw = source.slice(open + 2, close);
    const tagEnd = close + 2;
    const tagLength = tagEnd - open;
    cursor = tagEnd;

    if (raw.startsWith("!")) {
      current.push({ type: "comment", value: raw.slice(1), start: open, end: tagEnd });
      continue;
    }

    if (/^else\b/.test(raw.trim())) {
      const top = stack[stack.length - 1];
      if (!top || top.name !== "if" || top.node.otherwise) {
        diagnostics.push(makeDiagnostic(ast, "UNEXPECTED_ELSE", open, tagLength, {}));
      } else {
        top.node.elseStart = open;
        top.node.otherwise = [];
        current = top.node.otherwise;
      }
      continue;
    }

    if (raw.startsWith("#")) {
      const match = /^#([A-Za-z_][A-Za-z0-9_]*)([\s\S]*)$/.exec(raw);
      if (!match) {
        diagnostics.push(makeDiagnostic(ast, "BAD_CLOSE", open, tagLength, { text: raw }));
        continue;
      }

      const name = match[1];
      const rest = match[2];
      const nameEnd = open + 3 + name.length;

      if (name === "i18n") {
        const keyMatch = /^\s+"([^"]*)"([\s\S]*)$/.exec(rest);
        if (!keyMatch) {
          diagnostics.push(
            makeDiagnostic(ast, "BAD_PATH", open, tagLength, { path: rest.trim() }),
          );
          continue;
        }

        const key = keyMatch[1];
        const keyStart = nameEnd + rest.indexOf('"') + 1;
        const paramsPart = keyMatch[2];
        const params = [];
        const paramBase = nameEnd + rest.indexOf('"') + 1 + key.length + 1;
        const tokenPattern = /\S+/g;
        let token;
        while ((token = tokenPattern.exec(paramsPart))) {
          const value = token[0];
          const offset = paramBase + token.index;
          const param = /^([A-Za-z_][A-Za-z0-9_]*)=(\S+)$/.exec(value);
          if (!param) {
            diagnostics.push(
              makeDiagnostic(ast, "BAD_PATH", offset, value.length, { path: value }),
            );
            continue;
          }
          const pathStart = offset + param[1].length + 1;
          params.push({ name: param[1], path: param[2], pathStart });
        }

        current.push({
          type: "i18n",
          key,
          keyStart,
          params,
          start: open,
          end: tagEnd,
        });
        continue;
      }

      if (name !== "each" && name !== "if") {
        diagnostics.push(makeDiagnostic(ast, "UNKNOWN_BLOCK", open, tagLength, { name }));
        const node = {
          type: "unknown",
          name,
          children: [],
          start: open,
          tagStart: open,
          tagLength,
          end: null,
        };
        pushBlock(name, node, open);
        continue;
      }

      const path = rest.trim();
      const pathStart = nameEnd + (rest.length - rest.trimStart().length);
      const node = {
        type: name,
        path,
        pathStart,
        children: [],
        start: open,
        tagStart: open,
        tagLength,
        end: null,
      };
      if (name === "if") {
        node.otherwise = null;
        node.elseStart = null;
      }
      pushBlock(name, node, open);
      continue;
    }

    if (raw.startsWith("/")) {
      const closeMatch = /^\/([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(raw);
      if (!closeMatch) {
        diagnostics.push(makeDiagnostic(ast, "BAD_CLOSE", open, tagLength, { text: raw }));
        continue;
      }

      const name = closeMatch[1];
      const top = stack[stack.length - 1];
      if (!top) {
        diagnostics.push(
          makeDiagnostic(
            ast,
            "MISMATCHED_CLOSE",
            open,
            tagLength,
            { name },
            "template.diag.MISMATCHED_CLOSE_ORPHAN",
          ),
        );
        continue;
      }

      if (top.name !== name) {
        const openAt = locate(ast.lineStarts, top.node.tagStart);
        diagnostics.push(
          makeDiagnostic(ast, "MISMATCHED_CLOSE", open, tagLength, {
            name,
            openName: top.name,
            openLine: openAt.line,
            openColumn: openAt.column,
          }),
        );

        let matchIndex = -1;
        for (let index = stack.length - 1; index >= 0; index -= 1) {
          if (stack[index].name === name) {
            matchIndex = index;
            break;
          }
        }
        if (matchIndex === -1) continue;

        while (stack.length - 1 > matchIndex) {
          const dropped = stack.pop();
          dropped.node.end = open;
        }
        const frame = stack.pop();
        frame.node.end = tagEnd;
        current = frame.parent;
        continue;
      }

      stack.pop();
      top.node.end = tagEnd;
      current = top.parent;
      continue;
    }

    current.push({
      type: "path",
      path: raw,
      pathStart: open + 2,
      start: open,
      end: tagEnd,
    });
  }

  // 未闭合只指向最内层开标签，并给出应有的闭合写法
  const innermost = stack[stack.length - 1];
  if (innermost) {
    diagnostics.push(
      makeDiagnostic(ast, "UNCLOSED_BLOCK", innermost.node.tagStart, innermost.node.tagLength, {
        name: innermost.name,
      }),
    );
  }
  for (const frame of stack) frame.node.end = source.length;

  return {
    ok: diagnostics.length === 0,
    ast,
    diagnostics: sortDiagnostics(diagnostics),
  };
}

function usageDiagnostics(ast, scopes, node, allowedTypes, expected) {
  const result = inspectPathInScopes(scopes, node.path);
  const diagnostic = pathDiagnostic(ast, node.path, node.pathStart, node.path.length, result);
  if (diagnostic) return { diagnostics: [diagnostic], info: null };

  if (!allowedTypes.has(result.field.type)) {
    return {
      diagnostics: [
        makeDiagnostic(ast, "TYPE_ERROR", node.pathStart, node.path.length, {
          path: node.path,
          expected,
        }),
      ],
      info: result,
    };
  }
  return { diagnostics: [], info: result };
}

// 静态诊断：路径、类型、i18n 键与参数；一次收集并排序
function collectDiagnostics(ast, { hasMessage } = {}) {
  if (!ast || !Array.isArray(ast.nodes)) return [];

  const exists = typeof hasMessage === "function" ? hasMessage : i18n.hasMessage;
  const diagnostics = [];

  function walk(nodes, scopes) {
    for (const node of nodes) {
      if (!node) continue;

      if (node.type === "path") {
        const result = inspectPathInScopes(scopes, node.path);
        const diagnostic = pathDiagnostic(ast, node.path, node.pathStart, node.path.length, result);
        if (diagnostic) diagnostics.push(diagnostic);
        continue;
      }

      if (node.type === "each") {
        const usage = usageDiagnostics(ast, scopes, node, ARRAY_TYPES, "array");
        diagnostics.push(...usage.diagnostics);
        const nextScopes = usage.info ? [...scopes, usage.info.field.element] : scopes;
        walk(node.children, nextScopes);
        continue;
      }

      if (node.type === "if") {
        const usage = usageDiagnostics(
          ast,
          scopes,
          node,
          IF_TYPES,
          "boolean/string/number/array",
        );
        diagnostics.push(...usage.diagnostics);
        walk(node.children, scopes);
        walk(node.otherwise || [], scopes);
        continue;
      }

      if (node.type === "i18n") {
        if (!exists(node.key)) {
          diagnostics.push(
            makeDiagnostic(ast, "I18N_KEY_MISSING", node.keyStart, Math.max(1, node.key.length), {
              key: node.key,
            }),
          );
        }
        for (const param of node.params) {
          const result = inspectPathInScopes(scopes, param.path);
          const diagnostic = pathDiagnostic(
            ast,
            param.path,
            param.pathStart,
            param.path.length,
            result,
          );
          if (diagnostic) {
            diagnostics.push(diagnostic);
            continue;
          }
          if (!SCALAR_TYPES.has(result.field.type)) {
            diagnostics.push(
              makeDiagnostic(ast, "I18N_ARG_TYPE", param.pathStart, param.path.length, {
                name: param.name,
              }),
            );
          }
        }
      }
    }
  }

  walk(ast.nodes, [TEMPLATE_SCHEMA]);
  return sortDiagnostics(diagnostics);
}

function validateTemplate(source, options = {}) {
  const parsed = parseTemplate(source);
  const diagnostics = parsed.diagnostics.slice();
  if (!options.skipBody && parsed.ast) {
    diagnostics.push(...collectDiagnostics(parsed.ast, options));
  }
  sortDiagnostics(diagnostics);
  return { ok: diagnostics.length === 0, ast: parsed.ast, diagnostics };
}

// 正文静态引用：whole 为直接输出的路径，shape 为 #each/#if 的容器路径
function collectSelection(ast) {
  const selection = { whole: new Set(), shape: new Set() };
  if (!ast || !Array.isArray(ast.nodes)) return selection;

  // 与渲染同构：当前 each 元素优先，逐层回退到根数据
  function resolve(scopes, path) {
    const parsed = parseTemplatePath(path);
    if (!parsed.ok) return null;

    for (let index = scopes.length - 1; index >= 0; index -= 1) {
      const result = resolveSchemaPath(scopes[index].node, parsed.segments);
      if (result.ok) {
        return {
          field: result.field,
          prefix: scopes[index].prefix,
          segments: parsed.segments,
        };
      }
    }
    return null;
  }

  function joinPath(prefix, segments) {
    let path = prefix;
    for (const segment of segments) {
      if (segment.kind === "index") path += "[]";
      else path = path ? `${path}.${segment.name}` : segment.name;
    }
    return path;
  }

  // 解析不到的路径跳过，不产生选择项
  function mark(scopes, path, kind) {
    const hit = resolve(scopes, path);
    if (!hit) return null;
    const full = joinPath(hit.prefix, hit.segments);
    selection[kind].add(full);
    return { field: hit.field, path: full };
  }

  function walk(nodes, scopes) {
    for (const node of nodes) {
      if (!node) continue;

      if (node.type === "path") {
        mark(scopes, node.path, "whole");
        continue;
      }

      if (node.type === "each") {
        const hit = mark(scopes, node.path, "shape");
        if (!hit || hit.field.type !== "array") continue;
        walk(node.children, [...scopes, { node: hit.field.element, prefix: `${hit.path}[]` }]);
        continue;
      }

      if (node.type === "if") {
        mark(scopes, node.path, "shape");
        walk(node.children, scopes);
        walk(node.otherwise || [], scopes);
        continue;
      }

      if (node.type === "i18n") {
        for (const param of node.params) mark(scopes, param.path, "whole");
      }
    }
  }

  walk(ast.nodes, [{ node: TEMPLATE_SCHEMA, prefix: "" }]);
  return selection;
}

function isTruthy(value) {
  if (value === null || value === undefined || value === false || value === 0 || value === "") {
    return false;
  }
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

// 模板 trim：删除纯空白行，非空结果末尾恰一个换行，顺带把 CRLF 归一为 LF
function trimBlankLines(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines.length ? `${lines.join("\n")}\n` : "";
}

// 参数值在译文里的偏移：用哨兵占位，其余参数取真值以保持复数分支不变
// 当前每个参数多调一次 translate，只有一个参数时可忽略；将来多参数时应合并为一次调用
function paramOffset(translate, node, params, name) {
  const marker = `\u0000${name}\u0000`;
  const rendered = String(translate(node.key, { ...params, [name]: marker }));
  const index = rendered.indexOf(marker);
  return index === -1 ? null : index;
}

// 只对命中键的字符串参数按其在输出行内的起始列缩进续行
function translateWithContinuation(translate, node, params, baseColumn) {
  const adjusted = { ...params };
  for (const param of node.params) {
    const value = params[param.name];
    if (typeof value !== "string") continue;
    const offset = paramOffset(translate, node, params, param.name);
    if (offset === null) continue;
    adjusted[param.name] = indentContinuation(value, baseColumn + offset);
  }
  return String(translate(node.key, adjusted));
}

// 渲染不转义；值缺失为 null/undefined 时输出空串，换行只来自模板文本
function renderTemplate(ast, payload, options = {}) {
  const diagnostics = [];
  const scopes = [payload];
  const schemaScopes = [TEMPLATE_SCHEMA];
  // 默认关闭：未显式传入时输出与旧实现逐字节一致
  const continuationIndentKeys = Array.isArray(options.continuationIndentKeys)
    ? options.continuationIndentKeys
    : [];
  let translate = options.t;
  let restore = null;

  if (!translate && options.locale) {
    const before = i18n.getLocale();
    i18n.setLocale(options.locale);
    restore = () => i18n.setLocale(before);
  }
  if (!translate) translate = i18n.t;

  // 跨递归帧共享的输出列：只有叶子输出计数，块返回的字符串已在内部计过
  let column = 0;
  function emit(chunk) {
    const text = String(chunk);
    const index = text.lastIndexOf("\n");
    column = index === -1 ? column + text.length : text.length - index - 1;
    return text;
  }

  function renderNodes(nodes) {
    let out = "";
    for (const node of nodes) {
      if (!node) continue;

      if (node.type === "text") {
        out += emit(node.value);
        continue;
      }
      if (node.type === "comment" || node.type === "unknown") continue;

      if (node.type === "path") {
        const result = inspectPathInScopes(schemaScopes, node.path);
        const diagnostic = pathDiagnostic(ast, node.path, node.pathStart, node.path.length, result);
        if (diagnostic) {
          diagnostics.push(diagnostic);
          continue;
        }
        out += emit(toText(lookupPath(scopes, node.path)));
        continue;
      }

      if (node.type === "each") {
        const usage = usageDiagnostics(ast, schemaScopes, node, ARRAY_TYPES, "array");
        if (usage.diagnostics.length) {
          diagnostics.push(...usage.diagnostics);
          continue;
        }
        const value = lookupPath(scopes, node.path);
        if (!Array.isArray(value)) {
          diagnostics.push(
            makeDiagnostic(ast, "TYPE_ERROR", node.pathStart, node.path.length, {
              path: node.path,
              expected: "array",
            }),
          );
          continue;
        }
        for (const item of value) {
          scopes.push(item);
          schemaScopes.push(usage.info.field.element);
          out += renderNodes(node.children);
          schemaScopes.pop();
          scopes.pop();
        }
        continue;
      }

      if (node.type === "if") {
        const usage = usageDiagnostics(
          ast,
          schemaScopes,
          node,
          IF_TYPES,
          "boolean/string/number/array",
        );
        if (usage.diagnostics.length) {
          diagnostics.push(...usage.diagnostics);
          continue;
        }
        const value = lookupPath(scopes, node.path);
        out += isTruthy(value)
          ? renderNodes(node.children)
          : renderNodes(node.otherwise || []);
        continue;
      }

      if (node.type === "i18n") {
        if (!i18n.hasMessage(node.key)) {
          diagnostics.push(
            makeDiagnostic(ast, "I18N_KEY_MISSING", node.keyStart, Math.max(1, node.key.length), {
              key: node.key,
            }),
          );
          continue;
        }

        const params = {};
        let valid = true;
        for (const param of node.params) {
          const result = inspectPathInScopes(schemaScopes, param.path);
          const diagnostic = pathDiagnostic(
            ast,
            param.path,
            param.pathStart,
            param.path.length,
            result,
          );
          if (diagnostic) {
            diagnostics.push(diagnostic);
            valid = false;
            continue;
          }
          if (!SCALAR_TYPES.has(result.field.type)) {
            diagnostics.push(
              makeDiagnostic(ast, "I18N_ARG_TYPE", param.pathStart, param.path.length, {
                name: param.name,
              }),
            );
            valid = false;
            continue;
          }
          const value = lookupPath(scopes, param.path);
          params[param.name] = value === null || value === undefined ? "" : value;
        }
        if (!valid) continue;

        // 命中续行缩进键时按该参数在输出行内的起始列对齐续行
        out += emit(
          continuationIndentKeys.includes(node.key)
            ? translateWithContinuation(translate, node, params, column)
            : String(translate(node.key, params)),
        );
      }
    }
    return out;
  }

  try {
    const rendered = renderNodes(ast && Array.isArray(ast.nodes) ? ast.nodes : []);
    // 默认关闭：未声明 trim lines 时输出与渲染结果逐字节一致
    const text = ast && ast.trimLines ? trimBlankLines(rendered) : rendered;
    return { ok: diagnostics.length === 0, text, diagnostics: sortDiagnostics(diagnostics) };
  } finally {
    if (restore) restore();
  }
}

exports.MAX_DEPTH = MAX_DEPTH;
exports.parseTemplate = parseTemplate;
exports.collectDiagnostics = collectDiagnostics;
exports.collectSelection = collectSelection;
exports.validateTemplate = validateTemplate;
exports.renderTemplate = renderTemplate;
