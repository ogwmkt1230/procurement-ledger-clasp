function aliases_(s) { return String(s || '').split('|').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); }
function normDest_(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }

/** NXの配達先の書き方 → 配達先マスタのコード（名称か別名に一致）。引き当てられなければ要確認の文言を返す。 */
function resolveDest(name, dests) {
  var n = normDest_(name);
  if (!n) return { code: '', flag: '' };
  var hit = (dests || []).filter(function (d) {
    return [d.名称].concat(String(d.別名 || '').split('|')).some(function (a) { return normDest_(a) && normDest_(a) === n; });
  })[0];
  return hit ? { code: String(hit.配達先コード), flag: '' } : { code: '', flag: '配達先不明: ' + String(name).replace(/\s*\n\s*/g, ' ').trim() };
}
function containsEither_(a, b) { a = a.toLowerCase(); b = b.toLowerCase(); return a.indexOf(b) >= 0 || b.indexOf(a) >= 0; }

/** 品目1つに対する明細候補（最大3件、score降順・納期の早い順）。 */
function matchCandidates(item, shipper, openLines, backlog, suppliers, items) {
  var sh = String(shipper || '').toLowerCase();
  var supplierCodes = suppliers.filter(function (s) {
    return aliases_(s.shipper別名).some(function (a) { return sh.indexOf(a) >= 0; });
  }).map(function (s) { return s.仕入先コード; });
  if (!supplierCodes.length) return [];
  var itemByCode = {};
  items.forEach(function (it) { itemByCode[it.商品コード] = it; });
  var out = [];
  openLines.forEach(function (l) {
    if (supplierCodes.indexOf(l.仕入先コード) < 0 || l.状態 === '取消') return;
    var b = backlog.get(l.明細ID);
    var rem = b ? b.remaining : 0;
    if (rem <= 0) return;
    var score = 50, reasons = ['仕入先一致'];
    var master = itemByCode[l.商品コード] || {};
    var names = [master.品名, l.品名].concat(aliases_(master.別名)).filter(Boolean);
    if (names.some(function (n) { return containsEither_(String(item.name), String(n)); })) { score += 40; reasons.push('品名一致'); }
    if (item.qty <= rem) { score += 10; reasons.push('数量が残数以内'); } else reasons.push('数量が残数超過');
    out.push({ 明細ID: l.明細ID, score: score, reasons: reasons, _due: dueMonthKey(l.納期予定月) });
  });
  out.sort(function (a, b) { return b.score - a.score || (a._due < b._due ? -1 : a._due > b._due ? 1 : 0); });
  return out.slice(0, 3).map(function (c) { return { 明細ID: c.明細ID, score: c.score, reasons: c.reasons }; });
}

if (typeof module !== 'undefined') { var dueMonthKey = require('./orders.js').dueMonthKey; }
if (typeof module !== 'undefined') { var _ids2 = require('./ids.js'); var nextSerialId = _ids2.nextSerialId, lineId = _ids2.lineId; }

function same_(a, b) {
  var ea = a === null || a === undefined || a === '', eb = b === null || b === undefined || b === '';
  if (ea || eb) return ea && eb;
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  return String(a) === String(b);
}
function blank_(v) { return v === null || v === undefined || v === ''; }
function diff_(oldRow, newVals) {
  var ch = {};
  Object.keys(newVals).forEach(function (k) { if (!same_(oldRow[k], newVals[k])) ch[k] = newVals[k]; });
  return ch;
}

var NX_SHIP_FIELDS_ = ['発地', 'shipper', 'INV NO', 'H B/L', 'M B/L', 'VESSEL', 'ETD', 'ETA', 'NX管理番号', '輸入許可日', '倉庫連絡日', '納品確認日'];

/** NXの便をキー（発地|No.）で突き合わせる。手入力の便には触らない。 */
function upsertShipments(existing, parsed, now) {
  var byKey = {}, ids = existing.map(function (r) { return r.便ID; });
  existing.forEach(function (r) { if (r.NX便キー) byKey[r.NX便キー] = r; });
  var inserts = [], updates = [];
  parsed.forEach(function (p) {
    var vals = {};
    NX_SHIP_FIELDS_.forEach(function (f) { vals[f] = p[f] === undefined ? '' : p[f]; });
    var old = byKey[p.key];
    if (old) {
      var ch = diff_(old, vals);
      Object.keys(ch).forEach(function (k) { if (blank_(ch[k]) && !blank_(old[k])) delete ch[k]; });
      if (Object.keys(ch).length) updates.push({ idField: '便ID', id: old.便ID, changes: ch });
      return;
    }
    var id = nextSerialId('SH', now, ids);
    ids.push(id);
    var row = Object.assign({ 便ID: id, NX便キー: p.key, 取込元: 'NX', 取込日時: now }, vals);
    byKey[p.key] = row;
    inserts.push(row);
  });
  return { inserts: inserts, updates: updates };
}

