const test = require('node:test');
const assert = require('node:assert');
const fx = require('./fixtures/yomi-samples.json');
const { detectLayout, parseDueMonth, windowDate_, isCancelled_, mapYomiRow, inferKind, selectOpenRows, reconcileBrand, planTab, reconcileSummary } = require('../src/core/migrate.js');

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
  assert.strictEqual(m.decision, 'migrate');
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

const pick = m => [m.decision, m.reason];   // C・S・T は Task 1 で定義済み

test('migrate: 未納品列なしのタブは納期で決める', () => {
  const r = i => mapYomiRow(fx.straine.rows[i], fx.straine.header, S);
  assert.deepStrictEqual(pick(r(0)), ['skip', '移さず: 取消']);
  assert.strictEqual(r(0).line.状態, '取消');
  assert.deepStrictEqual(pick(r(1)), ['skip', '移さず: 納期経過（2026/01）']);
  assert.deepStrictEqual(pick(r(3)), ['skip', '移さず: 納期経過（2026/03）']);
  assert.deepStrictEqual(pick(r(4)), ['skip', '移さず: 納期が読めない（空欄）']);
  assert.deepStrictEqual(pick(r(5)), ['silent', '']);
  assert.deepStrictEqual(pick(r(6)), ['skip', '移さず: 納期が読めない（未定）']);
  const m = r(2);
  assert.deepStrictEqual(pick(m), ['migrate', '']);
  assert.deepStrictEqual([m.line.数量, m.line.単価, m.line.納期予定月, m.expected, m.manageNo], [11000, 897, '2027/01', 11000, '55']);
  assert.strictEqual(m.openingReceipt, null);
  assert.ok(m.warnings.includes('確認: 未納品列なし。数量列の全量を発注残にした'));
  assert.deepStrictEqual(selectOpenRows([0, 1, 2, 3, 4, 5, 6].map(r)).map(x => x.manageNo), ['55']);
});
test('migrate: 移行月と同じ月の納期は移す（年なしの「11/26」）', () => {
  const m = mapYomiRow(fx.marushin.rows[1], fx.marushin.header, { ...C, タブ: 'Yunth(丸信)' });
  assert.deepStrictEqual([m.decision, m.line.数量, m.line.納期予定月, m.openingReceipt], ['migrate', 1, '2026/11', null]);
  assert.strictEqual(mapYomiRow(fx.marushin.rows[0], fx.marushin.header, { ...C, タブ: 'Yunth(丸信)' }).reason, '移さず: 納期経過（2024/05）');
});
test('migrate: 発注数10未満の行（費用）は納期で決める', () => {
  const r = i => mapYomiRow(fx.toa.rows[i], fx.toa.header, T);
  assert.deepStrictEqual(pick(r(2)), ['skip', '移さず: 納期経過（2026/03）']);
  assert.deepStrictEqual([r(3).decision, r(3).line.数量, r(3).expected, r(3).openingReceipt], ['migrate', 1, 1, null]);
  assert.deepStrictEqual(pick(r(4)), ['silent', '']);
  const h = { ...C, ブランド: 'Brighte', 仕入先コード: 'S-HIE', タブ: 'Brighte(Hiee) ' };
  assert.deepStrictEqual(pick(mapYomiRow(fx.hiee.rows[1], fx.hiee.header, h)), ['skip', '移さず: 納期が読めない（空欄）']);
  const d = mapYomiRow(fx.mtimes.rows[2], fx.mtimes.header, { ...h, 仕入先コード: 'S-MTM', タブ: 'Brighte(Mtimes) ' });
  assert.deepStrictEqual([d.decision, d.line.種別, d.line.数量, d.line.単価], ['migrate', '開発費', 1, 1404000]);
});
test('migrate: 未納品が残る行は移し、納期経過なら確認を出す', () => {
  const m = mapYomiRow(fx.toa.rows[5], fx.toa.header, T);
  assert.deepStrictEqual([m.decision, m.expected], ['migrate', 100000]);
  assert.ok(m.warnings.includes('確認: 納期経過・未納品あり'));
  const n = mapYomiRow(fx.toa.rows[11], fx.toa.header, T);
  assert.deepStrictEqual([n.decision, n.expected, n.openingReceipt.実績数], ['migrate', 80000, 100000]);
  assert.ok(!n.warnings.some(w => w.startsWith('確認: 納期')));
  const u = fx.toa.rows[11].slice(); u[12] = '';   // 発注数 10 以上は、納期が読めなくても移す（費用の行とは逆）
  const k = mapYomiRow(u, fx.toa.header, T);
  assert.deepStrictEqual([k.decision, k.expected], ['migrate', 80000]);
  assert.ok(k.warnings.includes('確認: 納期が読めない'));
});
test('migrate: 発注数・未納品が数値でない行は移さず、拾うべきものだけ確認に出す', () => {
  const r = i => pick(mapYomiRow(fx.toa.rows[i], fx.toa.header, T));
  assert.deepStrictEqual(r(6), ['skip', '確認: 発注数か未納品が数値でない（移さず）']);
  assert.deepStrictEqual(r(7), ['skip', '確認: 発注数か未納品が数値でない、納期も読めない（移さず）']);
  assert.deepStrictEqual(r(8), ['skip', '確認: 発注数が数値でない・未納品あり（移さず）']);
  assert.deepStrictEqual(r(0), ['silent', '']);
  assert.deepStrictEqual(r(10), ['silent', '']);
});
test('migrate: キャンセルの行は移さない。未納品がなければ黙って飛ばす', () => {
  assert.deepStrictEqual(pick(mapYomiRow(fx.toa.rows[9], fx.toa.header, T)), ['skip', '移さず: 取消']);
  const z = fx.toa.rows[9].slice(); z[11] = '0';
  assert.deepStrictEqual(pick(mapYomiRow(z, fx.toa.header, T)), ['silent', '']);
});
test('migrate: 日付・数値のセル（getValues の形）でも同じ判定', () => {
  const row = fx.toa.rows[5].slice();
  row[9] = 100000; row[11] = 100000; row[12] = new Date(2025, 9, 1); row[13] = new Date(2025, 8, 10);
  const m = mapYomiRow(row, fx.toa.header, T);
  assert.deepStrictEqual([m.decision, m.expected, m.line.納期予定月], ['migrate', 100000, '2025/10']);
  assert.ok(m.warnings.includes('確認: 納期経過・未納品あり'));
});
test('migrate: 年なしの日付は月日が正しいときだけ読む', () => {
  assert.strictEqual(windowDate_('13/5', '2026/11', 10, 1), null);
  assert.strictEqual(windowDate_('2/30', '2026/11', 10, 1), null);
  assert.deepStrictEqual(ymd(windowDate_('2/28', '2026/11', 10, 1)), [2026, 2, 28]);
});
test('migrate: 送金日が読めない送金行は残して確認を出す', () => {
  const row = fx.imine.rows[0].slice(); row[14] = '13/5送金：1,000箱';
  const m = mapYomiRow(row, fx.imine.header, C);
  assert.strictEqual(m.payments[0].送金日, '');
  assert.strictEqual(m.payments[0].予定日, '');
  assert.ok(m.warnings.includes('確認: 送金日が読めない（前金 1,000箱）'));
});
test('migrate: 取消の判定は欄をまたがない', () => {
  assert.strictEqual(isCancelled_('英語版\nキャンセル', '費用は別途', ''), true);
  assert.strictEqual(isCancelled_('ELEKI COMB\nキャンセル費用', '', ''), false);
});

