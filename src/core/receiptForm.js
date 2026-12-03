/** 入荷の画面（届いた日にまとめて「予定どおり入荷」＋各行の詳細、予定にない入荷）。入荷シートに書く変更を作る。 */
if (typeof module !== 'undefined') {
  var nextSerialId = require('./ids.js').nextSerialId;
  var hasRole = require('./staff.js').hasRole;
  var _of = require('./orderForm.js'); var formDate_ = _of.formDate_, formNum_ = _of.formNum_;
  var ymd_ = require('./orders.js').ymd_;
}

function canReceive(person) { return hasRole(person, '入荷') || hasRole(person, '管理'); }
var RECEIVE_ONLY_MSG_ = 'この画面は入荷の担当だけが使えます';

function rcBlank_(v) { return v === '' || v === null || v === undefined; }
function rcDay_(v) { var x = formDate_(v); return x ? ymd_(x) : ''; }
/** 実績数：数字で0以上。それ以外は null。 */
function rcQty_(v) { if (rcBlank_(v)) return null; var n = formNum_(v); return typeof n === 'number' && n >= 0 ? n : null; }

/** その日が予定日の行と、予定日を過ぎて実績が無い行。遅れたものが先（予定日の古い順）。 */
function receiptDay(date, receipts, lines) {
  var day = rcDay_(date), names = {};
  (lines || []).forEach(function (l) { names[l.明細ID] = l.品名; });
  var rows = [];
  (receipts || []).forEach(function (r) {
    var p = rcDay_(r.入荷予定日);
    if (!p || !rcBlank_(r.実績数) || p > day) return;
    rows.push({ 入荷ID: r.入荷ID, 明細ID: r.明細ID, 便ID: r.便ID, 品名: names[r.明細ID] || '', 予定日: r.入荷予定日, 予定数: r.予定数, 納品場所: r.納品場所, 賞味期限: r.賞味期限, 遅れ: p < day, _p: p });
  });
  rows.sort(function (a, b) { return a._p < b._p ? -1 : a._p > b._p ? 1 : String(a.入荷ID) < String(b.入荷ID) ? -1 : 1; });
  rows.forEach(function (r) { delete r._p; });
  return { rows: rows };
}

/**
 * チェックした行を入荷済みにする。入荷日＝その日、確認者＝ログインしている人。
 * 実績数が数字でない・0未満は errors。予定数の2倍を超えるものは confirms（画面で確かめ、force で送り直したら通す）。どちらかがあれば何も書かない。
 */
function batchReceiptChanges(date, entries, person, receipts, force) {
  if (!canReceive(person)) return { changes: [], errors: [RECEIVE_ONLY_MSG_], confirms: [] };
  var day = formDate_(date);
  if (!day) return { changes: [], errors: ['入荷日が正しくありません'], confirms: [] };
  var byId = {};
  (receipts || []).forEach(function (r) { byId[r.入荷ID] = r; });
  var changes = [], errors = [], confirms = [];
  (entries || []).forEach(function (e) {
    var r = byId[e.入荷ID];
    if (!r) { errors.push(e.入荷ID + ': 入荷の行が見つかりません'); return; }
    if (!rcBlank_(r.実績数)) { errors.push(e.入荷ID + ': 入荷済みです'); return; }
    var q = rcQty_(e.実績数);
    if (q === null) { errors.push(e.入荷ID + ': 実績数が正しくありません'); return; }
    var plan = Number(formNum_(r.予定数));
    if (!force && plan > 0 && q > plan * 2) confirms.push(e.入荷ID + ': 実績数 ' + q + ' が予定数 ' + plan + ' の2倍を超えています');
    var ch = { 入荷日: day, 実績数: q };
    if (!rcBlank_(e.賞味期限)) ch.賞味期限 = String(e.賞味期限).trim();
    ch.確認者 = person.email;
    changes.push({ 入荷ID: e.入荷ID, changes: ch });
  });
  if (errors.length || confirms.length) return { changes: [], errors: errors, confirms: confirms };
  return { changes: changes, errors: [], confirms: [] };
}

/** 各行の「詳細」で書ける列。これ以外の列は受けない。 */
var RECEIPT_DETAIL_FIELDS_ = { 納品書日付: 'date', 納品書単価: 'num', 納品書数量: 'num', 納品書金額: 'num', 品質コード: 'text', COOOLa登録: 'text', 入荷報告メール: 'text', 賞味期限: 'text' };

function receiptDetailChanges(receiptId, detail, person, receipts) {
  if (!canReceive(person)) return { changes: {}, errors: [RECEIVE_ONLY_MSG_] };
  if (!(receipts || []).some(function (r) { return r.入荷ID === receiptId; })) return { changes: {}, errors: [receiptId + ': 入荷の行が見つかりません'] };
  var ch = {}, errors = [];
  Object.keys(detail || {}).forEach(function (k) {
    var type = RECEIPT_DETAIL_FIELDS_[k], v = detail[k];
    if (!type || v === undefined) return;
    if (rcBlank_(v)) { ch[k] = ''; return; }
    if (type === 'date') { var x = formDate_(v); if (x) ch[k] = x; else errors.push(k + 'が正しくありません'); }
    else if (type === 'num') { var n = formNum_(v); if (typeof n === 'number') ch[k] = n; else errors.push(k + 'が正しくありません'); }
    else ch[k] = String(v).trim();
  });
  return errors.length ? { changes: {}, errors: errors } : { changes: ch, errors: [] };
}

/** 便のない入荷（国内の仕入先・LOEM など）。発注中の明細を選び、便IDなしの行にする（今のシート入力と同じ形）。 */
function unplannedReceiptRow(form, person, lines, existingIds, now) {
  if (!canReceive(person)) return { row: null, errors: [RECEIVE_ONLY_MSG_] };
  var l = (lines || []).filter(function (x) { return x.明細ID === form.明細ID; })[0];
  var errors = [];
  if (!l) errors.push('発注明細が見つかりません: ' + (form.明細ID || '（未選択）'));
  else if (l.状態 !== '発注中') errors.push(form.明細ID + ' は発注中ではありません（' + l.状態 + '）');
  var day = formDate_(form.入荷日);
  if (!day) errors.push('入荷日が正しくありません');
  var q = rcQty_(form.実績数);
  if (q === null) errors.push('実績数が正しくありません');
  if (errors.length) return { row: null, errors: errors };
  return { row: { 入荷ID: nextSerialId('RC', now, existingIds || []), 明細ID: l.明細ID, 便ID: '', 入荷予定日: '', 予定数: '', 納品場所: String(form.納品場所 || '').trim(), 入荷日: day, 実績数: q, 賞味期限: String(form.賞味期限 || '').trim(), 確認者: person.email }, errors: [] };
}

if (typeof module !== 'undefined') module.exports = { canReceive: canReceive, receiptDay: receiptDay, batchReceiptChanges: batchReceiptChanges, receiptDetailChanges: receiptDetailChanges, unplannedReceiptRow: unplannedReceiptRow };