/** 品目1つ＝出荷明細1行。キーは 便ID|コンテナ|品名|出現順（数量は含めない）。確定済みの紐付は上書きしない。 */
function itemNameOf_(text) {
  var t = String(text || '');
  if (t.indexOf('（読めない）') === 0 || t.indexOf('：') < 0) return t;
  return t.slice(0, t.lastIndexOf('：'));
}
/** 出荷明細ID（便ID-枝番2桁）の枝番の、便ごとの最大。 */
function maxBranches_(ids) {
  var out = {};
  ids.forEach(function (id) {
    var m = String(id === null || id === undefined ? '' : id).match(/^(.+)-(\d{2})$/);
    if (m) out[m[1]] = Math.max(out[m[1]] || 0, Number(m[2]));
  });
  return out;
}
/** usedIds：入荷に残っている出荷明細ID。出荷明細の行を消したあとも、入荷が指しているIDは新しい行に使い回さない。 */
function upsertShipLines(existing, parsed, shipIdByKey, dests, usedIds) {
  var byKey = {}, cnt = {};
  var keyOf = function (shipId, cont, name, n) { return [shipId, cont, name, n].join('|'); };
  var branch = maxBranches_(existing.map(function (r) { return r.出荷明細ID; }).concat(usedIds || []));
  existing.forEach(function (r) {
    var k0 = [r.便ID, r.コンテナNO, itemNameOf_(r.品目テキスト)].join('|');
    cnt[k0] = (cnt[k0] || 0) + 1;
    byKey[k0 + '|' + cnt[k0]] = r;
  });
  var inserts = [], updates = [], seen = {}, matched = {}, touchedShips = {};
  parsed.forEach(function (p) {
    var shipId = shipIdByKey.get(p.key);
    if (!shipId) return;
    touchedShips[shipId] = true;
    var entries = p.items.length ? p.items.map(function (it) { return { name: it.name, text: it.name + '：' + it.qty, qty: it.qty }; })
      : [{ name: p.品目テキスト ? '（読めない）' + p.品目テキスト : '', text: p.品目テキスト ? '（読めない）' + p.品目テキスト : '', qty: '' }];
    entries.forEach(function (e) {
      var k0 = [shipId, p.コンテナNO, e.name].join('|');
      seen[k0] = (seen[k0] || 0) + 1;
      var dest = dests ? resolveDest(p.配達先名, dests) : { code: p.配達先名, flag: '' };
      var vals = { 品目テキスト: e.text, コンテナタイプ: p.コンテナタイプ, 数量: e.qty, 配達予定日: p.配達予定日 || '', 配達先コード: dest.code,
        要確認: (p.要確認 || []).concat(dest.flag ? [dest.flag] : []).join(' / ') };
      var old = byKey[k0 + '|' + seen[k0]];
      if (old) {
        matched[old.出荷明細ID] = true;
        var ch = diff_(old, vals);
        if (Object.keys(ch).length) updates.push({ idField: '出荷明細ID', id: old.出荷明細ID, changes: ch });
        return;
      }
      branch[shipId] = (branch[shipId] || 0) + 1;
      var row = Object.assign({ 出荷明細ID: lineId(shipId, branch[shipId]), 便ID: shipId, コンテナNO: p.コンテナNO, 明細ID: '', 紐付状態: '未紐付', 候補: '' }, vals);
      Object.defineProperty(row, '_item', { enumerable: false, writable: true, value: { name: e.name, qty: e.qty } });
      inserts.push(row);
    });
  });
  var stale = existing.filter(function (r) { return touchedShips[r.便ID] && !matched[r.出荷明細ID]; });
  return { inserts: inserts, updates: updates, stale: stale };
}

/** 入荷予定を持つ出荷明細（コンテナの品目1行）：確定で、明細IDと出荷明細IDがある。入荷とは出荷明細IDで結ぶ。 */
function planLine_(s) { return s.紐付状態 === '確定' && !blank_(s.明細ID) && !blank_(s.出荷明細ID); }
function received_(r) { return !blank_(r.実績数); }
function linesById_(shipLines) {
  var byId = {};
  shipLines.forEach(function (s) { if (!blank_(s.出荷明細ID)) byId[s.出荷明細ID] = s; });
  return byId;
}

