/**
 * 入力画面（Web アプリ）のサーバー側。デプロイは「実行ユーザー：自分（台帳の所有者）」「アクセス：ドメイン内」。
 * 開いた人は Session.getActiveUser() で分かり、担当マスタで役割と担当ブランドを引く。書き込みは所有者の権限で、
 * ドキュメントロックを取ってから、今のシート入力と同じ処理（handleInputEdit_・handleShipLineEdit_）を明示的に呼ぶ
 * （スクリプトからの書き込みではシートの編集トリガーが動かないため）。
 */

var WEB_NO_STAFF_MSG_ = '担当マスタに登録がありません。まことさんに連絡してください';
var WEB_BUSY_MSG_ = 'ほかの処理が実行中です。少し待ってから押し直してください';

function doGet() {
  return HtmlService.createTemplateFromFile(webFileName_('web_index')).evaluate()
    .setTitle('統合台帳 入力')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** HTML の部品を読み込む（web_index から <?!= include_('web_order') ?> で使う）。 */
function include_(name) { return HtmlService.createHtmlOutputFromFile(webFileName_(name)).getContent(); }

/** clasp は src/gas/web_index.html を「gas/web_index」の名前で置く。どちらの名前でも引けるようにする。 */
function webFileName_(name) {
  try { HtmlService.createHtmlOutputFromFile('gas/' + name); return 'gas/' + name; } catch (e) { return name; }
}

/** 画面に返す値を JSON にできる形にする。日付は 'YYYY/MM/DD'（google.script.run は Date を返せない）。 */
function webOut_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd');
  if (v instanceof Map) { var o = {}; v.forEach(function (x, k) { o[k] = webOut_(x); }); return o; }
  if (Array.isArray(v)) return v.map(webOut_);
  if (v && typeof v === 'object') { var r = {}; Object.keys(v).forEach(function (k) { r[k] = webOut_(v[k]); }); return r; }
  return v === undefined ? null : v;
}

/** ログイン中の人を担当マスタで引く。いなければ null。 */
function webPerson_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEETS.mStaff.name);
  if (!sh) throw new Error('担当マスタのシートがありません。まことさんに「統合台帳 → 初期設定」を頼んでください');
  return whoIs(Session.getActiveUser().getEmail(), readObjects_('mStaff'));
}

/** 読むだけの呼び出し。担当マスタに無い人には何も返さない。例外は {error} にして画面に出す。 */
function webRead_(fn) {
  try {
    var p = webPerson_();
    if (!p) return { error: WEB_NO_STAFF_MSG_ };
    return webOut_(fn(p));
  } catch (err) {
    console.error(err);
    return { error: String(err && err.message || err) };
  }
}

