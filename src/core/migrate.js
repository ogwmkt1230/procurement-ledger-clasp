if (typeof module !== 'undefined') { var _nx = require('./nxParse.js'); var parseLooseDate = _nx.parseLooseDate, z2h_ = _nx.z2h_; }

function h_(s) { return String(s || '').replace(/\s/g, ''); }
function findCol_(header, names) {
  var hs = header.map(h_);
  for (var i = 0; i < names.length; i++) { var k = hs.indexOf(h_(names[i])); if (k >= 0) return k; }
  return -1;
}
function numOrBlank_(v) {
  var s = String(v === null || v === undefined ? '' : v).replace(/[,\s円¥]/g, '');
  if (s === '' || isNaN(Number(s))) return '';
  return Number(s);
}

function detectLayout(headerRow) {
  var hs = headerRow.map(function (h) { return h_(h).replace(/\(/g, '（').replace(/\)/g, '）'); });
  if (hs.indexOf('振込先銀行') >= 0 || hs.indexOf('源泉所得税') >= 0) return 'personal';
  if (hs.indexOf('未納品') < 0) return 'nopending';
  if (hs.some(function (h) { return /^単価（(ウォン|ドル|元)）$/.test(h); })) return 'overseas';
  return 'domestic';
}

function ymOf_(y, m) { return y + '/' + ('0' + m).slice(-2); }
function normDateText_(v) {
  return z2h_(v).replace(/／/g, '/').replace(/[．]/g, '.').replace(/[－]/g, '-');
}

/** 納期のセル → 'YYYY/MM'。複数行は下の行から読む。読めなければ ''。 */
function parseDueMonth(cell, orderDate, cutoverYm) {
  if (cell === null || cell === undefined || cell === '') return '';
  if (cell instanceof Date) return ymOf_(cell.getFullYear(), cell.getMonth() + 1);
  if (typeof cell === 'number') {
    var nd = parseLooseDate(cell);
    return nd ? ymOf_(nd.getFullYear(), nd.getMonth() + 1) : '';
  }
  var lines = normDateText_(cell).split(/\r?\n/);
  for (var i = lines.length - 1; i >= 0; i--) {
    var line = lines[i], m = line.match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})/);
    if (m && +m[1] >= 2000 && +m[1] <= 2099 && +m[2] >= 1 && +m[2] <= 12) return ymOf_(+m[1], +m[2]);
    m = line.match(/(?:^|[^\d])(\d{1,2})\s*(?:\/\s*\d{1,2}|月)/);
    if (m && +m[1] >= 1 && +m[1] <= 12) {
      var mon = +m[1], y = orderDate ? orderDate.getFullYear() : +String(cutoverYm).slice(0, 4);
      if (orderDate && y * 12 + mon < y * 12 + orderDate.getMonth() + 1) y++;
      return ymOf_(y, mon);
    }
  }
  return '';
}

/** 発注日・送金日の読み方。年なしの M/D は、移行月の monthsBefore か月前〜monthsAfter か月後に入る年で読む。 */
function windowDate_(cell, cutoverYm, monthsBefore, monthsAfter) {
  if (typeof cell !== 'string') return parseLooseDate(cell);
  var s = z2h_(cell).trim();
  if (/^\d{4}\/\d{1,2}\/\d{1,2}/.test(s)) return parseLooseDate(s);
  var m = s.match(/^(\d{1,2})\/(\d{1,2})(?!\d)/);
  if (!m) return null;
  var cy = +String(cutoverYm).slice(0, 4), cm = +String(cutoverYm).slice(5, 7), cut = cy * 12 + cm - 1;
  for (var y = cy - 1; y <= cy + 1; y++) {
    var idx = y * 12 + (+m[1]) - 1;
    if (idx >= cut - monthsBefore && idx <= cut + monthsAfter) return new Date(y, +m[1] - 1, +m[2]);
  }
  return null;
}

/** 種別セルの言葉で決める。決まらない・空なら品名・内容とタブ名から推定（推定: true）。 */
function inferKind(kindCell, name, content, tab) {
  var cell = String(kindCell || ''), nm = String(name || ''), ct = String(content || '');
  if (cell.trim()) {
    if (/金型/.test(cell + ' ' + nm + ' ' + ct)) return { 種別: '金型', 推定: false };
    if (/開発/.test(cell + nm + ct)) return { 種別: '開発費', 推定: false };
    if (/販促/.test(cell)) return { 種別: '販促物', 推定: false };
    if (/資材/.test(cell)) return { 種別: '資材', 推定: false };
    if (/商品/.test(cell)) return { 種別: '商品', 推定: false };
  }
  if (/金型/.test(nm + '\n' + ct)) return { 種別: '金型', 推定: true };
  if (/開発|デザイン費|設計費/.test(nm + '\n' + ct)) return { 種別: '開発費', 推定: true };
  if (/販促/.test(String(tab || ''))) return { 種別: '販促物', 推定: true };
  return { 種別: '商品', 推定: true };
}

