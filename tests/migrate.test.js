const test = require('node:test');
const assert = require('node:assert');
const fx = require('./fixtures/yomi-samples.json');
const { detectLayout, parseDueMonth, mapYomiRow, inferKind, selectOpenRows, reconcileBrand } = require('../src/core/migrate.js');

const C = { ブランド: 'Yunth', 仕入先コード: 'S-IM', タブ: 'Yunth(IMINE)', 移行月: '2026/11' };
const S = { ブランド: 'Straine', 仕入先コード: 'S-RL', タブ: 'Straine(ローランド)', 移行月: '2026/11' };
const T = { ...C, 仕入先コード: 'S-TOA', タブ: 'Yunth(TOA)' };

test('migrate: レイアウト判定', () => {
  assert.strictEqual(detectLayout(fx.toa.header), 'domestic');
  assert.strictEqual(detectLayout(fx.yane.header), 'domestic');
  assert.strictEqual(detectLayout(fx.imine.header), 'overseas');
  assert.strictEqual(detectLayout(fx.mtimes.header), 'overseas');
  assert.strictEqual(detectLayout(fx.hiee.header), 'overseas');
  assert.strictEqual(detectLayout(fx.goodtop.header), 'overseas');
  assert.strictEqual(detectLayout(fx.straine.header), 'nopending');
  assert.strictEqual(detectLayout(fx.marushin.header), 'nopending');
  assert.strictEqual(detectLayout(fx.personal.header), 'personal');
});
test('migrate: 納期月の読み方', () => {
  const M = '2026/11';
  assert.strictEqual(parseDueMonth(new Date(2026, 11, 1), null, M), '2026/12');
  assert.strictEqual(parseDueMonth(46357, null, M), '2026/12');
  assert.strictEqual(parseDueMonth('2026/12', null, M), '2026/12');
  assert.strictEqual(parseDueMonth('2026/05/01\n2026/6', null, M), '2026/06');
  assert.strictEqual(parseDueMonth('2026/1\n2026/2\n2026/3', null, M), '2026/03');
  assert.strictEqual(parseDueMonth('2026年1月', null, M), '2026/01');
  assert.strictEqual(parseDueMonth('２０２６/１２', null, M), '2026/12');
  assert.strictEqual(parseDueMonth('最短\n仮で1月中旬', new Date(2025, 9, 10), M), '2026/01');
  assert.strictEqual(parseDueMonth('8/24', null, M), '2026/08');
  assert.strictEqual(parseDueMonth('6/4\n6/24', new Date(2026, 3, 1), M), '2026/06');
  assert.strictEqual(parseDueMonth('2026/09/01\n2026/10\n2027.4', null, M), '2027/04');
  assert.strictEqual(parseDueMonth('2026／12', null, M), '2026/12');
  for (const v of ['未定', '商品', 'ー', '-', '', null, undefined, '9,000.00']) assert.strictEqual(parseDueMonth(v, null, M), '');
});
test('migrate: 納期予定月は日付のセルでも、見出しが「納期」でも入る', () => {
  const row = fx.imine.rows[0].slice(); row[17] = new Date(2026, 11, 1);
  assert.strictEqual(mapYomiRow(row, fx.imine.header, C).line.納期予定月, '2026/12');
  assert.strictEqual(mapYomiRow(fx.yane.rows[0], fx.yane.header, { ...C, タブ: 'Yunth(YANE)  ' }).line.納期予定月, '2026/12');
});
const ymd = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
test('migrate: 年なしの発注日は移行月より後にならない年で読む', () => {
  const row = fx.imine.rows[2].slice();   // 発注日 '11/25'、納期 '2027/1'
  assert.deepStrictEqual(ymd(mapYomiRow(row, fx.imine.header, C).line.発注日), [2026, 11, 25]);
  row[19] = '12/18';
  assert.deepStrictEqual(ymd(mapYomiRow(row, fx.imine.header, C).line.発注日), [2025, 12, 18]);
});
test('migrate: 送金の年は移行月の10か月前〜1か月後で決め、移行日より後の送金は予定日に入れる', () => {
  const va = fx.imine.rows[0].slice();
  va[17] = '2027/1';                                    // 翌年の納期に送金の年は引きずられない
  va[14] = va[14] + '\n12/4送金：14,894 (残数0)';       // 支払い前金（実データにある来週の予定）
  const p = mapYomiRow(va, fx.imine.header, { ...C, 移行日: '2026/11/27' }).payments;
  assert.deepStrictEqual(p.map(x => x.区分), ['前金 26,400箱', '前金 50,563箱', '前金 68,253箱', '前金 14,894箱']);
  assert.deepStrictEqual([ymd(p[0].送金日), p[0].予定日], [[2026, 11, 4], '']);
  assert.deepStrictEqual([ymd(p[2].送金日), p[2].予定日], [[2026, 11, 27], '']);   // 移行日と同じ日は済
  assert.deepStrictEqual([p[3].送金日, ymd(p[3].予定日)], ['', [2026, 12, 4]]);    // 移行日より後は予定
  const jan = fx.imine.rows[0].slice(); jan[14] = '1/8送金：10,000箱';
  const q = mapYomiRow(jan, fx.imine.header, { ...C, 移行月: '2026/12' }).payments[0];
  assert.deepStrictEqual([q.送金日, ymd(q.予定日)], ['', [2027, 1, 8]]);         // 移行日がなければ移行月の末日で分ける
  const apr = fx.imine.rows[0].slice(); apr[14] = '4/1送金：5,000箱';
  assert.deepStrictEqual(ymd(mapYomiRow(apr, fx.imine.header, C).payments[0].送金日), [2026, 4, 1]);
  const ful = fx.imine.rows[0].slice(); ful[14] = '2026/12/04送金：45,000(残数0)';   // 年つきの行も読む
  const f = mapYomiRow(ful, fx.imine.header, C).payments;
  assert.deepStrictEqual([f.length, f[0].区分, ymd(f[0].予定日)], [1, '前金 45,000箱', [2026, 12, 4]]);
});
test('migrate: 海外の形の円単価は「合計金額（円）」「合計金額」からも出す', () => {
  const m = mapYomiRow(fx.hiee.rows[0], fx.hiee.header, { ...C, ブランド: 'Brighte', 仕入先コード: 'S-HIE', タブ: 'Brighte(Hiee) ' });
  assert.strictEqual(m.line.単価, 2400);
  assert.ok(m.warnings.includes('外貨単価は合計金額から逆算'));
  const g = mapYomiRow(fx.goodtop.rows[0], fx.goodtop.header, { ...C, ブランド: 'Brighte', 仕入先コード: 'S-GT', タブ: 'Brighte(Goodtop/Yiwanjia) ' });
  assert.strictEqual(g.line.単価, 246);
});
test('migrate: 移行月がないと止まる', () => {
  assert.throws(() => mapYomiRow(fx.imine.rows[0], fx.imine.header, { ブランド: 'Yunth', 仕入先コード: 'S-IM' }), /移行月/);
});
test('migrate: IMINE VA行', () => {
  const m = mapYomiRow(fx.imine.rows[0], fx.imine.header, C);
  assert.strictEqual(m.line.数量, 150000);
  assert.strictEqual(m.line.通貨, '円');
  assert.ok(Math.abs(m.line.単価 - 413.6) < 1e-9);
  assert.strictEqual(m.line.稟議AP, 'AP10595');
  assert.strictEqual(m.line.納期予定月, '2026/12');
  assert.strictEqual(m.line.種別, '商品');
  assert.ok(m.warnings.includes('外貨単価は合計金額から逆算'));
  assert.deepStrictEqual(m.payments.map(p => p.区分), ['前金 26,400箱', '前金 50,563箱', '前金 68,253箱']);
  assert.strictEqual(m.payments[0].送金日.getMonth(), 10);
  assert.strictEqual(m.payments[0].送金日.getDate(), 4);
  assert.strictEqual(m.unreceived, 150000);
});
test('migrate: 開発費行は種別が開発費', () => {
  assert.strictEqual(mapYomiRow(fx.imine.rows[1], fx.imine.header, C).line.種別, '開発費');
});
test('migrate: 発注数のない古い行は未完了でない', () => {
  const m = [mapYomiRow(fx.toa.rows[0], fx.toa.header, C)];
  assert.strictEqual(selectOpenRows(m).length, 0);
});
test('migrate: 納品済の行は落ち、未納品の行は残る', () => {
  const m = fx.imine.rows.map(r => mapYomiRow(r, fx.imine.header, C));
  assert.deepStrictEqual(selectOpenRows(m).map(x => x.line.数量), [150000]);
});
test('migrate: 内容に「発注取消」の行は取消扱いで落ちる', () => {
  const m = mapYomiRow(fx.straine.rows[0], fx.straine.header, S);
  assert.strictEqual(m.line.状態, '取消');
  assert.strictEqual(selectOpenRows([m]).length, 0);
});
test('migrate: Straineは数量空で警告、落とさない', () => {
  const row = fx.straine.rows[0].slice(); row[7] = 'STPA シャントリ サシェ（7日間セット用）';
  const m = mapYomiRow(row, fx.straine.header, S);
  assert.strictEqual(m.line.数量, '');
  assert.ok(m.warnings.includes('発注数なし：注文書から復元が必要'));
  assert.strictEqual(m.line.種別, '販促物');
  assert.strictEqual(selectOpenRows([m]).length, 1);
});
test('migrate: 照合', () => {
  assert.deepStrictEqual(reconcileBrand(4784, 4784), { ok: true, diff: 0 });
  assert.deepStrictEqual(reconcileBrand(4784, 4700), { ok: false, diff: 84 });
});
test('migrate: 一部入荷済みの行は移行時点の入荷実績を1行持つ', () => {
  const row = fx.imine.rows[0].slice(); row[12] = '100,000'; row[13] = '50,000';
  const m = mapYomiRow(row, fx.imine.header, C);
  assert.strictEqual(m.openingReceipt.実績数, 100000);
  assert.strictEqual(mapYomiRow(fx.imine.rows[0], fx.imine.header, C).openingReceipt, null);
});