/** 確定済み出荷明細の変更（日付・数量・場所）を、出荷明細IDで結んだ、まだ入荷していない入荷予定に反映する。 */
function receiptPlanUpdates(shipLines, receipts) {
  var byId = linesById_(shipLines.filter(planLine_));
  var out = [];
  receipts.forEach(function (r) {
    var s = blank_(r.入荷ID) || blank_(r.出荷明細ID) || received_(r) ? null : byId[r.出荷明細ID];
    if (!s) return;
    var ch = diff_(r, { 入荷予定日: s.配達予定日 || '', 予定数: s.数量, 納品場所: s.配達先コード });
    if (Object.keys(ch).length) out.push({ idField: '入荷ID', id: r.入荷ID, changes: ch });
  });
  return out;
}

/**
 * 出荷明細の明細ID・便IDを、出荷明細IDで結んだ入荷に揃える（入荷済みの行も。実績はその出荷明細の品目のものなので）。
 * 人が出荷明細を直したとき（編集した行）にだけ使い、NX取り込みでは使わない（入荷の側で直した明細IDを、取り込みのたびに戻さないため）。
 */
function receiptLinkUpdates(shipLines, receipts) {
  var byId = linesById_(shipLines.filter(planLine_));
  var out = [];
  receipts.forEach(function (r) {
    var s = blank_(r.入荷ID) || blank_(r.出荷明細ID) ? null : byId[r.出荷明細ID];
    if (!s) return;
    var ch = diff_(r, { 明細ID: s.明細ID, 便ID: s.便ID });
    if (Object.keys(ch).length) out.push({ idField: '入荷ID', id: r.入荷ID, changes: ch });
  });
  return out;
}

/**
 * 手入力の出荷明細で、便IDがあって出荷明細IDが空の行に「便ID-枝番2桁」を振る（入荷予定はこのIDで結ぶ）。範囲 [first, last) の行だけ。
 * 枝番は、出荷明細と、入荷に残っている出荷明細ID（usedIds）の最大+1。振った行は新しいオブジェクト、変えない行は元のまま返す。
 */
function assignShipLineIds(all, first, last, usedIds) {
  var branch = maxBranches_(all.map(function (r) { return r.出荷明細ID; }).concat(usedIds || []));
  return all.slice(first, last).map(function (r) {
    if (!blank_(r.出荷明細ID) || blank_(r.便ID)) return r;
    branch[r.便ID] = (branch[r.便ID] || 0) + 1;
    return Object.assign({}, r, { 出荷明細ID: lineId(r.便ID, branch[r.便ID]) });
  });
}

/** 手入力の便で便IDが空の行に採番する。 */
function assignShipmentIds(rows, existingIds) {
  var ids = (existingIds || []).slice();
  return rows.map(function (r) {
    if (r.便ID) return r;
    var d = r.ETD instanceof Date ? r.ETD : new Date();
    var id = nextSerialId('SH', d, ids);
    ids.push(id);
    return Object.assign({}, r, { 便ID: id, 取込元: r.取込元 || '手入力' });
  });
}

