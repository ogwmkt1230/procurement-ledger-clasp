const test = require('node:test');
const assert = require('node:assert');
const { buildReceiptPlans, receiptPlanUpdates, receiptLinkUpdates, receiptLinkIssues, orphanReceiptPlans, samePlanStillUntouched, assignShipLineIds, shipmentStage } = require('../src/core/shipments.js');

const sl = (id, st, extra) => ({ 出荷明細ID: id, 便ID: 'SH1', 明細ID: 'L' + id, 数量: 100, 配達予定日: new Date(2026, 11, 7), 配達先コード: 'NTTロジスコ千葉', 紐付状態: st, ...extra });
// 入荷シートの1行（readObjects_ と同じく全列そろえる）。出荷明細IDで出荷明細（コンテナの品目1行）と結ぶ
const plan = (id, shipId, lineId, shipLineId, extra) => ({ 入荷ID: id, 明細ID: lineId, 便ID: shipId, 入荷予定日: new Date(2026, 11, 7), 予定数: 100, 納品場所: 'P1',
  入荷日: '', 実績数: '', 賞味期限: '', 品質コード: '', 納品書日付: '', 納品書単価: '', 納品書数量: '', 納品書金額: '', COOOLa登録: '', 入荷報告メール: '', 確認者: '', 出荷明細ID: shipLineId, ...extra });
const ids = rows => rows.map(r => r.入荷ID);
// 同じ便・同じ明細がコンテナ別に2行（実データ SH-2611-018 のブルーリフトは配達予定日 9/18 と 9/24）
const split = () => [
  sl('SH1-01', '確定', { 明細ID: 'L1', 数量: 11520, 配達予定日: new Date(2026, 8, 18), 配達先コード: 'P1' }),
  sl('SH1-02', '確定', { 明細ID: 'L1', 数量: 5000, 配達予定日: new Date(2026, 8, 24), 配達先コード: 'P2' })];

test('receipts: 確定2本から2行、2回目は0行', () => {
  const r1 = buildReceiptPlans([sl('1', '確定'), sl('2', '確定')], [], []);
  assert.strictEqual(r1.length, 2);
  assert.deepStrictEqual([r1[0].明細ID, r1[0].便ID, r1[0].出荷明細ID, r1[0].予定数, r1[0].納品場所], ['L1', 'SH1', '1', 100, 'NTTロジスコ千葉']);
  assert.strictEqual(buildReceiptPlans([sl('1', '確定'), sl('2', '確定')], r1, []).length, 0);
});
test('receipts: 候補ありからは作らない', () => assert.strictEqual(buildReceiptPlans([sl('1', '候補あり')], [], []).length, 0));
test('receipts: 同じ便・同じ明細でもコンテナ（出荷明細）ごとに入荷予定を1行ずつ作る', () => {
  assert.deepStrictEqual(buildReceiptPlans(split(), [], []).map(p => [p.出荷明細ID, p.明細ID, p.予定数, p.入荷予定日, p.納品場所]), [
    ['SH1-01', 'L1', 11520, new Date(2026, 8, 18), 'P1'],
    ['SH1-02', 'L1', 5000, new Date(2026, 8, 24), 'P2']]);
});
test('receipts: 出荷明細IDの無い確定行からは作らない（先にIDを振る）', () => {
  assert.deepStrictEqual(buildReceiptPlans([sl('', '確定')], [], []), []);
});
test('receipts: コンテナの数量・日付の変更は、その出荷明細の予定だけに入る', () => {
  const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01', { 予定数: 11520, 入荷予定日: new Date(2026, 8, 18) }), plan('RC2', 'SH1', 'L1', 'SH1-02', { 予定数: 5000, 入荷予定日: new Date(2026, 8, 24), 納品場所: 'P2' })];
  const lines = split();
  lines[1].数量 = 5200; lines[1].配達予定日 = new Date(2026, 8, 25);
  assert.deepStrictEqual(receiptPlanUpdates(lines, rec), [{ idField: '入荷ID', id: 'RC2', changes: { 入荷予定日: new Date(2026, 8, 25), 予定数: 5200 } }]);
  assert.deepStrictEqual(receiptPlanUpdates(lines, [{ ...rec[1], 実績数: 5000 }]), [], '入荷済みの行の予定は変えない');
});

