var SKIP_TABS_ = /税関対応|まとめ|シート\d|発注残|資材単価/;

function migrateBrandPrompt() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('移行するブランド', 'Yunth / Brighte / Straine のどれかを入力', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var brand = res.getResponseText().trim();
  var ids = JSON.parse(getConfig_('YOMI_IDS') || '{}');
  if (!ids[brand]) throw new Error('スクリプトプロパティ YOMI_IDS に ' + brand + ' のIDがありません');
  assertOwner_();
  var ss = SpreadsheetApp.getActive();
  var target = migrationTarget(ss.getId(), ss.getName(), getConfig_('PROD_LEDGER_ID'), brand);
  if (target.isProd) {
    var c = ui.prompt('移行先の確認（本番）', target.message, ui.ButtonSet.OK_CANCEL);
    if (c.getSelectedButton() !== ui.Button.OK || !migrationConfirmed(true, c.getResponseText())) { ui.alert('移行を取りやめました。'); return; }
  } else if (ui.alert('移行先の確認', target.message, ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error('ほかの処理が実行中です');
  var r;
  try { r = migrateBrand(ids[brand], brand); } finally { lock.releaseLock(); }
  ui.alert(brand + ' 移行: 明細 ' + r.lines + '件 / ログ ' + r.logs + '件 / 照合 ' + (r.reconcile.ok ? 'OK' : '差 ' + r.reconcile.diff));
}

/** 旧ヨミ表1本を読み、未完了の発注だけを台帳に入れる。 */
function migrateBrand(spreadsheetId, brand) {
  if (alreadyMigrated(readObjects_('input'), brand)) throw new Error(brand + ' は移行済みです（発注明細入力にメモ「移行:」の行があります）');
  var src = SpreadsheetApp.openById(spreadsheetId);
  var suppliers = readObjects_('mSuppliers');
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');
  var logRows = [], newInput = [], openings = [], pays = [];
  var totals = { oldUnreceived: 0, skippedUnreceived: 0, fromNoPending: 0, expected: 0 };
  src.getSheets().forEach(function (sh) {
    var tab = sh.getName();
    if (SKIP_TABS_.test(tab)) return;
    var values = sh.getDataRange().getValues();
    var hi = values.findIndex(function (r) { return r.map(String).some(function (c) { return c.replace(/\s/g, '') === '管理No.'; }); });
    if (hi < 0) { logRows.push([tab, '', '見出し行（管理No.）なし（移さず）']); return; }
    var supCode = '';
    if (detectLayout(values[hi]) !== 'personal') {
      var sup = suppliers.find(function (s) { return s.仕入先名 && tab.indexOf(s.仕入先名) >= 0; });
      if (!sup) { logRows.push([tab, '', '仕入先マスタに該当なし（タブ名で照合）']); return; }
      supCode = sup.仕入先コード;
    }
    var plan = planTab(values.slice(hi + 1), values[hi], { ブランド: brand, 仕入先コード: supCode, タブ: tab, 移行月: today.slice(0, 7), 移行日: today });
    plan.open.forEach(function (m) {
      newInput.push(m.line);
      openings.push(m.openingReceipt);
      pays.push(m.payments);
    });
    plan.logs.forEach(function (l) { logRows.push([tab, l[0], l[1]]); });
    Object.keys(totals).forEach(function (k) { totals[k] += plan.totals[k] || 0; });
  });
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEETS.input.name);
  var start = sh.getLastRow() + 1;
  appendRowObjects_('input', newInput);
  if (newInput.length) handleInputEdit_(sh, start, newInput.length);
  var written = readObjects_('input').slice(start - 2, start - 2 + newInput.length);
  var recIds = readObjects_('receipts').map(function (r) { return r.入荷ID; });
  var payIds = readObjects_('payments').map(function (p) { return p.支払ID; });
  var now = new Date(), recRows = [], payRows = [];
  written.forEach(function (l, i) {
    if (openings[i]) { var rid = nextSerialId('RC', now, recIds); recIds.push(rid); recRows.push(Object.assign({ 入荷ID: rid, 明細ID: l.明細ID }, openings[i])); }
    pays[i].forEach(function (p) { var pid = nextSerialId('PY', now, payIds); payIds.push(pid); payRows.push(Object.assign({ 支払ID: pid, 発注ID: l.発注ID, 明細ID: l.明細ID, 稟議AP: l.稟議AP }, p)); });
  });
  appendRowObjects_('receipts', recRows);
  appendRowObjects_('payments', payRows);
  var backlog = computeBacklog(written, recRows);
  var ledgerRemaining = 0;
  backlog.forEach(function (b) { ledgerRemaining += b.remaining; });
  var rec = reconcileSummary(totals, ledgerRemaining);
  var ss = SpreadsheetApp.getActive();
  var log = ss.getSheetByName('移行ログ') || ss.insertSheet('移行ログ');
  if (log.getLastRow() === 0) log.appendRow(['日時', 'ブランド', 'タブ', '品名', '内容']);
  var out = logRows.map(function (r) { return [now, brand].concat(r); });
  if (out.length) log.getRange(log.getLastRow() + 1, 1, out.length, 5).setValues(out);
  log.appendRow([now, brand, '（照合）', '', rec.text]);
  return { lines: newInput.length, logs: logRows.length, reconcile: rec };
}