/** 書く呼び出し。担当マスタで引いてから、ドキュメントロックを取って fn(person) を実行する（NX取り込み・ビュー更新と重ならない）。 */
function webWrite_(fn) {
  try {
    var p = webPerson_();
    if (!p) return { error: WEB_NO_STAFF_MSG_ };
    var lock = LockService.getDocumentLock();
    if (!lock.tryLock(20000)) return { error: WEB_BUSY_MSG_ };
    try {
      return webOut_(fn(p));
    } finally {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return { error: String(err && err.message || err) };
  }
}

function webSheet_(key) { return SpreadsheetApp.getActive().getSheetByName(SHEETS[key].name); }

/** ID の列で行番号（2始まり）を引く。 */
function webRowOf_(rows, key, id) {
  var f = SHEETS[key].key;
  for (var i = 0; i < rows.length; i++) if (rows[i][f] === id) return i + 2;
  return 0;
}

function webMasters_() {
  return { kinds: readObjects_('mKinds'), suppliers: readObjects_('mSuppliers'), items: readObjects_('mItems') };
}

function webLines_() { return readObjects_('input').filter(function (l) { return l.明細ID; }); }

// ───────── 起動 ─────────

function webBootstrap() {
  return webRead_(function (p) {
    var m = webMasters_();
    return {
      person: { name: p.name, email: p.email, roles: p.roles, brands: p.brands, isAdmin: isAdmin(p), canReceive: canReceive(p) },
      brands: ENUMS.ブランド.filter(function (b) { return canSeeBrand(p, b); }),
      enums: { 通貨: ENUMS.通貨, 種別: ENUMS.種別, 支払区分: PAYMENT_KINDS_ },
      suppliers: m.suppliers.filter(function (s) { return s.仕入先コード; }).map(function (s) { return { 仕入先コード: s.仕入先コード, 仕入先名: s.仕入先名, ブランド: s.ブランド, 通貨: s.通貨, 支払条件: s.支払条件 }; }),
      items: m.items.filter(function (i) { return i.商品コード && (!i.ブランド || canSeeBrand(p, i.ブランド)); }).map(function (i) { return { 商品コード: i.商品コード, 品名: i.品名, ブランド: i.ブランド }; }),
      today: new Date(),
    };
  });
}

// ───────── 発注 ─────────

/** 担当ブランドの発注の一覧（新しい順）。filter.状態 が '発注中' なら発注中の明細がある発注だけ。 */
function webListOrders(filter) {
  return webRead_(function (p) {
    var by = {}, order = [];
    webLines_().forEach(function (l) {
      if (!canSeeBrand(p, l.ブランド)) return;
      if (!by[l.発注ID]) { by[l.発注ID] = { 発注ID: l.発注ID, ブランド: l.ブランド, 仕入先コード: l.仕入先コード, 発注日: l.発注日, 稟議AP: l.稟議AP, 品目: [], 発注中: 0 }; order.push(l.発注ID); }
      by[l.発注ID].品目.push(l.品名);
      if (l.状態 === '発注中') by[l.発注ID].発注中++;
    });
    var only = filter && filter.状態 === '発注中';
    return order.map(function (id) { return by[id]; }).filter(function (o) { return !only || o.発注中 > 0; }).reverse();
  });
}

/** 既存の発注を画面に開く。 */
function webOpenOrder(orderId) {
  return webRead_(function (p) {
    var rows = webLines_().filter(function (l) { return l.発注ID === orderId; });
    if (!rows.length) return { error: '発注が見つかりません: ' + orderId };
    if (!rows.every(function (l) { return canSeeBrand(p, l.ブランド); })) return { error: 'このブランドは担当外です' };
    return { 発注ID: orderId, rows: rows };
  });
}

/** 登録の前の確認画面。シートと同じルールで金額・会計区分を出す（書かない）。直すときは、直せるかも確かめる。 */
function webPreviewOrder(form) {
  return webRead_(function (p) {
    var m = webMasters_();
    if (form.発注ID) {
      var e = orderEditToChanges(form, readObjects_('input'), p, m);
      if (e.errors.length) return { errors: e.errors };
    }
    var r = orderFormToRows(form, p, m, [], new Date());
    return { rows: r.rows, errors: r.errors };
  });
}

/** 新しい発注を登録する。必ず新しい発注ID。同じ内容を10分以内にもう一度送ったら止める（二度押し・二つのタブ）。 */
function webSaveOrder(form) {
  return webWrite_(function (p) {
    var cache = CacheService.getScriptCache();
    var key = 'order:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, orderFormKey(form), Utilities.Charset.UTF_8));
    if (cache.get(key)) return { ok: false, errors: ['同じ発注を登録したばかりです。一覧で確かめてください'] };
    var all = readObjects_('input');
    var ids = readObjects_('orders').map(function (o) { return o.発注ID; }).concat(all.map(function (l) { return l.発注ID; })).filter(Boolean);
    var r = orderFormToRows(form, p, webMasters_(), ids, new Date());
    if (r.errors.length) return { ok: false, errors: r.errors };
    var start = webSheet_('input').getLastRow() + 1;
    appendRowObjects_('input', r.rows);
    handleInputEdit_(webSheet_('input'), start, r.rows.length);
    cache.put(key, r.rows[0].発注ID, 600);
    return { ok: true, 発注ID: r.rows[0].発注ID, errors: [] };
  });
}

/** 既存の発注を直す（発注ID・明細IDは変えない。品目を足すと次の枝番）。 */
function webEditOrder(orderId, form) {
  return webWrite_(function (p) {
    form.発注ID = orderId;
    var all = readObjects_('input');
    var r = orderEditToChanges(form, all, p, webMasters_());
    if (r.errors.length) return { ok: false, errors: r.errors };
    // 品目の追加は二度押し・二つのタブで2回足さない（新しい発注と同じく10分）
    var cache = CacheService.getScriptCache(), addKey = orderAddKey(orderId, form);
    var cacheKey = addKey ? 'orderadd:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, addKey, Utilities.Charset.UTF_8)) : '';
    if (cacheKey && cache.get(cacheKey)) return { ok: false, errors: ['同じ品目を足したばかりです。発注を開き直して確かめてください'] };
    var sh = webSheet_('input');
    r.changes.forEach(function (c) {
      var row = webRowOf_(all, 'input', c.明細ID);
      writeChanges_('input', row, c.changes);
      handleInputEdit_(sh, row, 1);
    });
    if (r.adds.length) {
      var start = sh.getLastRow() + 1;
      appendRowObjects_('input', r.adds);
      handleInputEdit_(sh, start, r.adds.length);
      cache.put(cacheKey, orderId, 600);
    }
    return { ok: true, 発注ID: orderId, errors: [], changed: r.changes.length, added: r.adds.length };
  });
}

/** 明細の状態を「取消」「完了」にする（行は消さない）。 */
function webSetStatus(lineId, status) {
  return webWrite_(function (p) {
    var all = readObjects_('input');
    var row = webRowOf_(all, 'input', lineId);
    if (!row) return { ok: false, errors: ['明細が見つかりません: ' + lineId] };
    if (!canSeeBrand(p, all[row - 2].ブランド)) return { ok: false, errors: ['このブランドは担当外です'] };
    var s = statusChange(all[row - 2], status);
    if (s.error) return { ok: false, errors: [s.error] };
    writeChanges_('input', row, s.changes);
    return { ok: true, errors: [] };
  });
}

// ───────── 確定 ─────────

function webConfirmData_() {
  return { shipments: readObjects_('shipments'), shipLines: readObjects_('shipLines'), lines: webLines_(), receipts: readObjects_('receipts'), suppliers: readObjects_('mSuppliers'), items: readObjects_('mItems') };
}

function webShipmentsToConfirm() { return webRead_(function (p) { return shipmentsToConfirm(p, webConfirmData_()); }); }

/** 便を開く。候補の明細の品名・納期も添える（画面で選ぶため）。担当ブランドの（取消でない）明細も選び直し用に返す。 */
function webConfirmView(shipId) {
  return webRead_(function (p) {
    var data = webConfirmData_();
    var v = confirmView(shipId, p, data);
    var backlog = computeBacklog(data.lines, data.receipts);
    v.明細 = data.lines.filter(function (l) { return l.状態 !== '取消' && canSeeBrand(p, l.ブランド); }).map(function (l) {
      var b = backlog.get(l.明細ID);
      return { 明細ID: l.明細ID, ブランド: l.ブランド, 仕入先コード: l.仕入先コード, 品名: l.品名, 納期予定月: dueMonthKey(l.納期予定月), 残: b ? b.remaining : 0 };
    });
    return v;
  });
}

/** 「この便をまとめて確定」。書いたあと、変えた行ごとに出荷明細の編集と同じ処理（入荷予定の作成）を通す。 */
function webConfirm(shipId, selections, opened) {
  return webWrite_(function (p) {
    var data = webConfirmData_();
    var r = confirmChanges(shipId, selections, opened, p, data);
    if (r.error) return { ok: false, errors: [r.error], warnings: [] };
    var sh = webSheet_('shipLines');
    r.changes.forEach(function (c) {
      var row = webRowOf_(data.shipLines, 'shipLines', c.出荷明細ID);
      writeChanges_('shipLines', row, c.changes);
      handleShipLineEdit_(sh, row, 1);
    });
    return { ok: true, errors: [], warnings: r.warnings, confirmed: r.changes.length };
  });
}

/** 確定を外す（明細IDを空にして未紐付）。何も書かれていない入荷予定は出荷明細の編集と同じ処理で消える。 */
function webUnconfirm(shipLineId) {
  return webWrite_(function (p) {
    var data = webConfirmData_();
    var r = unconfirmChanges(shipLineId, p, data);
    if (r.error) return { ok: false, errors: [r.error] };
    var row = webRowOf_(data.shipLines, 'shipLines', shipLineId);
    writeChanges_('shipLines', row, r.changes);
    handleShipLineEdit_(webSheet_('shipLines'), row, 1);
    return { ok: true, errors: [] };
  });
}

/** 確定済みの出荷明細（やり直し用の一覧）。担当ブランドの行だけ。 */
function webConfirmedLines(shipId) {
  return webRead_(function (p) {
    var data = webConfirmData_(), ship = data.shipments.filter(function (s) { return s.便ID === shipId; })[0];
    return data.shipLines.filter(function (s) {
      return s.便ID === shipId && s.紐付状態 === '確定' && s.明細ID && canSeeBrand(p, shipLineBrand(s, ship, data.suppliers, data.lines));
    }).map(function (s) { return { 出荷明細ID: s.出荷明細ID, コンテナNO: s.コンテナNO, 品目テキスト: s.品目テキスト, 数量: s.数量, 明細ID: s.明細ID }; });
  });
}

// ───────── 入荷 ─────────

function webReceiptDay(dateStr) {
  return webRead_(function (p) {
    if (!canReceive(p)) return { error: RECEIVE_ONLY_MSG_ };
    var day = formDate_(dateStr) || new Date();
    return receiptDay(day, readObjects_('receipts'), webLines_());
  });
}

function webRecordReceipts(dateStr, entries, force) {
  return webWrite_(function (p) {
    var receipts = readObjects_('receipts');
    var r = batchReceiptChanges(dateStr, entries, p, receipts, !!force);
    if (r.errors.length || r.confirms.length) return { ok: false, errors: r.errors, confirms: r.confirms };
    r.changes.forEach(function (c) { writeChanges_('receipts', webRowOf_(receipts, 'receipts', c.入荷ID), c.changes); });
    return { ok: true, errors: [], confirms: [], recorded: r.changes.length };
  });
}

function webReceiptDetail(receiptId, detail) {
  return webWrite_(function (p) {
    var receipts = readObjects_('receipts');
    var r = receiptDetailChanges(receiptId, detail, p, receipts);
    if (r.errors.length) return { ok: false, errors: r.errors };
    if (Object.keys(r.changes).length) writeChanges_('receipts', webRowOf_(receipts, 'receipts', receiptId), r.changes);
    return { ok: true, errors: [] };
  });
}

/** 入荷の詳細を開く（今の値）。 */
function webReceiptRow(receiptId) {
  return webRead_(function (p) {
    if (!canReceive(p)) return { error: RECEIVE_ONLY_MSG_ };
    var r = readObjects_('receipts').filter(function (x) { return x.入荷ID === receiptId; })[0];
    return r || { error: '入荷の行が見つかりません: ' + receiptId };
  });
}

/** 予定にない入荷で選べる明細（全ブランドの発注中）。 */
function webOpenLinesForReceipt() {
  return webRead_(function (p) {
    if (!canReceive(p)) return { error: RECEIVE_ONLY_MSG_ };
    return webLines_().filter(function (l) { return l.状態 === '発注中'; }).map(function (l) { return { 明細ID: l.明細ID, ブランド: l.ブランド, 仕入先コード: l.仕入先コード, 品名: l.品名, 数量: l.数量 }; });
  });
}

function webUnplannedReceipt(form) {
  return webWrite_(function (p) {
    var receipts = readObjects_('receipts');
    var r = unplannedReceiptRow(form, p, webLines_(), receipts.map(function (x) { return x.入荷ID; }), new Date());
    if (r.errors.length) return { ok: false, errors: r.errors };
    appendRowObjects_('receipts', [r.row]);
    return { ok: true, errors: [], 入荷ID: r.row.入荷ID };
  });
}

// ───────── 支払 ─────────

function webPaymentView(orderId) {
  return webRead_(function (p) {
    var v = paymentView(orderId, p, readObjects_('orders'), readObjects_('payments'));
    return v.error ? { error: v.error } : v;
  });
}

function webAddPayment(form) {
  return webWrite_(function (p) {
    var pays = readObjects_('payments');
    var r = newPaymentRow(form, p, readObjects_('orders'), pays.map(function (x) { return x.支払ID; }), new Date());
    if (r.errors.length) return { ok: false, errors: r.errors };
    appendRowObjects_('payments', [r.row]);
    return { ok: true, errors: [], 支払ID: r.row.支払ID };
  });
}

function webRemit(paymentId, dateStr) {
  return webWrite_(function (p) {
    var pays = readObjects_('payments');
    var r = remitChanges(paymentId, dateStr, p, pays, readObjects_('orders'));
    if (r.errors.length) return { ok: false, errors: r.errors };
    writeChanges_('payments', webRowOf_(pays, 'payments', paymentId), r.changes);
    return { ok: true, errors: [] };
  });
}
