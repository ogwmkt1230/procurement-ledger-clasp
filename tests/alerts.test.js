const test = require('node:test');
const assert = require('node:assert');
const { buildAlerts, slackText, isBusinessDay } = require('../src/core/alerts.js');

const d = (y, m, day) => new Date(y, m - 1, day);
const today = d(2026, 12, 3);
const staff = [
  { メール: 'y@x', 名前: '吉見', 役割: '商品担当', ブランド: 'Yunth', SlackメンバーID: 'U1' },
  { メール: 'megu@x', 名前: 'めぐ', 役割: '入荷', SlackメンバーID: 'U2' },
  { メール: 'm@x', 名前: 'まこと', 役割: '管理|商品担当', ブランド: 'LOEM', SlackメンバーID: 'U3' },
];
const base = () => ({ shipments: [], shipLines: [], lines: [], receipts: [], payments: [], orders: [], suppliers: [] });
const L = (id, brand, extra) => Object.assign({ 明細ID: id, 発注ID: id.slice(0, -3), ブランド: brand, 品名: '品' + id, 数量: 10, 状態: '発注中', 納期予定月: '2027/03', 要確認: '' }, extra);
const sections = (blocks, name) => (blocks.find(b => b.name === name) || { sections: [] }).sections.map(s => [s.title, s.count]);