test('link: 確定行の明細IDを変えると、その行の入荷（入荷済みも）の明細IDが揃い、入荷IDはそのまま', () => {
  const lines = [sl('SH1-01', '確定', { 明細ID: 'L2' }), sl('SH1-02', '確定', { 明細ID: 'L2' })];
  const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01'), plan('RC2', 'SH1', 'L1', 'SH1-02', { 実績数: 100 }), plan('RC3', 'SH1', 'L1', 'SH1-03')];
  assert.deepStrictEqual(receiptLinkUpdates(lines, rec), [
    { idField: '入荷ID', id: 'RC1', changes: { 明細ID: 'L2' } },
    { idField: '入荷ID', id: 'RC2', changes: { 明細ID: 'L2' } }]);
});
test('link: 手入力の便の便IDを変えると入荷の便IDも揃う。確定でない行・入荷IDの無い行は触らない', () => {
  const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01'), plan('', 'SH1', 'L1', 'SH1-02')];
  assert.deepStrictEqual(receiptLinkUpdates([sl('SH1-01', '確定', { 便ID: 'SH2', 明細ID: 'L1' })], rec), [{ idField: '入荷ID', id: 'RC1', changes: { 便ID: 'SH2' } }]);
  assert.deepStrictEqual(receiptLinkUpdates([sl('SH1-01', '候補あり', { 明細ID: 'L9' })], rec), []);
  assert.deepStrictEqual(receiptLinkUpdates([sl('SH1-02', '確定', { 明細ID: 'L9' })], rec), []);
});

test('orphan: 確定を外した・行ごと消えた出荷明細の、何も書かれていない予定が消す対象', () => {
  const lines = [sl('SH1-01', '候補あり', { 明細ID: 'L1' }), sl('SH1-03', '確定', { 明細ID: 'L1' })]; // SH1-02 は行ごと消えた
  const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01'), plan('RC2', 'SH1', 'L1', 'SH1-02'), plan('RC3', 'SH1', 'L1', 'SH1-03')];
  assert.deepStrictEqual(ids(orphanReceiptPlans(lines, rec)), ['RC1', 'RC2']);
});
test('orphan: 明細IDを変えた確定行の予定は消さない（明細IDが揃う）', () => {
  assert.deepStrictEqual(ids(orphanReceiptPlans([sl('SH1-01', '確定', { 明細ID: 'L2' })], [plan('RC1', 'SH1', 'L1', 'SH1-01')])), []);
});
test('orphan: 同じ便・同じ明細の別のコンテナが確定でも、自分の出荷明細が確定でなければ消す対象', () => {
  const lines = [sl('SH1-01', '確定', { 明細ID: 'L1' }), sl('SH1-02', '未紐付', { 明細ID: 'L1' })];
  assert.deepStrictEqual(ids(orphanReceiptPlans(lines, [plan('RC1', 'SH1', 'L1', 'SH1-01'), plan('RC2', 'SH1', 'L1', 'SH1-02')])), ['RC2']);
});
test('orphan: 人が何か書いた予定は消さず、紐付の問題としてだけ返る', () => {
  [['実績数', 100], ['実績数', 0], ['入荷日', new Date(2026, 11, 8)], ['確認者', 'めぐ'], ['納品書数量', 100], ['メモ', '倉庫に確認中']].forEach(([k, v]) => {
    const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01', { [k]: v })];
    assert.deepStrictEqual(ids(orphanReceiptPlans([], rec)), [], k + '=' + v);
    assert.deepStrictEqual(receiptLinkIssues([], rec).map(x => [x.receipt.入荷ID, x.kind]), [['RC1', 'gone']], k + '=' + v);
  });
});
test('orphan: チェックボックスが未チェック（false）なだけなら何も書かれていないとみなす', () => {
  const rec = [plan('RC1', 'SH1', 'L1', 'SH1-01', { COOOLa登録: false, 入荷報告メール: false })];
  assert.deepStrictEqual(ids(orphanReceiptPlans([], rec)), ['RC1']);
});
test('orphan: 出荷明細IDの無い入荷（手で足した行）と、入荷IDの無い行は消す対象にならない', () => {
  assert.deepStrictEqual(orphanReceiptPlans([], [plan('RC9', 'SH1', 'L1', ''), plan('', 'SH1', 'L1', 'SH1-01')]), []);
});

