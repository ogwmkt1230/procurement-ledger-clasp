const test = require('node:test');
const assert = require('node:assert');
const { orderFormToRows, orderFormKey, orderEditToChanges, statusChange } = require('../src/core/orderForm.js');
const { whoIs } = require('../src/core/staff.js');

const yunth = whoIs('y@x', [{ メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth' }]);
const masters = { kinds: [{ 種別: '商品', 会計区分: '商品原価' }, { 種別: '資材', 会計区分: '貯蔵品' }] };
const now = new Date(2026, 11, 3);
const item = (o = {}) => Object.assign({ 商品コード: 'A', 品名: 'セラム', 種別: '商品', 単価: 100, 仕入先単位: '', 入数: '', 数量: 10, 納期予定月: '2027/02' }, o);
const form = (o = {}) => Object.assign({ ブランド: 'Yunth', 仕入先コード: 'S-KNE', 発注日: '2026-12-03', 稟議AP: 'AP1', 通貨: '円', 換算レート: '', 支払条件: '', items: [item()] }, o);

test('orderForm: 新しい発注は既存と同じ仕入先・日・APでも別の発注ID', () => {
  const r = orderFormToRows(form({ items: [item(), item({ 商品コード: 'B' })] }), yunth, masters, ['PO-2612-001'], now);
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.rows.map(x => [x.発注ID, x.明細ID]), [['PO-2612-002', 'PO-2612-002-01'], ['PO-2612-002', 'PO-2612-002-02']]);
});
test('orderForm: 発注IDの月は発注日の月', () => {
  const r = orderFormToRows(form({ 発注日: '2026-11-28' }), yunth, masters, [], now);
  assert.strictEqual(r.rows[0].発注ID, 'PO-2611-001');
  assert.ok(r.rows[0].発注日 instanceof Date);
});
test('orderForm: 通貨・レートは上の欄が初期値で行ごとに直せる', () => {
  const r = orderFormToRows(form({ 通貨: 'ドル', 換算レート: 150, items: [item(), item({ 換算レート: 152 })] }), yunth, masters, [], now);
  assert.deepStrictEqual(r.rows.map(x => [x.通貨, x.換算レート]), [['ドル', 150], ['ドル', 152]]);
});
test('orderForm: 担当外ブランド・品目なし・数量なしはエラーで行を返さない', () => {
  assert.deepStrictEqual(orderFormToRows(form({ ブランド: 'Brighte' }), yunth, masters, [], now).errors, ['このブランドは担当外です']);
  assert.deepStrictEqual(orderFormToRows(form({ items: [] }), yunth, masters, [], now).errors, ['品目がありません']);
  const bad = orderFormToRows(form({ items: [item({ 数量: '' })] }), yunth, masters, [], now);
  assert.ok(bad.errors[0].startsWith('1行目: 数量不正'));
  assert.deepStrictEqual(bad.rows, []);
  assert.ok(orderFormToRows(form({ 通貨: 'ドル' }), yunth, masters, [], now).errors[0].includes('換算レート未入力'));
  assert.ok(orderFormToRows(form({ 発注日: '' }), yunth, masters, [], now).errors[0].includes('発注日'));
});
test('orderForm: 金額・会計区分はシートと同じ関数', () => {
  const x = orderFormToRows(form({ items: [item({ 単価: 664, 数量: 100 })] }), yunth, masters, [], now).rows[0];
  assert.deepStrictEqual([x['金額(円)'], x.会計区分, x.状態, x.要確認], [66400, '商品原価', '発注中', '']);
});
test('orderForm: 品名だけ（商品マスタに無い品）でも入る', () => {
  const x = orderFormToRows(form({ items: [item({ 商品コード: '', 品名: '新しい箱', 種別: '資材' })] }), yunth, masters, [], now).rows[0];
  assert.deepStrictEqual([x.商品コード, x.品名, x.会計区分], ['', '新しい箱', '貯蔵品']);
});
test('orderForm: 同じ内容のキーは同じ（二度押しの検出）', () => {
  assert.strictEqual(orderFormKey(form()), orderFormKey(form()));
  assert.notStrictEqual(orderFormKey(form()), orderFormKey(form({ items: [item({ 数量: 11 })] })));
});
test('orderForm: 状態は取消と完了だけ', () => {
  assert.deepStrictEqual(statusChange({ 明細ID: 'PO-1-01' }, '完了').changes, { 状態: '完了' });
  assert.deepStrictEqual(statusChange({ 明細ID: 'PO-1-01' }, '取消').changes, { 状態: '取消' });
  assert.ok(statusChange({ 明細ID: 'PO-1-01' }, '発注中').error);
});

const current = [
  { 明細ID: 'PO-2612-002-01', 発注ID: 'PO-2612-002', ブランド: 'Yunth', 仕入先コード: 'S-KNE', 発注日: new Date(2026, 11, 3), 稟議AP: 'AP1', 通貨: 'ドル', 換算レート: 150, 支払条件: '', 種別: '商品', 商品コード: 'A', 品名: 'セラム', 単価: 1, 仕入先単位: '', 入数: '', 数量: 10, '金額(円)': 1500, 会計区分: '商品原価', 納期予定月: '2027/02', 状態: '発注中', メモ: '', 要確認: '' },
  { 明細ID: 'PO-2612-002-02', 発注ID: 'PO-2612-002', ブランド: 'Yunth', 仕入先コード: 'S-KNE', 発注日: new Date(2026, 11, 3), 稟議AP: 'AP1', 通貨: 'ドル', 換算レート: 152, 支払条件: '', 種別: '商品', 商品コード: 'B', 品名: 'クリーム', 単価: 1, 仕入先単位: '', 入数: '', 数量: 10, '金額(円)': 1520, 会計区分: '商品原価', 納期予定月: '2027/02', 状態: '発注中', メモ: '', 要確認: '' },
];
const editForm = (o = {}) => Object.assign({ 発注ID: 'PO-2612-002', ブランド: 'Yunth', 仕入先コード: 'S-KNE', 発注日: '2026-12-03', 稟議AP: 'AP1', 通貨: 'ドル', 換算レート: 150, 支払条件: '',
  items: [Object.assign({}, current[0]), Object.assign({}, current[1])] }, o);

test('orderForm: 直すと変わった列だけ。行ごとのレートは上の欄で上書きしない', () => {
  const f = editForm(); f.items[0].数量 = 20;
  const r = orderEditToChanges(f, current, yunth, masters);
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.changes, [{ 明細ID: 'PO-2612-002-01', changes: { 数量: 20, '金額(円)': 3000 } }]);
  assert.deepStrictEqual(r.adds, []);
});
test('orderForm: 品目を足すと同じ発注IDの次の枝番', () => {
  const f = editForm(); f.items.push(item({ 商品コード: 'C', 単価: 2, 数量: 5, 換算レート: '' }));
  const r = orderEditToChanges(f, current, yunth, masters);
  assert.deepStrictEqual(r.adds.map(x => [x.明細ID, x.発注ID, x.換算レート, x['金額(円)']]), [['PO-2612-002-03', 'PO-2612-002', 150, 1500]]);
});
test('orderForm: 上の欄（稟議AP）を直すと全行に入る', () => {
  const r = orderEditToChanges(editForm({ 稟議AP: 'AP2' }), current, yunth, masters);
  assert.deepStrictEqual(r.changes.map(c => c.changes), [{ 稟議AP: 'AP2' }, { 稟議AP: 'AP2' }]);
});
test('orderForm: 担当外の発注・存在しない明細IDは直せない', () => {
  const brighte = whoIs('b@x', [{ メール: 'b@x', 役割: '商品担当', ブランド: 'Brighte' }]);
  assert.deepStrictEqual(orderEditToChanges(editForm(), current, brighte, masters).errors, ['このブランドは担当外です']);
  const f = editForm(); f.items[0].明細ID = 'PO-9-01';
  assert.ok(orderEditToChanges(f, current, yunth, masters).errors[0].includes('PO-9-01'));
});

const { orderAddKey } = require('../src/core/orderForm.js');
test('orderForm: 画面が送らない列（メモ・行の支払条件・触っていない納期予定月）は変えない', () => {
  const cur = current.map(r => Object.assign({}, r, { メモ: '移行: 管理No.12', 支払条件: 'T/T', 納期予定月: '未定' }));
  const f = editForm({ 支払条件: 'L/C' });
  f.items = cur.map(r => { const o = Object.assign({}, r); delete o.メモ; delete o.支払条件; delete o.納期予定月; return o; });
  f.items[0].数量 = 20;
  const r = orderEditToChanges(f, cur, yunth, masters);
  assert.deepStrictEqual(r.changes, [{ 明細ID: 'PO-2612-002-01', changes: { 数量: 20, '金額(円)': 3000 } }]);
});
test('orderForm: 品目の追加のキーは発注IDと足す品目で決まる（二度押しの検出）', () => {
  const f = editForm(); f.items.push(item({ 商品コード: 'C' }));
  assert.strictEqual(orderAddKey('PO-2612-002', f), orderAddKey('PO-2612-002', JSON.parse(JSON.stringify(f))));
  assert.notStrictEqual(orderAddKey('PO-2612-002', f), orderAddKey('PO-2612-003', f));
  assert.strictEqual(orderAddKey('PO-2612-002', editForm()), '');
});