test('migrate: 種別が書いてある行は今の読み方', () => {
  assert.deepStrictEqual(inferKind('販促品', 'シャントリ サシェ', '', 'Straine(ローランド)'), { 種別: '販促物', 推定: false });
  assert.deepStrictEqual(inferKind('Yunth 商品原価', 'Yunth 生ビタミンC美白美容液', '', 'Yunth(TOA)'), { 種別: '商品', 推定: false });
  assert.deepStrictEqual(inferKind('商品', 'コラーゲンマスク\n開発費用', '', 'Yunth(IMINE)'), { 種別: '開発費', 推定: false });
  assert.deepStrictEqual(inferKind('開発費', 'Boost MAX', '', 'Yunth(Mtimes) '), { 種別: '開発費', 推定: false });
  assert.deepStrictEqual(inferKind('商品', 'Yunth Boost MAX\n金型代', '', 'Yunth(Mtimes) '), { 種別: '金型', 推定: false });
});
test('migrate: 種別が空なら言葉とタブで推定する', () => {
  assert.deepStrictEqual(inferKind('', 'SHOWER DRYER', '', 'Brighte(Mtimes) '), { 種別: '商品', 推定: true });
  assert.deepStrictEqual(inferKind('', 'ヘアアイロン Proシリーズ\nデザイン費用', '', 'Brighte(Mtimes) '), { 種別: '開発費', 推定: true });
  assert.deepStrictEqual(inferKind('', '新美顔器', '設計費（デザイン）', 'Yunth(Mtimes) '), { 種別: '開発費', 推定: true });
  assert.deepStrictEqual(inferKind('', 'ポインター 金型代', '', 'Brighte(Mtimes) '), { 種別: '金型', 推定: true });
  assert.deepStrictEqual(inferKind('', 'ノベルティ', '', 'Yunth(販促物)   '), { 種別: '販促物', 推定: true });
  assert.deepStrictEqual(inferKind('その他', 'ノベルティ', '', 'Brighte(TOA)'), { 種別: '商品', 推定: true });
});
test('migrate: 推定した種別は警告に出る', () => {
  const m = mapYomiRow(fx.mtimes.rows[1], fx.mtimes.header, { ...C, ブランド: 'Brighte', 仕入先コード: 'S-MTM', タブ: 'Brighte(Mtimes) ' });
  assert.strictEqual(m.line.種別, '商品');
  assert.ok(m.warnings.includes('種別を推定: 商品'));
  assert.ok(!m.warnings.includes('種別不明'));
});
test('migrate: キャンセルは取消、キャンセル費用・キャンセル料は取消でない', () => {
  assert.strictEqual(mapYomiRow(fx.toa.rows[9], fx.toa.header, { ...C, タブ: 'Yunth(TOA)' }).line.状態, '取消');
  const h = { ...C, ブランド: 'Brighte', 仕入先コード: 'S-HIE', タブ: 'Brighte(Hiee) ' };
  assert.strictEqual(mapYomiRow(fx.hiee.rows[1], fx.hiee.header, h).line.状態, '発注中');
  const row = fx.hiee.rows[1].slice(); row[3] = 'ELEKI COMB'; row[22] = 'キャンセル料';
  assert.strictEqual(mapYomiRow(row, fx.hiee.header, h).line.状態, '発注中');
  row[22] = 'キャンセル不可';
  assert.strictEqual(mapYomiRow(row, fx.hiee.header, h).line.状態, '発注中');
});
