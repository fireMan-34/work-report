// 模板数据裁剪：按正文静态引用保留字段，数组保长度，缺值不写键
const ALWAYS_KEEP = new Set(["templateName", "templateVersion"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 任一选择项位于 path 之下即视为选中
function hasSelectedChild(path, paths) {
  const dotted = `${path}.`;
  const indexed = `${path}[]`;
  for (const item of paths) {
    if (item.startsWith(dotted) || item.startsWith(indexed)) return true;
  }
  return false;
}

function isSelected(path, selection) {
  return (
    selection.whole.has(path) ||
    selection.shape.has(path) ||
    hasSelectedChild(path, selection.whole) ||
    hasSelectedChild(path, selection.shape)
  );
}

function selectObject(value, path, selection, keepReserved) {
  const out = {};
  for (const key of Object.keys(value)) {
    const childPath = path ? `${path}.${key}` : key;
    if (keepReserved && ALWAYS_KEEP.has(key)) {
      out[key] = value[key];
      continue;
    }
    if (isSelected(childPath, selection)) {
      out[key] = selectValue(value[key], childPath, selection);
    }
  }
  return out;
}

// 数组元素无引用时输出 {}，标量元素原样保留
function selectElement(value, path, selection) {
  if (selection.whole.has(path)) return value;
  if (Array.isArray(value)) {
    return value.map((item) => selectElement(item, `${path}[]`, selection));
  }
  if (isRecord(value)) return selectObject(value, path, selection, false);
  return value;
}

function selectValue(value, path, selection) {
  if (selection.whole.has(path)) return value;
  if (Array.isArray(value)) {
    return value.map((item) => selectElement(item, `${path}[]`, selection));
  }
  if (isRecord(value)) return selectObject(value, path, selection, false);
  return value;
}

function selectTemplateData(payload, selection) {
  if (!isRecord(payload)) return payload;
  return selectObject(payload, "", selection, true);
}

exports.selectTemplateData = selectTemplateData;