test('linkIssues: 出荷明細が無い・確定でない・明細IDが違う・出荷明細IDが無い入荷を返す。便IDも出荷明細IDも無い入荷は対象外', () => {
  const lines = [sl('SH1-01', '確定', { 明細ID: 'L1' }), sl('SH1-02', '候補あり', { 明細ID: 'L1' }), sl('SH1-03', '確定', { 明細ID: 'L3' })];
  const rec = [
    plan('RC1', 'SH1', 'L1', 'SH1-01'),
    plan('RC2', 'SH1', 'L1', 'SH1-02', { 実績数: 10 }),
    plan('RC3', 'SH1', 'L1', 'SH1-03', { 実績数: 10 }),
    plan('RC4', 'SH1', 'L1', 'SH1-09', { 実績数: 10 }),
    plan('', 'SH1', 'L1', '', { 実績数: 10 }),
    plan('RC6', '', 'L1', '', { 実績数: 50, 確認者: '移行時点の入荷済' }),
  ];
  assert.deepStrictEqual(receiptLinkIssues(lines, rec).map(x => [x.receipt.入荷ID, x.kind]), [['RC2', 'unconfirmed'], ['RC3', 'mismatch'], ['RC4', 'gone'], ['', 'noLineId']]);
  assert.strictEqual(receiptLinkIssues(lines, rec)[1].line.明細ID, 'L3');
});

test('samePlanStillUntouched: 読み直した行が同じ予定で未記入のときだけ消してよい', () => {
  const t = plan('RC1', 'SH1', 'L1', 'SH1-01');
  assert.strictEqual(samePlanStillUntouched(t, plan('RC1', 'SH1', 'L1', 'SH1-01', { 予定数: 120 })), true);
  assert.strictEqual(samePlanStillUntouched(t, plan('RC2', 'SH1', 'L1', 'SH1-01')), false, '別の行（入荷IDが違う）');
  assert.strictEqual(samePlanStillUntouched(t, plan('RC1', 'SH2', 'L1', 'SH1-01')), false, '便IDが変わった');
  assert.strictEqual(samePlanStillUntouched(t, plan('RC1', 'SH1', 'L2', 'SH1-01')), false, '明細IDが変わった');
  assert.strictEqual(samePlanStillUntouched(t, plan('RC1', 'SH1', 'L1', 'SH1-02')), false, '出荷明細IDが変わった');
  assert.strictEqual(samePlanStillUntouched(t, plan('RC1', 'SH1', 'L1', 'SH1-01', { 実績数: 100 })), false, '実績が書かれた');
  assert.strictEqual(samePlanStillUntouched(t, { ...plan('RC1', 'SH1', 'L1', 'SH1-01'), 列19: '確認中' }), false, '定義の外の列に書かれた');
  assert.strictEqual(samePlanStillUntouched(t, plan('', '', '', '')), false, '空の行');
  assert.strictEqual(samePlanStillUntouched(plan('', 'SH1', 'L1', 'SH1-01'), plan('', 'SH1', 'L1', 'SH1-01')), false, '入荷IDの無い行は消さない');
});

