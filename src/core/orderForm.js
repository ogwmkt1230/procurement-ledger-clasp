/** 発注画面（1発注＝1画面）の入力を、発注明細入力の行にする。ルールはシート入力（handleInputEdit_）と同じ関数を使う。 */
if (typeof module !== 'undefined') {
  var _o = require('./orders.js'); var lineAmountJpy = _o.lineAmountJpy, accountingClass = _o.accountingClass, validateInputRow = _o.validateInputRow, num_ = _o.num_, ymd_ = _o.ymd_;
  var _i = require('./ids.js'); var nextSerialId = _i.nextSerialId, lineId = _i.lineId;
  var canSeeBrand = require('./staff.js').canSeeBrand;
}

/** 共通の欄（全品目に同じ値）と、品目ごとの欄。通貨・換算レート・支払条件は上の欄が初期値で、品目ごとに直せる。 */
var ORDER_HEAD_FIELDS_ = ['ブランド', '仕入先コード', '発注日', '稟議AP'];
var ORDER_PER_LINE_DEFAULTS_ = ['通貨', '換算レート', '支払条件'];
var ORDER_ITEM_FIELDS_ = ['種別', '商品コード', '品名', '単価', '仕入先単位', '入数', '数量', '納期予定月', 'メモ'];

function blankV_(v) { return v === '' || v === null || v === undefined; }

