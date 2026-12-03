/** 支払の画面：発注を選ぶと支払の予定と実績が並び、予定を足す・送金日を入れる。 */
if (typeof module !== 'undefined') {
  var nextSerialId = require('./ids.js').nextSerialId;
  var canSeeBrand = require('./staff.js').canSeeBrand;
  var _pf = require('./orderForm.js'); var formDate_ = _pf.formDate_, formNum_ = _pf.formNum_;
}

var PAYMENT_KINDS_ = ['前金', '中間金', '後金'];

function myOrder_(orderId, person, orders) {
  var o = (orders || []).filter(function (x) { return x.発注ID === orderId; })[0];
  if (!o) return { error: '発注が見つかりません: ' + (orderId || '（未選択）') };
  if (!canSeeBrand(person, o.ブランド)) return { error: 'このブランドは担当外です' };
  return { order: o, error: null };
}

function paymentView(orderId, person, orders, payments) {
  var m = myOrder_(orderId, person, orders);
  if (m.error) return { 発注: null, rows: [], error: m.error };
  var rows = (payments || []).filter(function (p) { return p.発注ID === orderId; }).map(function (p) {
    return { 支払ID: p.支払ID, 明細ID: p.明細ID || '', 区分: p.区分, 予定日: p.予定日, 金額外貨: p.金額外貨, 金額円: p.金額円, 送金日: p.送金日 };
  });
  return { 発注: m.order, rows: rows, error: null };
}

/** 支払予定を足す。区分は前金／中間金／後金、予定日・金額円は必須。稟議APは発注から入れる。 */
function newPaymentRow(form, person, orders, existingIds, now) {
  var m = myOrder_(form.発注ID, person, orders);
  if (m.error) return { row: null, errors: [m.error] };
  var errors = [];
  if (PAYMENT_KINDS_.indexOf(form.区分) < 0) errors.push('区分は前金・中間金・後金から選んでください');
  var day = formDate_(form.予定日);
  if (!day) errors.push('予定日が正しくありません');
  var yen = formNum_(form.金額円);
  if (typeof yen !== 'number' || yen < 0) errors.push('金額円が正しくありません');
  var fx = formNum_(form.金額外貨);
  if (fx !== '' && (typeof fx !== 'number' || fx < 0)) errors.push('金額外貨が正しくありません');
  if (errors.length) return { row: null, errors: errors };
  return { row: { 支払ID: nextSerialId('PY', now, existingIds || []), 発注ID: m.order.発注ID, 明細ID: String(form.明細ID || '').trim(), 区分: form.区分, 予定日: day, 金額外貨: fx, 金額円: yen, 送金日: '', 稟議AP: m.order.稟議AP || '' }, errors: [] };
}

/** 送金したら送金日を入れる（空にすると送金前に戻る）。 */
function remitChanges(paymentId, date, person, payments, orders) {
  var p = (payments || []).filter(function (x) { return x.支払ID === paymentId; })[0];
  if (!p) return { changes: {}, errors: ['支払が見つかりません: ' + paymentId] };
  var m = myOrder_(p.発注ID, person, orders);
  if (m.error) return { changes: {}, errors: [m.error] };
  if (date === '' || date === null || date === undefined) return { changes: { 送金日: '' }, errors: [] };
  var day = formDate_(date);
  return day ? { changes: { 送金日: day }, errors: [] } : { changes: {}, errors: ['送金日が正しくありません'] };
}

if (typeof module !== 'undefined') module.exports = { paymentView: paymentView, newPaymentRow: newPaymentRow, remitChanges: remitChanges };