test('migrate: 未納品列なしのタブをまとめる', () => {
  const p = planTab(fx.straine.rows, fx.straine.header, S);
  assert.strictEqual(p.layout, 'nopending');
  assert.deepStrictEqual(p.open.map(m => m.line.品名), ['SOFT STRAIGHT SHAMPOO & TREATMENT']);
  assert.deepStrictEqual(p.logs, [
    ['No.1 シャントリ サシェ', '移さず: 取消'],
    ['No.19 シャンプー 本体', '移さず: 納期経過（2026/01）'],
    ['No.55 SOFT STRAIGHT SHAMPOO & TREATMENT', '確認: 未納品列なし。数量列の全量を発注残にした'],
    ['No.24 シャンプー 本体（硬毛）', '移さず: 納期経過（2026/03）'],
    ['No.57 ストレイン詰め替えパウチの不良における損害賠償金', '移さず: 納期が読めない（空欄）'],
    ['No.58 シャンプー 詰替', '移さず: 納期が読めない（未定）'],
    ['（集計）', '移した 1 行／移さず 5 行（うちログに出した 5 行）'],
  ]);
  assert.deepStrictEqual(p.totals, { oldUnreceived: 0, skippedUnreceived: 0, fromNoPending: 11000, expected: 11000 });
});
test('migrate: 未納品列のあるタブの集計', () => {
  const p = planTab(fx.toa.rows, fx.toa.header, T);
  assert.deepStrictEqual(p.open.map(m => m.manageNo), ['118', '22', '70']);
  assert.deepStrictEqual(p.logs[p.logs.length - 1], ['（集計）', '移した 3 行／移さず 9 行（うちログに出した 5 行）']);
  assert.deepStrictEqual(p.totals, { oldUnreceived: 280502, skippedUnreceived: 100501, fromNoPending: 0, expected: 180001 });
});
test('migrate: 同じ管理No.の分納の行は行ごとに納期で決める', () => {
  const a = fx.straine.rows[1].slice(), b = fx.straine.rows[1].slice(); b[9] = '2026/12';
  assert.deepStrictEqual(planTab([a, b], fx.straine.header, S).open.map(m => m.line.納期予定月), ['2026/12']);
});
test('migrate: 個人/他のタブは移さず1行だけログに出す', () => {
  const p = planTab(fx.personal.rows, fx.personal.header, { ...C, 仕入先コード: '', タブ: 'Yunth(個人/他)' });
  assert.deepStrictEqual([p.layout, p.open, p.logs], ['personal', [], [['（対象外）', '個人/他 2 行（移さず）']]]);
  assert.deepStrictEqual(p.totals, { oldUnreceived: 0, skippedUnreceived: 0, fromNoPending: 0, expected: 0 });
});
test('migrate: 照合の行', () => {
  assert.deepStrictEqual(reconcileSummary({ oldUnreceived: 280502, skippedUnreceived: 100501, fromNoPending: 11000, expected: 191001 }, 191001),
    { ok: true, diff: 0, text: '旧未納品 280502（移さず 100501）／未納品列なしのタブから 11000／台帳発注残 191001 一致' });
  assert.deepStrictEqual(reconcileSummary({ oldUnreceived: 4784, skippedUnreceived: 0, fromNoPending: 0, expected: 4784 }, 4700),
    { ok: false, diff: 84, text: '旧未納品 4784（移さず 0）／未納品列なしのタブから 0／台帳発注残 4700 差 84' });
});

