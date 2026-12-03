const test = require('node:test');
const assert = require('node:assert');
const { receiptDay, batchReceiptChanges, receiptDetailChanges, unplannedReceiptRow, canReceive } = require('../src/core/receiptForm.js');
const { whoIs } = require('../src/core/staff.js');

const staff = [{ メール: 'megu@ai-robotics.co.jp', 役割: '入荷' }, { メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth' }];
const megu = whoIs('megu@ai-robotics.co.jp', staff), yunth = whoIs('y@x', staff);
const d = (y, m, day) => new Date(y, m - 1, day);
const dd = d(2026, 12, 1), now = d(2026, 12, 3);
const R = (id, extra) => Object.assign({ 入荷ID: id, 明細ID: 'PO-1-01', 便ID: 'SH-1', 入荷予定日: d(2026, 12, 1), 予定数: 11141, 納品場所: 'P1', 入荷日: '', 実績数: '', 賞味期限: '', 確認者: '' }, extra);
const receipts = [R('RC-2612-001'), R('RC-2612-002', { 入荷予定日: d(2026, 11, 28), 明細ID: 'PO-2-01' }), R('RC-2612-003', { 入荷予定日: d(2026, 12, 5) }), R('RC-DONE', { 実績数: 10 }), R('RC-NOPLAN', { 入荷予定日: '' })];
const lines = [{ 明細ID: 'PO-1-01', 品名: 'VAマスク', ブランド: 'Yunth', 状態: '発注中' }, { 明細ID: 'PO-2-01', 品名: 'VCセラム', ブランド: 'Brighte', 状態: '発注中' }, { 明細ID: 'PO-3-01', 品名: '取消品', ブランド: 'LOEM', 状態: '取消' }];

test('receipt: その日と遅れているものが並び、遅れが先', () => {
  assert.deepStrictEqual(receiptDay(dd, receipts, lines).rows.map(r => [r.入荷ID, r.遅れ, r.品名]), [['RC-2612-002', true, 'VCセラム'], ['RC-2612-001', false, 'VAマスク']]);
});
test('receipt: まとめて入れると入荷日・実績数・賞味期限・確認者が入る', () => {
  const r = batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: '11,141', 賞味期限: '2028/11' }], megu, receipts);
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.changes, [{ 入荷ID: 'RC-2612-001', changes: { 入荷日: dd, 実績数: 11141, 賞味期限: '2028/11', 確認者: 'megu@ai-robotics.co.jp' } }]);
});
test('receipt: 実績数の検査', () => {
  assert.deepStrictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: -1 }], megu, receipts).errors, ['RC-2612-001: 実績数が正しくありません']);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 'abc' }], megu, receipts).errors.length, 1);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: '' }], megu, receipts).errors.length, 1);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 0 }], megu, receipts).errors.length, 0);
  const big = batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 30000 }], megu, receipts);
  assert.deepStrictEqual([big.confirms.length, big.changes.length], [1, 0]);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 30000 }], megu, receipts, true).changes.length, 1);
  assert.deepStrictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-DONE', 実績数: 1 }], megu, receipts).errors, ['RC-DONE: 入荷済みです']);
  assert.deepStrictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-X', 実績数: 1 }], megu, receipts).errors, ['RC-X: 入荷の行が見つかりません']);
});
test('receipt: 入荷の担当と管理だけ', () => {
  assert.deepStrictEqual([canReceive(megu), canReceive(yunth)], [true, false]);
  assert.ok(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 1 }], yunth, receipts).errors[0].includes('入荷の担当'));
});
test('receipt: 詳細は決まった列だけ書く', () => {
  const r = receiptDetailChanges('RC-DONE', { 納品書日付: '2026-12-01', 納品書単価: '664', 品質コード: 'A', 入荷日: 'x' }, megu, receipts);
  assert.deepStrictEqual(r, { changes: { 納品書日付: d(2026, 12, 1), 納品書単価: 664, 品質コード: 'A' }, errors: [] });
  assert.ok(receiptDetailChanges('RC-X', {}, megu, receipts).errors.length);
});
test('receipt: 予定にない入荷は便IDなしの行', () => {
  const r = unplannedReceiptRow({ 明細ID: 'PO-1-01', 入荷日: '2026-12-02', 実績数: 500 }, megu, lines, ['RC-2612-001'], now);
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual([r.row.入荷ID, r.row.明細ID, r.row.便ID, r.row.入荷日, r.row.実績数, r.row.確認者], ['RC-2612-002', 'PO-1-01', '', d(2026, 12, 2), 500, 'megu@ai-robotics.co.jp']);
  assert.ok(unplannedReceiptRow({ 明細ID: 'PO-3-01', 入荷日: '2026-12-02', 実績数: 1 }, megu, lines, [], now).errors.length, '取消の発注');
  assert.ok(unplannedReceiptRow({ 明細ID: 'PO-1-01', 入荷日: '', 実績数: 1 }, megu, lines, [], now).errors.length, '入荷日なし');
});
