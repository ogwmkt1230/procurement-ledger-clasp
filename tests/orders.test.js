const test = require('node:test');
const assert = require('node:assert');
const { assignOrderIds, lineAmountJpy, accountingClass, validateInputRow, toOrderRecords, orderGroupKey } = require('../src/core/orders.js');

const d = new Date(2026, 10, 5);
const base = { ブランド: 'Yunth', 仕入先コード: 'S-IM', 発注日: d, 稟議AP: 'AP11020', 種別: '商品', 数量: 10, 通貨: '円', 単価: 100 };

test('orders: 同じキーは同じ発注ID、別APは別発注', () => {
  const out = assignOrderIds([{ ...base }, { ...base }, { ...base, 稟議AP: 'AP9' }], []);
  assert.deepStrictEqual(out.map(r => r.明細ID), ['PO-2611-001-01', 'PO-2611-001-02', 'PO-2611-002-01']);
  assert.deepStrictEqual(out.map(r => r.発注ID), ['PO-2611-001', 'PO-2611-001', 'PO-2611-002']);
});
test('orders: 既存IDの行は変えない', () => {
  const out = assignOrderIds([{ ...base, 明細ID: 'PO-2610-005-01', 発注ID: 'PO-2610-005' }], []);
  assert.strictEqual(out[0].明細ID, 'PO-2610-005-01');
});
test('orders: 既存発注に同キーの行が来たら枝番を続ける', () => {
  const rows = [{ ...base, 明細ID: 'PO-2611-001-01', 発注ID: 'PO-2611-001' }, { ...base, 明細ID: 'PO-2611-001-02', 発注ID: 'PO-2611-001' }, { ...base }];
  const out = assignOrderIds(rows, ['PO-2611-001']);
  assert.strictEqual(out[2].明細ID, 'PO-2611-001-03');
});
test('orders: 金額 円', () => assert.strictEqual(lineAmountJpy({ 通貨: '円', 単価: 616, 数量: 18710 }), 11525360));
test('orders: 金額 ウォン', () => assert.strictEqual(lineAmountJpy({ 通貨: 'ウォン', 単価: 940, 数量: 600000, 換算レート: 0.11 }), 62040000));
test('orders: 金額 レート空はnull', () => assert.strictEqual(lineAmountJpy({ 通貨: 'ドル', 単価: 10, 数量: 5, 換算レート: '' }), null));
test('orders: 金額 入数あり', () => assert.strictEqual(lineAmountJpy({ 通貨: '円', 単価: 4000, 入数: 4, 数量: 100 }), 100000));
test('orders: 検証 レート未入力', () => assert.ok(validateInputRow({ ...base, 通貨: 'ドル', 換算レート: '' }).includes('換算レート未入力')));
test('orders: 検証 数量不正', () => {
  assert.ok(validateInputRow({ ...base, 数量: 0 }).includes('数量不正'));
  assert.ok(validateInputRow({ ...base, 数量: 'abc' }).includes('数量不正'));
});
test('orders: 検証 必須', () => assert.ok(validateInputRow({ ...base, 種別: '' }).includes('必須項目未入力: 種別')));
test('orders: 検証 正常は空', () => assert.deepStrictEqual(validateInputRow(base), []));
test('orders: 会計区分', () => {
  const m = [{ 種別: '金型', 会計区分: '固定資産' }, { 種別: '商品', 会計区分: '商品原価' }];
  assert.strictEqual(accountingClass('金型', m), '固定資産');
  assert.strictEqual(accountingClass('謎', m), '要確認');
});
test('orders: 会計区分 仕入先コードの行が既定より優先（行の順番によらない）', () => {
  const m = [{ 種別: '開発費', 会計区分: '費用', 仕入先コード: '' }, { 種別: '開発費', 会計区分: '商品原価', 仕入先コード: 'S-IMN' }];
  for (const master of [m, m.slice().reverse()]) {
    assert.strictEqual(accountingClass('開発費', master, 'S-IMN'), '商品原価');
    assert.strictEqual(accountingClass('開発費', master, 'S-MTM'), '費用');
    assert.strictEqual(accountingClass('開発費', master), '費用');
  }
});
test('orders: 会計区分 既定の行が無く仕入先も違えば要確認', () => {
  const m = [{ 種別: '開発費', 会計区分: '商品原価', 仕入先コード: 'S-IMN' }];
  assert.strictEqual(accountingClass('開発費', m, 'S-MTM'), '要確認');
  assert.strictEqual(accountingClass('開発費', m), '要確認');
});
test('orders: 会計区分 会計区分が空の行は飛ばす', () => {
  const m = [{ 種別: '開発費', 会計区分: '', 仕入先コード: 'S-IMN' }, { 種別: '開発費', 会計区分: '費用', 仕入先コード: '' }];
  assert.strictEqual(accountingClass('開発費', m, 'S-IMN'), '費用');
});
test('orders: 会計区分 前後の空白は無視（マスタ側も明細側も）', () => {
  const m = [{ 種別: '開発費 ', 会計区分: ' 商品原価', 仕入先コード: ' S-IMN ' }];
  assert.strictEqual(accountingClass('開発費', m, 'S-IMN'), '商品原価');
  assert.strictEqual(accountingClass('開発費 ', m, ' S-IMN'), '商品原価');
});
test('orders: 会計区分 数値のセルでも止まらない', () => {
  const m = [{ 種別: '開発費', 会計区分: '費用', 仕入先コード: '' }, { 種別: '開発費', 会計区分: '商品原価', 仕入先コード: 123 }];
  assert.strictEqual(accountingClass('開発費', m, '123'), '商品原価');
  assert.strictEqual(accountingClass('開発費', m, 123), '商品原価');
});
test('orders: 会計区分 会計区分が空の既定行しか無ければ要確認', () => {
  assert.strictEqual(accountingClass('開発費', [{ 種別: '開発費', 会計区分: '' }]), '要確認');
});
test('orders: toOrderRecords はキーごとに1件', () => {
  const rows = assignOrderIds([{ ...base }, { ...base }, { ...base, 稟議AP: 'AP9' }], []);
  const o = toOrderRecords(rows);
  assert.strictEqual(o.length, 2);
  assert.strictEqual(o[0].発注ID, 'PO-2611-001');
  assert.strictEqual(o[0].稟議AP, 'AP11020');
});
test('orders: groupKey', () => assert.strictEqual(orderGroupKey(base), 'S-IM|2026-11-05|AP11020'));

