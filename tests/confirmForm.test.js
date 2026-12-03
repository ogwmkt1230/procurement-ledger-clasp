const test = require('node:test');
const assert = require('node:assert');
const { shipmentsToConfirm, confirmView, confirmChanges, unconfirmChanges, isAwaitingConfirm } = require('../src/core/confirmForm.js');
const { whoIs } = require('../src/core/staff.js');

const staff = [{ メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth' }, { メール: 'b@x', 役割: '商品担当', ブランド: 'Brighte' }, { メール: 'm@x', 役割: '管理' }];
const yunth = whoIs('y@x', staff), brighte = whoIs('b@x', staff), admin = whoIs('m@x', staff);
const L = (id, brand, sup, qty, extra) => Object.assign({ 明細ID: id, 発注ID: id.slice(0, -3), ブランド: brand, 仕入先コード: sup, 商品コード: '', 品名: 'マスク', 数量: qty, 状態: '発注中', 納期予定月: '2027/01' }, extra);
const SL = (id, ship, qty, extra) => Object.assign({ 出荷明細ID: id, 便ID: ship, コンテナNO: 'C1', 品目テキスト: 'マスク：' + qty, 数量: qty, 配達予定日: new Date(2026, 11, 10), 配達先コード: 'P1', 明細ID: '', 紐付状態: '未紐付', 候補: '' }, extra);
const data = () => ({
  shipments: [{ 便ID: 'SH-1', shipper: 'iMINE', 発地: '仁川', ETA: new Date(2026, 11, 8) }, { 便ID: 'SH-MIX', shipper: 'MIXCO', 発地: '上海', ETA: '' }, { 便ID: 'SH-DONE', shipper: 'iMINE' }],
  shipLines: [SL('SH-1-01', 'SH-1', 100), SL('SH-1-02', 'SH-1', 80),
    SL('SH-MIX-01', 'SH-MIX', 10, { 候補: 'PO-Y-01(50)' }), SL('SH-MIX-02', 'SH-MIX', 10, { 候補: 'PO-B-01(50)' }),
    SL('SH-DONE-01', 'SH-DONE', 5, { 明細ID: 'PO-Y-01', 紐付状態: '確定' })],
  lines: [L('PO-Y-01', 'Yunth', 'S-IMN', 150), L('PO-B-01', 'Brighte', 'S-MIX', 100)],
  receipts: [],
  suppliers: [{ 仕入先コード: 'S-IMN', ブランド: 'Yunth', shipper別名: 'iMINE' }, { 仕入先コード: 'S-MIX', ブランド: 'Yunth|Brighte', shipper別名: 'MIXCO' }],
  items: [],
});
const opened = (d, ship) => d.shipLines.filter(s => s.便ID === ship).map(s => ({ 出荷明細ID: s.出荷明細ID, 数量: s.数量, 品目テキスト: s.品目テキスト }));

test('confirm: 担当ブランドの未確定の行がある便だけ', () => {
  assert.deepStrictEqual(shipmentsToConfirm(yunth, data()).map(s => [s.便ID, s.行数]), [['SH-1', 2], ['SH-MIX', 1]]);
  assert.deepStrictEqual(shipmentsToConfirm(brighte, data()).map(s => s.便ID), ['SH-MIX']);
  assert.deepStrictEqual(shipmentsToConfirm(admin, data()).map(s => s.便ID), ['SH-1', 'SH-MIX']);
});
test('confirm: 候補1位が最初から選ばれ、便の合計と発注の残が並ぶ', () => {
  const v = confirmView('SH-1', yunth, data());
  assert.deepStrictEqual(v.rows.map(r => r.選択), ['PO-Y-01', 'PO-Y-01']);
  assert.deepStrictEqual(v.合計, [{ 明細ID: 'PO-Y-01', 品名: 'マスク', 便の合計: 180, 発注の残: 150, 超過: true }]);
  assert.strictEqual(v.便.shipper, 'iMINE');
});
test('confirm: 開いたあとで数量が変わっていたら止める', () => {
  const d = data(), op = opened(d, 'SH-1');
  d.shipLines[0].数量 = 99;
  assert.strictEqual(confirmChanges('SH-1', [{ 出荷明細ID: 'SH-1-01', 明細ID: 'PO-Y-01' }], op, yunth, d).error, '台帳が更新されました。開き直してください');
  const d2 = data(), op2 = opened(d2, 'SH-1'); d2.shipLines.splice(1, 1);
  assert.strictEqual(confirmChanges('SH-1', [{ 出荷明細ID: 'SH-1-01', 明細ID: 'PO-Y-01' }], op2, yunth, d2).error, '台帳が更新されました。開き直してください');
});
test('confirm: 残を超えると注意を出すが確定はする。空の選択は確定しない', () => {
  const d = data();
  const r = confirmChanges('SH-1', [{ 出荷明細ID: 'SH-1-01', 明細ID: 'PO-Y-01' }, { 出荷明細ID: 'SH-1-02', 明細ID: 'PO-Y-01' }], opened(d, 'SH-1'), yunth, d);
  assert.strictEqual(r.error, null);
  assert.deepStrictEqual(r.changes, [{ 出荷明細ID: 'SH-1-01', changes: { 明細ID: 'PO-Y-01', 紐付状態: '確定' } }, { 出荷明細ID: 'SH-1-02', changes: { 明細ID: 'PO-Y-01', 紐付状態: '確定' } }]);
  assert.match(r.warnings[0], /PO-Y-01: 残 150 を 30 超えます/);
  assert.deepStrictEqual(confirmChanges('SH-1', [{ 出荷明細ID: 'SH-1-01', 明細ID: '' }], opened(d, 'SH-1'), yunth, d).changes, []);
});
test('confirm: 複数ブランドの便では自分のブランドの行だけ', () => {
  const d = data();
  assert.deepStrictEqual(confirmView('SH-MIX', yunth, d).rows.map(r => r.出荷明細ID), ['SH-MIX-01']);
  assert.ok(confirmChanges('SH-MIX', [{ 出荷明細ID: 'SH-MIX-02', 明細ID: 'PO-B-01' }], opened(d, 'SH-MIX'), yunth, d).error);
  assert.ok(confirmChanges('SH-MIX', [{ 出荷明細ID: 'SH-MIX-01', 明細ID: 'PO-B-01' }], opened(d, 'SH-MIX'), yunth, d).error, '担当外の発注には結べない');
});
test('confirm: 確定のやり直しは明細IDを空にして未紐付', () => {
  assert.deepStrictEqual(unconfirmChanges('SH-DONE-01', yunth, data()), { changes: { 明細ID: '', 紐付状態: '未紐付' }, error: null });
  assert.ok(unconfirmChanges('SH-DONE-01', brighte, data()).error);
  assert.ok(unconfirmChanges('SH-1-01', yunth, data()).error);
});
test('confirm: 14日ルールの判定', () => {
  const t = new Date(2026, 10, 27);
  const s = SL('A', 'SH', 1, { 配達予定日: new Date(2026, 10, 1) });
  assert.strictEqual(isAwaitingConfirm(s, t, '', {}), true);
  assert.strictEqual(isAwaitingConfirm(Object.assign({}, s, { 紐付状態: '確定', 明細ID: 'X' }), t, '', {}), false);
  assert.strictEqual(isAwaitingConfirm(s, t, '2026/11/05', {}), false);
  assert.strictEqual(isAwaitingConfirm(Object.assign({}, s, { 品目テキスト: '', 数量: '' }), t, '', { SH: true }), false);
});

test('confirm: 開いたあとで別の所で確定されていたら止める（上書きしない）', () => {
  const d = data();
  const op = confirmView('SH-1', yunth, d).rows.map(r => ({ 出荷明細ID: r.出荷明細ID, 数量: r.数量, 品目テキスト: r.品目テキスト, 明細ID: r.明細ID, 紐付状態: r.紐付状態 }));
  d.shipLines[0].明細ID = 'PO-Y-01'; d.shipLines[0].紐付状態 = '確定';
  assert.strictEqual(confirmChanges('SH-1', [{ 出荷明細ID: 'SH-1-01', 明細ID: 'PO-Y-01' }], op, yunth, d).error, '台帳が更新されました。開き直してください');
});