test('alerts: やることが無い人は出さない', () => assert.deepStrictEqual(buildAlerts(base(), staff, today, ''), []));
test('alerts: 支払は7日前から、過ぎたものは別。送金済みは出ない', () => {
  const x = base();
  x.orders = [{ 発注ID: 'PO-Y', ブランド: 'Yunth' }];
  x.payments = [
    { 支払ID: 'P1', 発注ID: 'PO-Y', 区分: '前金', 予定日: d(2026, 12, 10), 金額円: 100, 送金日: '' },
    { 支払ID: 'P2', 発注ID: 'PO-Y', 区分: '後金', 予定日: d(2026, 12, 11), 金額円: 100, 送金日: '' },
    { 支払ID: 'P3', 発注ID: 'PO-Y', 区分: '前金', 予定日: d(2026, 12, 1), 金額円: 100, 送金日: '' },
    { 支払ID: 'P4', 発注ID: 'PO-Y', 区分: '前金', 予定日: d(2026, 12, 1), 金額円: 100, 送金日: d(2026, 12, 1) },
  ];
  const b = buildAlerts(x, staff, today, '');
  assert.deepStrictEqual(sections(b, '吉見'), [['支払（7日以内）', 1], ['支払（予定日を過ぎた）', 1]]);
  assert.strictEqual(b.length, 1);
});
test('alerts: 確定待ちは14日ルールと同じで、切替日より前は出ない', () => {
  const x = base();
  x.lines = [L('PO-Y-01', 'Yunth')];
  x.shipLines = [{ 出荷明細ID: 'SH-1-01', 便ID: 'SH-1', 品目テキスト: 'マスク：10', 数量: 10, 配達予定日: d(2026, 11, 1), 明細ID: '', 紐付状態: '候補あり', 候補: 'PO-Y-01(50)' }];
  x.shipments = [{ 便ID: 'SH-1', shipper: '' }];
  assert.deepStrictEqual(sections(buildAlerts(x, staff, today, ''), '吉見'), [['確定待ち', 1]]);
  assert.strictEqual(buildAlerts(x, staff, today, '2026/11/15').length, 0);
});
test('alerts: 担当のいないブランド・決まらない行は管理の人へ、件数も出す', () => {
  const x = base();
  x.lines = [L('PO-S-01', 'Straine', { 要確認: '数量不正' })];
  x.shipLines = [{ 出荷明細ID: 'SH-1-01', 便ID: 'SH-1', 品目テキスト: '謎：10', 数量: 10, 配達予定日: d(2026, 11, 1), 明細ID: '', 紐付状態: '未紐付', 候補: '' }];
  const b = buildAlerts(x, staff, today, '');
  assert.deepStrictEqual(sections(b, 'まこと'), [['確定待ち', 1], ['要確認', 1], ['宛先が決まらなかった項目', 2]]);
  assert.strictEqual(b.find(p => p.name === 'まこと').sections[0].title, '確定待ち');
});
test('alerts: 管理の人も担当ブランドの分は普通に届く（宛先が決まらない扱いにしない）', () => {
  const x = base();
  x.lines = [L('PO-L-01', 'LOEM', { 要確認: '換算レート未入力' })];
  assert.deepStrictEqual(sections(buildAlerts(x, staff, today, ''), 'まこと'), [['要確認', 1]]);
});
test('alerts: 納期を過ぎても未入荷（取消・完了・入荷済みは除く）', () => {
  const x = base();
  x.lines = [L('PO-Y-01', 'Yunth', { 納期予定月: '2026/11' }), L('PO-Y-02', 'Yunth', { 納期予定月: d(2026, 10, 1) }), L('PO-Y-03', 'Yunth', { 納期予定月: '2026/12' }),
    L('PO-Y-04', 'Yunth', { 納期予定月: '2026/10', 状態: '取消' }), L('PO-Y-05', 'Yunth', { 納期予定月: '2026/10', 状態: '完了' }), L('PO-Y-06', 'Yunth', { 納期予定月: '2026/10' })];
  x.receipts = [{ 入荷ID: 'R1', 明細ID: 'PO-Y-06', 実績数: 10 }];
  const s = buildAlerts(x, staff, today, '')[0].sections[0];
  assert.deepStrictEqual([s.title, s.count], ['納期を過ぎても未入荷', 2]);
});
test('alerts: 入荷の人には今日・明日の予定と遅れ', () => {
  const x = base();
  x.lines = [L('PO-Y-01', 'Yunth')];
  x.receipts = [{ 入荷ID: 'R1', 明細ID: 'PO-Y-01', 便ID: 'SH-1', 入荷予定日: d(2026, 12, 3), 予定数: 10, 納品場所: 'P1', 実績数: '' },
    { 入荷ID: 'R2', 明細ID: 'PO-Y-01', 入荷予定日: d(2026, 12, 4), 予定数: 5, 実績数: '' },
    { 入荷ID: 'R3', 明細ID: 'PO-Y-01', 入荷予定日: d(2026, 12, 5), 予定数: 5, 実績数: '' },
    { 入荷ID: 'R4', 明細ID: 'PO-Y-01', 入荷予定日: d(2026, 12, 1), 予定数: 5, 実績数: '' },
    { 入荷ID: 'R5', 明細ID: 'PO-Y-01', 入荷予定日: d(2026, 12, 1), 予定数: 5, 実績数: 5 }];
  assert.deepStrictEqual(sections(buildAlerts(x, staff, today, ''), 'めぐ'), [['今日・明日の入荷予定', 2], ['予定日を過ぎても実績なし', 1]]);
});
test('alerts: 文面はメンションつきで、多いときは「ほか n 件」', () => {
  const t = slackText([{ name: '吉見', slackId: 'U1', sections: [{ title: '要確認', count: 7, items: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }] }], 'https://x', 5);
  assert.match(t, /<@U1>/); assert.match(t, /ほか 2 件/); assert.match(t, /https:\/\/x/);
  assert.doesNotMatch(t, /• f/);
  assert.match(slackText([{ name: 'めぐ', slackId: '', sections: [{ title: 'x', count: 1, items: ['<a&b>'] }] }], 'u', 5), /めぐ[\s\S]*&lt;a&amp;b&gt;/);
});
test('alerts: 土日は送らない', () => assert.deepStrictEqual([d(2026, 12, 5), d(2026, 12, 6), d(2026, 12, 7)].map(isBusinessDay), [false, false, true]));
