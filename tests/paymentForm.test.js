const test = require('node:test');
const assert = require('node:assert');
const { paymentView, newPaymentRow, remitChanges } = require('../src/core/paymentForm.js');
const { whoIs } = require('../src/core/staff.js');

const yunth = whoIs('y@x', [{ メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth' }]);
const d = (y, m, day) => new Date(y, m - 1, day);
const dd = d(2026, 12, 10), now = d(2026, 12, 3);
const orders = [{ 発注ID: 'PO-Y-1', ブランド: 'Yunth', 仕入先コード: 'S-KNE', 稟議AP: 'AP1', 通貨: 'ドル' }, { 発注ID: 'PO-B-1', ブランド: 'Brighte', 稟議AP: 'AP2' }];
const pays = [{ 支払ID: 'PY-2612-001', 発注ID: 'PO-Y-1', 明細ID: '', 区分: '前金', 予定日: d(2026, 12, 5), 金額外貨: 100, 金額円: 15000, 送金日: '', 稟議AP: 'AP1' }, { 支払ID: 'PY-2612-002', 発注ID: 'PO-B-1', 区分: '前金', 予定日: dd, 金額円: 1, 送金日: '' }];

test('payment: 担当外の発注は見られない', () => {
  assert.ok(paymentView('PO-B-1', yunth, orders, pays).error);
  assert.ok(paymentView('PO-X', yunth, orders, pays).error);
});
test('payment: 発注の支払の予定と実績が並ぶ', () => {
  const v = paymentView('PO-Y-1', yunth, orders, pays);
  assert.strictEqual(v.error, null);
  assert.deepStrictEqual(v.rows.map(r => [r.支払ID, r.区分, r.金額円]), [['PY-2612-001', '前金', 15000]]);
  assert.strictEqual(v.発注.稟議AP, 'AP1');
});
test('payment: 区分は前金・中間金・後金だけ、予定日と金額円は必須', () => {
  assert.ok(newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '手付', 予定日: dd, 金額円: 1 }, yunth, orders, [], now).errors.length);
  assert.ok(newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '前金', 金額円: 1 }, yunth, orders, [], now).errors.length);
  assert.ok(newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '前金', 予定日: dd, 金額円: 'x' }, yunth, orders, [], now).errors.length);
  assert.deepStrictEqual(newPaymentRow({ 発注ID: 'PO-B-1', 区分: '前金', 予定日: dd, 金額円: 1 }, yunth, orders, [], now).errors, ['このブランドは担当外です']);
});
test('payment: 支払IDは既存の次番、稟議APは発注から', () => {
  const r = newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '後金', 予定日: '2026-12-10', 金額円: '100', 金額外貨: '' }, yunth, orders, ['PY-2612-001'], now);
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual([r.row.支払ID, r.row.稟議AP, r.row.予定日, r.row.金額円, r.row.送金日], ['PY-2612-002', 'AP1', dd, 100, '']);
});
test('payment: 送金日を入れる', () => {
  assert.deepStrictEqual(remitChanges('PY-2612-001', '2026-12-10', yunth, pays, orders), { changes: { 送金日: dd }, errors: [] });
  assert.ok(remitChanges('PY-2612-002', dd, yunth, pays, orders).errors.length);
  assert.ok(remitChanges('PY-2612-001', 'abc', yunth, pays, orders).errors.length);
});