/** 取消・キャンセル済みか。「キャンセル費用／料／不可」は取消ではない。欄をまたがないよう改行でつなぐ。 */
function isCancelled_(name, content, memo) {
  return /取消|キャンセル(?!費用|料|不可)/.test([name, content, memo].join('\n'));
}

function parseRemittances_(text, ctx, kind) {
  var out = [], border;
  if (ctx.移行日) { border = parseLooseDate(ctx.移行日); }
  else { border = new Date(+ctx.移行月.slice(0, 4), +ctx.移行月.slice(5, 7), 0); }
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var m = line.match(/^\s*((?:\d{4}\/)?\d{1,2}\/\d{1,2})\s*送金\s*[:：;；]\s*([\d,]+)\s*(箱)?/);
    if (!m) return;
    var d = windowDate_(m[1], ctx.移行月, 10, 1);
    var later = d && d.getTime() > border.getTime();
    out.push({ 区分: kind + ' ' + m[2].replace(/\s/g, '') + '箱', 予定日: later ? d : '', 送金日: later ? '' : (d || ''), 金額外貨: '', 金額円: '' });
  });
  return out;
}

/** 旧ヨミ表の1行 → 明細・支払・警告。列は見出し名で引く。 */
function mapYomiRow(row, headerRow, ctx) {
  if (!/^\d{4}\/\d{2}$/.test(String(ctx.移行月 || ''))) throw new Error('移行月（YYYY/MM）が必要');
  var layout = detectLayout(headerRow), warnings = [];
  var get = function (names) { var i = findCol_(headerRow, names); return i >= 0 ? row[i] : ''; };
  var name = String(get(['商品']) || '').trim(), content = String(get(['内容']) || '').trim();
  var orderDate = windowDate_(get(['発注日']), ctx.移行月, 11, 0);
  var ap = String(get(['稟議']) || '').match(/AP\d+/);
  if (!ap) ap = row.map(String).join(' ').match(/AP\d+/);
  var kind = inferKind(String(get(['種別']) || ''), name, content, ctx.タブ);
  if (kind.推定) warnings.push('種別を推定: ' + kind.種別);
  var qty = layout === 'nopending' ? '' : numOrBlank_(get(['発注数']));
  if (layout === 'nopending') warnings.push('発注数なし：注文書から復元が必要');
  var price, currency = '円';
  if (layout === 'overseas') {
    var totalJpy = numOrBlank_(get(['合計金額（円）H欄×レート', '合計金額（円）', '合計金額']));
    price = totalJpy !== '' && qty ? totalJpy / qty : '';
    warnings.push('外貨単価は合計金額から逆算');
  } else price = numOrBlank_(get(['単価']));
  var cancelled = isCancelled_(name, content, String(get(['メモ']) || ''));
  var line = { ブランド: ctx.ブランド, 仕入先コード: ctx.仕入先コード, 発注日: orderDate || '',
    稟議AP: ap ? ap[0] : '', 通貨: currency, 換算レート: '', 種別: kind.種別, 商品コード: '', 品名: name || content.split('\n')[0],
    単価: price, 数量: qty, 納期予定月: parseDueMonth(get(['納期（予定）', '納期']), orderDate, ctx.移行月),
    状態: cancelled ? '取消' : '発注中', メモ: '移行: 管理No.' + String(get(['管理　No.']) || '').trim() };
  var payments = parseRemittances_(get(['支払い前金']), ctx, '前金')
    .concat(parseRemittances_(get(['支払い中間金']), ctx, '中間金'))
    .concat(parseRemittances_(get(['支払い後金']), ctx, '後金'));
  var unreceived = layout === 'nopending' ? '' : numOrBlank_(get(['未納品']));
  var opening = null;
  if (qty !== '' && unreceived !== '' && qty - unreceived > 0) opening = { 実績数: qty - unreceived, 入荷日: '', 確認者: '移行時点の入荷済' };
  return { line: line, payments: payments, warnings: warnings, unreceived: unreceived === '' ? 0 : unreceived, layout: layout, openingReceipt: opening };
}

function selectOpenRows(mapped) {
  return mapped.filter(function (m) {
    if (m.line.状態 === '取消') return false;
    if (m.layout === 'nopending') return !!(m.line.品名);
    return m.unreceived > 0;
  });
}

function alreadyMigrated(inputRows, brand) {
  return inputRows.some(function (r) { return r.ブランド === brand && String(r.メモ || '').indexOf('移行:') === 0; });
}

function reconcileBrand(oldTotal, ledgerTotal) {
  var diff = Math.abs(Number(oldTotal) - Number(ledgerTotal));
  return { ok: diff === 0, diff: diff };
}

if (typeof module !== 'undefined') module.exports = { alreadyMigrated: alreadyMigrated, detectLayout: detectLayout, parseDueMonth: parseDueMonth, windowDate_: windowDate_, parseRemittances_: parseRemittances_, mapYomiRow: mapYomiRow, inferKind: inferKind, isCancelled_: isCancelled_, selectOpenRows: selectOpenRows, reconcileBrand: reconcileBrand };