test('migrate: 納期の「YY/M」（年2けた/月）も読む', () => {
  const M = '2026/11';
  assert.strictEqual(parseDueMonth('26/3', null, M), '2026/03');
  assert.strictEqual(parseDueMonth('25/11', null, M), '2025/11');
  assert.strictEqual(parseDueMonth('26/12', null, M), '2026/12');
  assert.strictEqual(parseDueMonth('26/3/15', null, M), '2026/03');
  assert.strictEqual(parseDueMonth('2026/1\n26/4', null, M), '2026/04');
  assert.strictEqual(parseDueMonth('13/5', null, M), '');
  assert.strictEqual(parseDueMonth('12/25', null, M), '2026/12');
});

test('migrate: 取消の行は、未納品が数値でなければ黙らずにログに出す', () => {
  const r = fx.toa.rows[6].slice();
  r[7] = '容器のみ発注\n本発注する際、こちらキャンセルしてから行う'; r[9] = '100,000'; r[11] = '';
  assert.deepStrictEqual(pick(mapYomiRow(r, fx.toa.header, T)), ['skip', '移さず: 取消']);
  const z = fx.toa.rows[9].slice(); z[11] = '0';
  assert.deepStrictEqual(pick(mapYomiRow(z, fx.toa.header, T)), ['silent', '']);
});

