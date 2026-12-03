/** 確定の画面（便ごとにまとめて確定）。表示データと、確定・やり直しで出荷明細に書く変更を作る。書いた後の入荷予定は handleShipLineEdit_ と同じ処理で作る。 */
if (typeof module !== 'undefined') {
  var matchCandidates = require('./shipments.js').matchCandidates;
  var itemNameOf_ = require('./shipments.js').itemNameOf_;
  var computeBacklog = require('./backlog.js').computeBacklog;
  var _st = require('./staff.js'); var shipLineBrand = _st.shipLineBrand, canSeeBrand = _st.canSeeBrand;
}

/** 切替日（スクリプトプロパティの '2027/01/05'・'2027-01-05' や Date）→ その日の0時。読めなければ null（未設定と同じ）。 */
function cutoverDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  var m = String(v || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function noGoods_(s) { return [s.品目テキスト, s.数量].every(function (v) { return v === '' || v === null || v === undefined; }); }
function confirmed_(s) { return s.紐付状態 === '確定' && !!s.明細ID; }
function cfDate_(v) { if (!v) return null; var d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? null : d; }

/**
 * 14日ルール（V_突合エラー と毎朝の通知の「確定待ち」）：配達予定日から14日たっても確定（明細IDあり）になっていない出荷明細。
 * 切替日より前に届いたものと、品目が同じ便の別の行にある空の行（NXは便の品目を最初の行にまとめて書く。#6）は除く。
 */
function isAwaitingConfirm(s, today, cutover, hasGoodsByShip) {
  var d = cfDate_(s.配達予定日), from = cutoverDate_(cutover);
  if (!d || d > new Date(today.getTime() - 14 * 864e5) || (from && d < from) || confirmed_(s)) return false;
  return !(noGoods_(s) && hasGoodsByShip[s.便ID]);
}

function shipById_(data) { var m = {}; (data.shipments || []).forEach(function (s) { m[s.便ID] = s; }); return m; }
function lineById_(data) { var m = {}; (data.lines || []).forEach(function (l) { m[l.明細ID] = l; }); return m; }

/** この人が確定できる、まだ確定していない出荷明細（品目のある行）。 */
function myOpenShipLines_(person, data) {
  var ships = shipById_(data);
  return (data.shipLines || []).filter(function (s) {
    if (confirmed_(s) || noGoods_(s) || !s.出荷明細ID) return false;
    return canSeeBrand(person, shipLineBrand(s, ships[s.便ID], data.suppliers, data.lines));
  });
}

/** 確定待ちの便の一覧（担当ブランドの、まだ確定していない品目がある便）。 */
function shipmentsToConfirm(person, data) {
  var ships = shipById_(data), count = {}, order = [], due = {};
  myOpenShipLines_(person, data).forEach(function (s) {
    if (!count[s.便ID]) { count[s.便ID] = 0; order.push(s.便ID); }
    count[s.便ID]++;
    var d = cfDate_(s.配達予定日);
    if (d && (!due[s.便ID] || d < due[s.便ID])) due[s.便ID] = d;
  });
  return order.map(function (id) {
    var sh = ships[id] || {};
    return { 便ID: id, 発地: sh.発地 || '', shipper: sh.shipper || '', ETA: sh.ETA || '', 配達予定日: due[id] || '', 行数: count[id] };
  });
}

/** 便を開いたときの中身。担当ブランドの未確定の行だけ。選択は今の明細ID、無ければ候補1位。 */
function confirmView(shipId, person, data) {
  var ships = shipById_(data), lines = lineById_(data);
  var backlog = computeBacklog(data.lines || [], data.receipts || []);
  var rows = myOpenShipLines_(person, data).filter(function (s) { return s.便ID === shipId; }).map(function (s) {
    var c = matchCandidates({ name: itemNameOf_(s.品目テキスト), qty: Number(s.数量) || 0 }, (ships[shipId] || {}).shipper, data.lines || [], backlog, data.suppliers || [], data.items || [])
      .filter(function (x) { var l = lines[x.明細ID]; return l && canSeeBrand(person, l.ブランド); });
    var sel = s.明細ID || (c[0] ? c[0].明細ID : '');
    var b = backlog.get(sel);
    return { 出荷明細ID: s.出荷明細ID, 明細ID: s.明細ID || '', 紐付状態: s.紐付状態 || '', コンテナNO: s.コンテナNO, 品目テキスト: s.品目テキスト, 数量: s.数量, 配達予定日: s.配達予定日, 配達先コード: s.配達先コード, 候補: c, 選択: sel, 残: b ? b.remaining : '' };
  });
  var sel = rows.map(function (r) { return { 出荷明細ID: r.出荷明細ID, 明細ID: r.選択, 数量: r.数量 }; });
  return { 便: ships[shipId] || { 便ID: shipId }, rows: rows, 合計: confirmTotals_(sel, lines, backlog) };
}

function confirmTotals_(selections, lines, backlog) {
  var sum = {}, order = [];
  selections.forEach(function (x) {
    if (!x.明細ID) return;
    if (sum[x.明細ID] === undefined) { sum[x.明細ID] = 0; order.push(x.明細ID); }
    sum[x.明細ID] += Number(x.数量) || 0;
  });
  return order.map(function (id) {
    var b = backlog.get(id), rem = b ? b.remaining : 0;
    return { 明細ID: id, 品名: (lines[id] || {}).品名 || '', 便の合計: sum[id], 発注の残: rem, 超過: sum[id] > rem };
  });
}

var STALE_MSG_ = '台帳が更新されました。開き直してください';

/**
 * 「この便をまとめて確定」。opened は開いたときの {出荷明細ID, 数量, 品目テキスト}。今の台帳と違えば止める（NX取り込みで変わった）。
 * 明細IDが '' の行は確定しない。今と同じ明細IDで確定済みの行は書かない。発注の残を超えるときは warnings（確定はする。シートでも止めていない）。
 */
function confirmChanges(shipId, selections, opened, person, data) {
  var ships = shipById_(data), lines = lineById_(data), cur = {};
  (data.shipLines || []).forEach(function (s) { cur[s.出荷明細ID] = s; });
  var fail = function (msg) { return { changes: [], warnings: [], error: msg }; };
  for (var i = 0; i < (opened || []).length; i++) {
    var o = opened[i], s = cur[o.出荷明細ID];
    if (!s || s.便ID !== shipId || String(s.数量) !== String(o.数量) || String(s.品目テキスト) !== String(o.品目テキスト)) return fail(STALE_MSG_);
    // 開いたあとで、シートなど別の所で結び先が変わっていたら上書きしない
    if (o.紐付状態 !== undefined && (String(s.紐付状態 || '') !== String(o.紐付状態 || '') || String(s.明細ID || '') !== String(o.明細ID || ''))) return fail(STALE_MSG_);
  }
  var openedIds = (opened || []).map(function (o) { return o.出荷明細ID; });
  var changes = [], chosen = [];
  for (var j = 0; j < (selections || []).length; j++) {
    var x = selections[j], sl = cur[x.出荷明細ID];
    if (!sl || openedIds.indexOf(x.出荷明細ID) < 0) return fail(STALE_MSG_);
    if (!canSeeBrand(person, shipLineBrand(sl, ships[shipId], data.suppliers, data.lines))) return fail(x.出荷明細ID + ' は担当外のブランドの行です');
    if (!x.明細ID) continue;
    var l = lines[x.明細ID];
    if (!l) return fail(x.出荷明細ID + ': 発注明細 ' + x.明細ID + ' が見つかりません');
    if (!canSeeBrand(person, l.ブランド)) return fail(x.出荷明細ID + ': ' + x.明細ID + ' は担当外のブランドの発注です');
    if (l.状態 === '取消') return fail(x.出荷明細ID + ': ' + x.明細ID + ' は取消の発注です');
    chosen.push({ 出荷明細ID: sl.出荷明細ID, 明細ID: x.明細ID, 数量: sl.数量 });
    if (confirmed_(sl) && sl.明細ID === x.明細ID) continue;
    changes.push({ 出荷明細ID: sl.出荷明細ID, changes: { 明細ID: x.明細ID, 紐付状態: '確定' } });
  }
  var backlog = computeBacklog(data.lines || [], data.receipts || []);
  var warnings = confirmTotals_(chosen, lines, backlog).filter(function (t) { return t.超過; })
    .map(function (t) { return t.明細ID + ': 残 ' + t.発注の残 + ' を ' + (t.便の合計 - t.発注の残) + ' 超えます'; });
  return { changes: changes, warnings: warnings, error: null };
}

/** 確定のやり直し（外す）。明細IDを空にして未紐付に戻す。別の発注に付け替えるときは、このあと confirmChanges で選び直す。 */
function unconfirmChanges(shipLineId, person, data) {
  var sl = (data.shipLines || []).filter(function (s) { return s.出荷明細ID === shipLineId; })[0];
  if (!sl) return { changes: null, error: '出荷明細が見つかりません: ' + shipLineId };
  if (!confirmed_(sl)) return { changes: null, error: shipLineId + ' は確定していません' };
  var ship = shipById_(data)[sl.便ID];
  if (!canSeeBrand(person, shipLineBrand(sl, ship, data.suppliers, data.lines))) return { changes: null, error: shipLineId + ' は担当外のブランドの行です' };
  return { changes: { 明細ID: '', 紐付状態: '未紐付' }, error: null };
}

if (typeof module !== 'undefined') module.exports = { isAwaitingConfirm: isAwaitingConfirm, cutoverDate_: cutoverDate_, noGoods_: noGoods_, shipmentsToConfirm: shipmentsToConfirm, confirmView: confirmView, confirmChanges: confirmChanges, unconfirmChanges: unconfirmChanges };
