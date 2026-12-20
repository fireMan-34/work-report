const assert = require("node:assert");
const { test } = require("node:test");

const { indentContinuation } = require("../src/domain/note-text");

test("note-text：单行输入逐字节原样返回", () => {
  assert.strictEqual(indentContinuation("A", 3), "A");
  assert.strictEqual(indentContinuation("  前导空白 \t", 3), "  前导空白 \t");
  assert.strictEqual(indentContinuation("- 首行列表符", 2), "- 首行列表符");
});

test("note-text：多行首行不动，续行按宽度缩进", () => {
  assert.strictEqual(
    indentContinuation("第一行\n- 子项一\n- 子项二", 3),
    "第一行\n   - 子项一\n   - 子项二",
  );
  assert.strictEqual(indentContinuation("A\nB", 4), "A\n    B");
});

test("note-text：空行与纯空白行输出空串", () => {
  assert.strictEqual(indentContinuation("A\n\n- B\n- C", 3), "A\n\n   - B\n   - C");
  assert.strictEqual(indentContinuation("A\n \t\nB", 2), "A\n\n  B");
});

test("note-text：CRLF 与 CR 统一按 \\n 拆分", () => {
  assert.strictEqual(indentContinuation("CRLF\r\n- X", 3), "CRLF\n   - X");
  assert.strictEqual(indentContinuation("CR\r- X", 2), "CR\n  - X");
  assert.strictEqual(indentContinuation("A\r\nB\rC\nD", 1), "A\n B\n C\n D");
});

test("note-text：保留行尾空格与制表符", () => {
  assert.strictEqual(indentContinuation("尾空格  \n下一行\t", 3), "尾空格  \n   下一行\t");
});

test("note-text：缩进叠加在原有前导空白之前", () => {
  assert.strictEqual(indentContinuation("首行\n  - 子级符号", 3), "首行\n     - 子级符号");
});

test("note-text：不做列表符剥离或转义", () => {
  assert.strictEqual(indentContinuation("- A\n- B", 2), "- A\n  - B");
});

test("note-text：空输入返回空串", () => {
  assert.strictEqual(indentContinuation(null, 3), "");
  assert.strictEqual(indentContinuation(undefined, 3), "");
  assert.strictEqual(indentContinuation("", 3), "");
});