test('shipLineIds: 手入力の行に便ID-枝番を振る（同じ便の出荷明細と、入荷に残っているIDの最大+1）', () => {
  const all = [
    { 出荷明細ID: 'SH1-01', 便ID: 'SH1' },
    { 出荷明細ID: '', 便ID: 'SH1', 明細ID: 'L1', 数量: 10 },
    { 出荷明細ID: '', 便ID: 'SH2', 数量: 5 },
    { 出荷明細ID: '', 便ID: 'SH1', 数量: 3 },
    { 出荷明細ID: '', 便ID: '', 数量: 5 },
    { 出荷明細ID: '', 便ID: 'SH1', 数量: 7 },
  ];
  const out = assignShipLineIds(all, 1, 5, ['SH1-03', '']);
  assert.deepStrictEqual(out.map(r => r.出荷明細ID), ['SH1-04', 'SH2-01', 'SH1-05', ''], 'SH1-03 は入荷に残っているので使わない。範囲外（6行目）と便IDの無い行には振らない');
  assert.strictEqual(out[3], all[4], '変えない行は元のオブジェクトのまま');
  assert.strictEqual(all[1].出荷明細ID, '', '元の行は書き換えない');
});

const today = new Date(2026, 10, 26);
const ship = (extra) => ({ 便ID: 'SH1', ETD: new Date(2026, 10, 20), ETA: new Date(2026, 10, 30), 輸入許可日: '', 倉庫連絡日: '', ...extra });
test('stage: 出航前', () => assert.strictEqual(shipmentStage(ship({ ETD: new Date(2026, 10, 28) }), [], [], today), '出航前'));
test('stage: 輸送中', () => assert.strictEqual(shipmentStage(ship(), [], [], today), '輸送中'));
test('stage: 入港済', () => assert.strictEqual(shipmentStage(ship({ ETA: new Date(2026, 10, 25) }), [], [], today), '入港済'));
test('stage: 輸入許可済', () => assert.strictEqual(shipmentStage(ship({ ETA: new Date(2026, 10, 25), 輸入許可日: new Date(2026, 10, 25) }), [], [], today), '輸入許可済'));
test('stage: 倉庫連絡済', () => assert.strictEqual(shipmentStage(ship({ 輸入許可日: new Date(2026, 10, 25), 倉庫連絡日: new Date(2026, 10, 26) }), [], [], today), '倉庫連絡済'));
test('stage: 納品済', () => {
  const lines = [sl('1', '確定'), sl('2', '確定')];
  const rec = [{ 便ID: 'SH1', 明細ID: 'L1', 実績数: 100 }, { 便ID: 'SH1', 明細ID: 'L2', 実績数: 100 }];
  assert.strictEqual(shipmentStage(ship({ 倉庫連絡日: new Date(2026, 10, 26) }), lines, rec, today), '納品済');
  assert.strictEqual(shipmentStage(ship({ 倉庫連絡日: new Date(2026, 10, 26) }), lines, rec.slice(0, 1), today), '倉庫連絡済');
});
test('stage: 同じ明細のコンテナが2本なら、両方に入荷実績があってはじめて納品済', () => {
  const s = ship({ 倉庫連絡日: new Date(2026, 10, 26) });
  const one = [plan('RC1', 'SH1', 'L1', 'SH1-01', { 実績数: 11520 }), plan('RC2', 'SH1', 'L1', 'SH1-02')];
  assert.strictEqual(shipmentStage(s, split(), one, today), '倉庫連絡済');
  assert.strictEqual(shipmentStage(s, split(), [one[0], plan('RC2', 'SH1', 'L1', 'SH1-02', { 実績数: 5000 })], today), '納品済');
});
test('stage: NXの納品確認日があれば納品済', () => assert.strictEqual(shipmentStage(ship({ 倉庫連絡日: new Date(2026, 5, 8), 納品確認日: new Date(2026, 5, 18) }), [], [], today), '納品済'));