function shipmentFolderName(s) {
  return [s.便ID, s.shipper, s['H B/L'] || s['M B/L'] || 'BL未定'].map(function (x) { return String(x || '').trim().replace(/[\\/:*?"<>|]/g, '_'); }).join('_');
}

/** 確定済み出荷明細（コンテナの品目1行）ごとに入荷予定を1行。その出荷明細IDの入荷行がまだ無いものから作る。 */
function buildReceiptPlans(shipLines, receipts, lines) {
  var have = {};
  receipts.forEach(function (r) { if (!blank_(r.出荷明細ID)) have[r.出荷明細ID] = true; });
  var out = [];
  shipLines.forEach(function (s) {
    if (!planLine_(s) || have[s.出荷明細ID]) return;
    have[s.出荷明細ID] = true;
    out.push({ 入荷ID: '', 明細ID: s.明細ID, 便ID: s.便ID, 出荷明細ID: s.出荷明細ID, 入荷予定日: s.配達予定日 || '', 予定数: s.数量, 納品場所: s.配達先コード });
  });
  return out;
}

/** 入荷のうち、確定の出荷明細からシステムが書く列。これ以外の列に値が1つでもあれば人の記録とみなし、消さない。 */
var RECEIPT_PLAN_FIELDS_ = ['入荷ID', '明細ID', '便ID', '入荷予定日', '予定数', '納品場所', '出荷明細ID'];
function untouchedReceipt_(r) {
  return Object.keys(r).every(function (k) { return RECEIPT_PLAN_FIELDS_.indexOf(k) >= 0 || blank_(r[k]) || r[k] === false; });
}

/**
 * 入荷と出荷明細のつながりの問題 [{ receipt, kind, line }]。出荷明細IDのある入荷は、その出荷明細が
 * 無い（gone）・確定でない（unconfirmed）・明細IDか便IDが違う（mismatch）とき。
 * 出荷明細IDの無い入荷は、便IDがあれば noLineId（手で足した行）。便IDも無い入荷（移行の入荷済み・国内の入荷）は対象外。
 */
function receiptLinkIssues(shipLines, receipts) {
  var byId = linesById_(shipLines);
  var out = [];
  receipts.forEach(function (r) {
    if (blank_(r.出荷明細ID)) { if (!blank_(r.便ID)) out.push({ receipt: r, kind: 'noLineId', line: null }); return; }
    var s = byId[r.出荷明細ID];
    if (!s) out.push({ receipt: r, kind: 'gone', line: null });
    else if (!planLine_(s)) out.push({ receipt: r, kind: 'unconfirmed', line: s });
    else if (!same_(s.明細ID, r.明細ID) || !same_(s.便ID, r.便ID)) out.push({ receipt: r, kind: 'mismatch', line: s });
  });
  return out;
}

/** 消してよい入荷予定：出荷明細が消えた・確定でなくなった予定のうち、自動で作った行（入荷IDあり）で、システムが書く列のほかに何も書かれていないもの。 */
function orphanReceiptPlans(shipLines, receipts) {
  return receiptLinkIssues(shipLines, receipts).filter(function (x) {
    return (x.kind === 'gone' || x.kind === 'unconfirmed') && !blank_(x.receipt.入荷ID) && untouchedReceipt_(x.receipt);
  }).map(function (x) { return x.receipt; });
}

/** 消す直前の確かめ：読み直した行が、消すと決めた予定と入荷ID・便ID・明細ID・出荷明細IDが同じで、まだ何も書かれていないか。 */
function samePlanStillUntouched(target, current) {
  if (!current || blank_(target.入荷ID)) return false;
  return ['入荷ID', '便ID', '明細ID', '出荷明細ID'].every(function (k) { return same_(current[k], target[k]); }) && untouchedReceipt_(current);
}

function dt_(v) { if (!v) return null; var d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? null : d; }

function shipmentStage(ship, shipLines, receipts, today) {
  var mine = shipLines.filter(function (l) { return l.便ID === ship.便ID && l.紐付状態 === '確定'; });
  if (mine.length) {
    // 入荷実績は出荷明細（コンテナ）ごとに見る。出荷明細IDの無い入荷（手で足した行）は、同じ明細の行に当てる
    var gotLine = {}, gotKey = {};
    receipts.forEach(function (r) {
      if (r.便ID !== ship.便ID || !received_(r)) return;
      if (!blank_(r.出荷明細ID)) gotLine[r.出荷明細ID] = true; else gotKey[r.明細ID] = true;
    });
    if (mine.every(function (l) { return gotLine[l.出荷明細ID] || gotKey[l.明細ID]; })) return '納品済';
  }
  // NXの表で納品確認済みの便（切替前に届いた便を含む）
  if (dt_(ship.納品確認日)) return '納品済';
  if (dt_(ship.倉庫連絡日)) return '倉庫連絡済';
  if (dt_(ship.輸入許可日)) return '輸入許可済';
  var etd = dt_(ship.ETD), eta = dt_(ship.ETA);
  if (eta && eta <= today) return '入港済';
  if (etd && etd <= today) return '輸送中';
  return '出航前';
}

if (typeof module !== 'undefined') module.exports = { itemNameOf_: itemNameOf_, resolveDest: resolveDest, receiptPlanUpdates: receiptPlanUpdates, receiptLinkUpdates: receiptLinkUpdates, buildReceiptPlans: buildReceiptPlans, receiptLinkIssues: receiptLinkIssues, orphanReceiptPlans: orphanReceiptPlans, samePlanStillUntouched: samePlanStillUntouched, assignShipLineIds: assignShipLineIds, shipmentStage: shipmentStage, matchCandidates: matchCandidates, upsertShipments: upsertShipments, upsertShipLines: upsertShipLines, assignShipmentIds: assignShipmentIds, shipmentFolderName: shipmentFolderName };