const noDateNoAp = (extra) => ({ ...base, 発注日: '', 稟議AP: '', 仕入先コード: 'S-TOA', ...extra });

test('orders: 発注日も稟議APも空の行は、移行の管理No.が違えば別の発注', () => {
  const rows = ['31', '68', '69', '70'].map(n => noDateNoAp({ メモ: '移行: 管理No.' + n }));
  const out = assignOrderIds(rows, []);
  assert.strictEqual(new Set(out.map(r => r.発注ID)).size, 4);
  assert.ok(out.every(r => /-01$/.test(r.明細ID)));
});
test('orders: 発注日も稟議APも空でも、同じブランド・仕入先・管理No.の行は同じ発注', () => {
  const out = assignOrderIds([noDateNoAp({ メモ: '移行: 管理No.22' }), noDateNoAp({ メモ: '移行: 管理No.22' }), noDateNoAp({ メモ: '移行: 管理No.22' })], []);
  assert.strictEqual(new Set(out.map(r => r.発注ID)).size, 1);
  assert.deepStrictEqual(out.map(r => r.明細ID.slice(-2)), ['01', '02', '03']);
});
test('orders: 管理No.が同じでもブランドが違えば別の発注', () => {
  const out = assignOrderIds([noDateNoAp({ ブランド: 'Yunth', メモ: '移行: 管理No.2' }), noDateNoAp({ ブランド: 'Straine', メモ: '移行: 管理No.2' })], []);
  assert.notStrictEqual(out[0].発注ID, out[1].発注ID);
});
test('orders: 発注日も稟議APも管理No.も無い行は1行ずつ別の発注（既存の行ともまとめない）', () => {
  const existing = noDateNoAp({ 明細ID: 'PO-2611-001-01', 発注ID: 'PO-2611-001' });
  const out = assignOrderIds([existing, noDateNoAp({}), noDateNoAp({})], ['PO-2611-001']);
  assert.strictEqual(new Set(out.map(r => r.発注ID)).size, 3);
});
test('orders: 稟議APだけある行は今までどおりAPでまとめる', () => {
  const out = assignOrderIds([noDateNoAp({ 稟議AP: 'AP11221', メモ: '移行: 管理No.86' }), noDateNoAp({ 稟議AP: 'AP11221', メモ: '移行: 管理No.87' })], []);
  assert.strictEqual(out[0].発注ID, out[1].発注ID);
});

const { accountingClassUpdates } = require('../src/core/orders.js');
const kindsA = [{ 種別: '商品', 会計区分: '商品原価' }, { 種別: '開発費', 会計区分: '費用' }, { 種別: '開発費', 会計区分: '商品原価', 仕入先コード: 'S-IMN' }];

test('orders: 種別マスタが変わったら、入力済みの明細の会計区分の差分だけを返す', () => {
  const rows = [
    { 明細ID: 'PO-1-01', 種別: '開発費', 仕入先コード: 'S-TOA', 会計区分: '要確認（経理と確認）' },
    { 明細ID: 'PO-1-02', 種別: '開発費', 仕入先コード: 'S-IMN', 会計区分: '費用' },
    { 明細ID: 'PO-1-03', 種別: '商品', 仕入先コード: 'S-TOA', 会計区分: '商品原価' },
  ];
  assert.deepStrictEqual(accountingClassUpdates(rows, kindsA), [
    { index: 0, 会計区分: '費用' },
    { index: 1, 会計区分: '商品原価' },
  ]);
});
test('orders: 明細IDの無い行（空行・入力途中）は引き直さない', () => {
  const rows = [{ 明細ID: '', 種別: '開発費', 仕入先コード: 'S-TOA', 会計区分: '' }, {}];
  assert.deepStrictEqual(accountingClassUpdates(rows, kindsA), []);
});

const { dueMonthKey } = require('../src/core/orders.js');
test('orders: 納期予定月は文字でも日付でも YYYY/MM、読めなければ空', () => {
  assert.deepStrictEqual([dueMonthKey('2026/12'), dueMonthKey('2026/1'), dueMonthKey(new Date(2026, 11, 1)), dueMonthKey(''), dueMonthKey('未定')], ['2026/12', '2026/01', '2026/12', '', '']);
});
