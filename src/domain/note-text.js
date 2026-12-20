// 笔记多行渲染：首行随编号前缀，续行按前缀宽度缩进；单行输入逐字节原样返回
const LINE_BREAK = /\r\n|\n|\r/;

function indentContinuation(content, indent) {
  const text = content === null || content === undefined ? "" : String(content);
  if (!LINE_BREAK.test(text)) return text;

  const pad = " ".repeat(indent);
  return text
    .split(LINE_BREAK)
    .map((line, index) => {
      if (index === 0) return line;
      // 空行与纯空白行不补缩进，避免产生行尾空白
      return line.trim() === "" ? "" : `${pad}${line}`;
    })
    .join("\n");
}

exports.indentContinuation = indentContinuation;
