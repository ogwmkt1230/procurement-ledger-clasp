const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const files = ['core', 'gas'].flatMap(d => fs.readdirSync(path.join(__dirname, '../src', d)).filter(f => f.endsWith('.js')).map(f => path.join(__dirname, '../src', d, f)));

test('gas: トップレベル関数名が全ファイルで重複しない', () => {
  const seen = {};
  for (const f of files) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/^function\s+([\w$぀-鿿]+)/gm)) {
      assert.ok(!seen[m[1]], `${m[1]} が ${seen[m[1]]} と ${path.basename(f)} で重複`);
      seen[m[1]] = path.basename(f);
    }
  }
});
test('gas: moduleなしの単一スコープで全ファイルが読み込め、主要関数が呼べる', () => {
  const ctx = vm.createContext({ console, Date, Math, JSON, Map, Object, String, Number, Array, RegExp, isNaN, parseInt, Infinity });
  for (const f of files.slice().reverse()) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  assert.strictEqual(vm.runInContext("nextSerialId('PO', new Date(2026,10,1), [])", ctx), 'PO-2611-001');
  assert.strictEqual(vm.runInContext("lineAmountJpy({通貨:'円',単価:2,数量:3})", ctx), 6);
  assert.strictEqual(vm.runInContext("viewBacklogByMonth([], new Map()).headers.length", ctx), 2);
  assert.strictEqual(vm.runInContext("dataRowSpan(1, 5).startRow", ctx), 2);
  // edits.js が orders.js の関数（Node では require）を単一スコープでも使えること
  assert.strictEqual(vm.runInContext("assignInputRangeIds([{発注ID:'',明細ID:'',ブランド:'Yunth',仕入先コード:'S0',発注日:new Date(2026,10,1),稟議AP:'',品名:'VA'}], 0, 1, []).orders[0].発注ID", ctx), 'PO-2611-001');
  assert.strictEqual(vm.runInContext("typeof setupLedger + typeof renderViews + typeof importNxFile + typeof migrateBrand", ctx), 'functionfunctionfunctionfunction');
  assert.strictEqual(vm.runInContext("parseDueMonth('2026/05/01\\n2026/6', null, '2026/11')", ctx), '2026/06');
  assert.strictEqual(vm.runInContext("typeof planTab + typeof reconcileSummary", ctx), 'functionfunction');
  // 第2段階：Web アプリと通知の core が単一スコープで動く（require の代わりにグローバルの関数を使う）
  assert.strictEqual(vm.runInContext("whoIs(' A@x ', [{メール:'a@X', 役割:'管理'}]).roles[0]", ctx), '管理');
  assert.strictEqual(vm.runInContext("orderFormToRows({ブランド:'Yunth',仕入先コード:'S',発注日:'2026-12-03',通貨:'円',items:[{種別:'商品',品名:'x',単価:1,数量:2}]}, {roles:['管理'],brands:[]}, {kinds:[]}, [], new Date()).rows[0].明細ID", ctx), 'PO-2612-001-01');
  assert.strictEqual(vm.runInContext("isBusinessDay(new Date(2026,11,5))", ctx), false);
  assert.strictEqual(vm.runInContext("buildAlerts({lines:[{明細ID:'P-01',ブランド:'',状態:'発注中',要確認:'x'}]}, [{メール:'m',役割:'管理'}], new Date(2026,11,3), '')[0].sections.length", ctx), 2);
  assert.strictEqual(vm.runInContext("typeof doGet + typeof webSaveOrder + typeof webConfirm + typeof webRecordReceipts + typeof webAddPayment + typeof sendMorningAlerts", ctx), 'functionfunctionfunctionfunctionfunctionfunction');
});