/** 画面の日付（'2026-12-03'・'2026/12/3'・Date）をその日の Date に。読めなければ ''。 */
function formDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v;
  var m = String(blankV_(v) ? '' : v).match(/^\s*(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
}
function formNum_(v) { if (blankV_(v)) return ''; var n = num_(v); return isNaN(n) ? String(v) : n; }

/** 1品目分の行（ID なし）。金額・会計区分・要確認はシートと同じ関数で入れる。 */
function formLine_(form, it, kinds) {
  var r = {};
  ORDER_HEAD_FIELDS_.forEach(function (k) { r[k] = form[k] === undefined ? '' : form[k]; });
  r.発注日 = formDate_(form.発注日);
  r.稟議AP = String(r.稟議AP || '').trim();
  ORDER_PER_LINE_DEFAULTS_.forEach(function (k) { r[k] = blankV_(it[k]) ? (form[k] === undefined ? '' : form[k]) : it[k]; });
  ORDER_ITEM_FIELDS_.forEach(function (k) { r[k] = it[k] === undefined ? '' : it[k]; });
  ['単価', '入数', '数量', '換算レート'].forEach(function (k) { r[k] = formNum_(r[k]); });
  r.納期予定月 = String(r.納期予定月 || '').trim();
  return finishLine_(r, kinds);
}
function finishLine_(r, kinds) {
  var amt = lineAmountJpy(r);
  r['金額(円)'] = amt === null ? '' : amt;
  r.会計区分 = accountingClass(r.種別, kinds, r.仕入先コード);
  if (!r.状態) r.状態 = '発注中';
  r.要確認 = validateInputRow(r).join(' / ');
  return r;
}

/** 新しい発注。既存の発注には合流させず、必ず新しい発注ID（発注日の月の連番）にする。エラーがあれば行は返さない。 */
function orderFormToRows(form, person, masters, existingOrderIds, now) {
  if (!canSeeBrand(person, form.ブランド)) return { rows: [], errors: ['このブランドは担当外です'] };
  var items = form.items || [];
  if (!items.length) return { rows: [], errors: ['品目がありません'] };
  var kinds = (masters && masters.kinds) || [];
  var lines = items.map(function (it) { return formLine_(form, it, kinds); });
  var errors = [];
  lines.forEach(function (r, i) { if (r.要確認) errors.push((i + 1) + '行目: ' + r.要確認); });
  if (errors.length) return { rows: [], errors: errors };
  var oid = nextSerialId('PO', lines[0].発注日 || now, existingOrderIds || []);
  lines.forEach(function (r, i) { r.発注ID = oid; r.明細ID = lineId(oid, i + 1); });
  return { rows: lines, errors: [] };
}

/** 二度押し・二つのタブで同じ発注を2回登録しないためのキー。 */
function orderFormKey(form) {
  var d = formDate_(form.発注日);
  var head = [form.ブランド, form.仕入先コード, d ? ymd_(d) : '', String(form.稟議AP || '').trim()].join('|');
  return head + '|' + (form.items || []).map(function (it) { return [it.商品コード || it.品名 || '', formNum_(it.数量), formNum_(it.単価)].join(':'); }).join(',');
}

function sameVal_(a, b) {
  if (blankV_(a) && blankV_(b)) return true;
  if (a instanceof Date || b instanceof Date) { var x = formDate_(a), y = formDate_(b); return !!x && !!y && ymd_(x) === ymd_(y); }
  var na = num_(a), nb = num_(b);
  if (!blankV_(a) && !blankV_(b) && !isNaN(na) && !isNaN(nb)) return na === nb;
  return String(blankV_(a) ? '' : a) === String(blankV_(b) ? '' : b);
}

/**
 * 既存の発注を開いて直したときの変更。発注ID・明細IDは変えない。品目に明細IDが無い行は、同じ発注IDの次の枝番で足す（adds）。
 * 返す changes は変わった列だけ（金額・会計区分・要確認も引き直して、変わったときだけ）。
 */
function orderEditToChanges(form, currentRows, person, masters) {
  var kinds = (masters && masters.kinds) || [];
  var mine = (currentRows || []).filter(function (r) { return r.発注ID === form.発注ID; });
  if (!mine.length) return { changes: [], adds: [], errors: ['発注が見つかりません: ' + form.発注ID] };
  var brandOk = canSeeBrand(person, form.ブランド) && mine.every(function (r) { return canSeeBrand(person, r.ブランド); });
  if (!brandOk) return { changes: [], adds: [], errors: ['このブランドは担当外です'] };
  var byId = {}, maxB = 0;
  mine.forEach(function (r) { byId[r.明細ID] = r; maxB = Math.max(maxB, parseInt(String(r.明細ID).slice(-2), 10) || 0); });
  var changes = [], adds = [], errors = [];
  (form.items || []).forEach(function (it, i) {
    var next = formLine_(form, it, kinds);
    if (next.要確認) errors.push((i + 1) + '行目: ' + next.要確認);
    if (blankV_(it.明細ID)) { adds.push(next); return; }
    var cur = byId[it.明細ID];
    if (!cur) { errors.push((i + 1) + '行目: この発注の明細ではありません: ' + it.明細ID); return; }
    // 画面が送らなかった列（メモ・行ごとの支払条件・触っていない納期予定月など）は今の値のまま。送らない＝変えない
    ORDER_PER_LINE_DEFAULTS_.concat(ORDER_ITEM_FIELDS_).forEach(function (k) { if (it[k] === undefined) next[k] = cur[k]; });
    next.状態 = cur.状態;
    next = finishLine_(next, kinds);
    var ch = {};
    ORDER_HEAD_FIELDS_.concat(ORDER_PER_LINE_DEFAULTS_, ORDER_ITEM_FIELDS_, ['金額(円)', '会計区分', '要確認']).forEach(function (k) {
      if (!sameVal_(cur[k], next[k])) ch[k] = next[k];
    });
    if (Object.keys(ch).length) changes.push({ 明細ID: it.明細ID, changes: ch });
  });
  if (errors.length) return { changes: [], adds: [], errors: errors };
  adds.forEach(function (r) { maxB++; r.発注ID = form.発注ID; r.明細ID = lineId(form.発注ID, maxB); });
  return { changes: changes, adds: adds, errors: [] };
}

/** 既存の発注に品目を足すときの二度押し検出のキー。足す品目（明細IDの無い行）が無ければ ''。 */
function orderAddKey(orderId, form) {
  var adds = (form.items || []).filter(function (it) { return blankV_(it.明細ID); });
  if (!adds.length) return '';
  return orderId + '|' + orderFormKey({ ブランド: form.ブランド, 仕入先コード: form.仕入先コード, 発注日: form.発注日, 稟議AP: form.稟議AP, items: adds });
}

/** 明細の状態を変える。画面からは「取消」「完了」だけ（行は消さない）。 */
function statusChange(row, status) {
  if (status !== '取消' && status !== '完了') return { error: '状態は「取消」か「完了」だけにできます' };
  return { changes: { 状態: status } };
}

if (typeof module !== 'undefined') module.exports = { orderAddKey: orderAddKey, orderFormToRows: orderFormToRows, orderFormKey: orderFormKey, orderEditToChanges: orderEditToChanges, statusChange: statusChange, formDate_: formDate_, formNum_: formNum_ };
