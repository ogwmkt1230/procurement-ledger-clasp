const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '../src/gas');
const htmls = fs.readdirSync(dir).filter(f => f.startsWith('web_') && f.endsWith('.html'));
const server = fs.readFileSync(path.join(dir, 'webapp.js'), 'utf8');

test('webapp: 画面が読み込む部品のファイルがある', () => {
  const index = fs.readFileSync(path.join(dir, 'web_index.html'), 'utf8');
  const parts = [...index.matchAll(/include_\('([\w]+)'\)/g)].map(m => m[1]);
  assert.deepStrictEqual(parts, ['web_order', 'web_confirm', 'web_receipt', 'web_payment']);
  for (const p of parts) assert.ok(htmls.includes(p + '.html'), p);
});
test('webapp: 画面から呼ぶサーバー関数がすべて webapp.js にある', () => {
  const called = new Set(htmls.flatMap(f => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/call\('(\w+)'/g)].map(m => m[1])));
  assert.ok(called.size >= 15);
  for (const fn of called) assert.match(server, new RegExp('^function ' + fn + '\\(', 'm'), fn);
});
test('webapp: clasp はサブフォルダ名つきでファイルを置くので、HTML は gas/ つきの名前でも引ける', () => {
  assert.match(server, /'gas\/' \+ name/);
});
