const test = require('node:test');
const assert = require('node:assert');
const { whoIs, isAdmin, canSeeBrand, shipLineBrand, normEmail } = require('../src/core/staff.js');
const { SHEETS } = require('../src/core/schema.js');

test('staff: 担当マスタのシート定義', () => {
  assert.deepStrictEqual([SHEETS.mStaff.name, SHEETS.mStaff.key, SHEETS.mStaff.headers], ['担当マスタ', 'メール', ['メール', '名前', '役割', 'ブランド', 'SlackメンバーID']]);
});
test('staff: 大文字・空白が違っても同じ人', () => {
  const rows = [{ メール: ' Yoshimi@AI-robotics.co.jp ', 名前: '吉見', 役割: '商品担当', ブランド: 'Yunth', SlackメンバーID: 'U1' }];
  assert.strictEqual(whoIs('yoshimi@ai-robotics.co.jp', rows).name, '吉見');
  assert.strictEqual(whoIs(' YOSHIMI@ai-robotics.co.jp', rows).slackId, 'U1');
  assert.strictEqual(whoIs('nobody@ai-robotics.co.jp', rows), null);
  assert.strictEqual(whoIs('', rows), null);
  assert.strictEqual(normEmail(' A@B '), 'a@b');
});
test('staff: 役割とブランドは | 区切りで複数', () => {
  const p = whoIs('m@x', [{ メール: 'm@x', 役割: '管理|商品担当', ブランド: 'LOEM' }]);
  assert.deepStrictEqual([isAdmin(p), canSeeBrand(p, 'Yunth'), p.brands], [true, true, ['LOEM']]);
});
test('staff: 商品担当は担当ブランドだけ', () => {
  const p = whoIs('y@x', [{ メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth|Straine' }]);
  assert.deepStrictEqual(['Yunth', 'Brighte', 'Straine'].map(b => canSeeBrand(p, b)), [true, false, true]);
  assert.strictEqual(canSeeBrand(null, 'Yunth'), false);
});
test('staff: 出荷明細のブランドは shipper→仕入先→候補の発注の順', () => {
  const sup = [{ 仕入先コード: 'S-IMN', ブランド: 'Yunth', shipper別名: 'iMINE' }, { 仕入先コード: 'S-MTM', ブランド: '', shipper別名: 'MITMES' }, { 仕入先コード: 'S-KNE', ブランド: 'Yunth|Brighte', shipper別名: 'KANAE' }];
  const open = [{ 明細ID: 'PO-1-01', ブランド: 'Brighte' }];
  assert.strictEqual(shipLineBrand({}, { shipper: 'iMINE CO.,LTD' }, sup, open), 'Yunth');
  assert.strictEqual(shipLineBrand({ 明細ID: 'PO-1-01' }, { shipper: 'MITMES' }, sup, open), 'Brighte');
  assert.strictEqual(shipLineBrand({ 明細ID: 'PO-1-01' }, { shipper: 'KANAE' }, sup, open), 'Brighte');
  assert.strictEqual(shipLineBrand({ 候補: 'PO-1-01' }, { shipper: '' }, sup, open), 'Brighte');
  assert.strictEqual(shipLineBrand({}, { shipper: 'MITMES' }, sup, open), '');
});
