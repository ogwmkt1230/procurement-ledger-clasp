const test = require('node:test');
const assert = require('node:assert');
const { SHEETS, colIndex } = require('../src/core/schema.js');

test('schema: 全シートでheadersが重複しない', () => {
  for (const k of Object.keys(SHEETS)) assert.strictEqual(new Set(SHEETS[k].headers).size, SHEETS[k].headers.length, k);
});
test('schema: key・required・protected・textはheadersに含まれる', () => {
  for (const k of Object.keys(SHEETS)) {
    const s = SHEETS[k];
    for (const h of [s.key, ...s.required, ...s.protected, ...(s.text || [])]) assert.ok(s.headers.includes(h), `${k}:${h}`);
  }
});
test('schema: colIndex', () => {
  assert.strictEqual(colIndex('input', '明細ID'), 0);
  assert.throws(() => colIndex('input', '存在しない'));
});

test('schema: 発注明細入力の納期予定月は文字の列（シートで日付に変えない）', () => {
  assert.ok(require('../src/core/schema.js').SHEETS.input.text.includes('納期予定月'));
});