test('migrate: 発注日のない年なしの納期は、移行月の8か月前〜3か月後の年で読む', () => {
  assert.strictEqual(parseDueMonth('6/4\n6/24', null, '2027/01'), '2026/06');
  assert.strictEqual(parseDueMonth('6/4\n6/24', null, '2026/11'), '2026/06');
  assert.strictEqual(parseDueMonth('1/20', null, '2026/12'), '2027/01');
  assert.strictEqual(parseDueMonth('3/10', null, '2026/11'), '2026/03');
  assert.strictEqual(parseDueMonth('2/10', null, '2026/11'), '2027/02');
  assert.strictEqual(parseDueMonth('最短\n仮で1月中旬', new Date(2025, 9, 10), '2026/11'), '2026/01');
  const r = fx.marushin.rows[1].slice(); r[9] = '6/4\n6/24';
  assert.deepStrictEqual(pick(mapYomiRow(r, fx.marushin.header, { ...C, タブ: 'Yunth(丸信)', 移行月: '2027/01' })), ['skip', '移さず: 納期経過（2026/06 ← 6/4／6/24）']);
  const m = mapYomiRow(fx.marushin.rows[1], fx.marushin.header, { ...C, タブ: 'Yunth(丸信)' });
  assert.strictEqual(m.decision, 'migrate');
  assert.ok(m.warnings.includes('確認: 納期の年を推定（11/26 → 2026/11）'));
});

test('migrate: 年が 2000〜2099 でない日付・数値の納期は読めない扱い', () => {
  assert.strictEqual(parseDueMonth(20263, null, '2026/11'), '');
  assert.strictEqual(parseDueMonth(new Date(1955, 5, 1), null, '2026/11'), '');
  const h = { ...C, ブランド: 'Brighte', 仕入先コード: 'S-HIE', タブ: 'Brighte(Hiee) ' };
  const r = fx.hiee.rows[1].slice(); r[17] = 20263;
  assert.deepStrictEqual(pick(mapYomiRow(r, fx.hiee.header, h)), ['skip', '移さず: 納期が読めない（20263）']);
});

test('migrate: 1行の中では最後の年月を採る', () => {
  assert.strictEqual(parseDueMonth('2027/1〜2027/3', null, '2026/11'), '2027/03');
  assert.strictEqual(parseDueMonth('2026/05/01\n2026/6', null, '2026/11'), '2026/06');
});

test('migrate: ログの品名欄は管理No.がなければ品名だけ、改行は空白', () => {
  const r = fx.straine.rows[1].slice(); r[1] = ''; r[3] = 'シャンプー\n本体';
  assert.deepStrictEqual(planTab([r], fx.straine.header, S).logs[0], ['シャンプー 本体', '移さず: 納期経過（2026/01）']);
});

const { migrationTarget, migrationConfirmed } = require('../src/core/migrate.js');
test('migrate: 本番の台帳かコピーかを名前つきで知らせる', () => {
  const prod = migrationTarget('PROD', '統合台帳', 'PROD', 'Yunth');
  assert.strictEqual(prod.isProd, true);
  assert.match(prod.message, /本番/); assert.match(prod.message, /『統合台帳』/); assert.match(prod.message, /Yunth/);
  const copy = migrationTarget('COPY', '【予行演習3】統合台帳', 'PROD', 'Yunth');
  assert.strictEqual(copy.isProd, false);
  assert.match(copy.message, /コピー/); assert.match(copy.message, /『【予行演習3】統合台帳』/);
});
test('migrate: 本番は「本番」と打たないと進まない。コピーは OK だけでよい', () => {
  assert.deepStrictEqual([migrationConfirmed(true, '本番'), migrationConfirmed(true, ' 本番 '), migrationConfirmed(true, ''), migrationConfirmed(true, 'はい')], [true, true, false, false]);
  assert.strictEqual(migrationConfirmed(false, ''), true);
});
test('migrate: 本番のIDが分からないときは本番とみなす（安全側）', () => {
  assert.strictEqual(migrationTarget('X', '統合台帳', '', 'Yunth').isProd, true);
});
