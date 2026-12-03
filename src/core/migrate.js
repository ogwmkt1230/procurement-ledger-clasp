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
function parseDueMonth(cell, orderDate, cutoverYm, info) {
  if (cell === null || cell === undefined || cell === '') return '';
  var dd = cell instanceof Date ? cell : (typeof cell === 'number' ? parseLooseDate(cell) : null);
  if (cell instanceof Date || typeof cell === 'number') {
    return dd && dd.getFullYear() >= 2000 && dd.getFullYear() <= 2099 ? ymOf_(dd.getFullYear(), dd.getMonth() + 1) : '';
  }
  var lines = normDateText_(cell).split(/\r?\n/);
  for (var i = lines.length - 1; i >= 0; i--) {
    var line = lines[i], m, found = '', re = /(\d{4})\s*[\/\-.年]\s*(\d{1,2})/g;
    while ((m = re.exec(line)) !== null) {
      if (+m[1] >= 2000 && +m[1] <= 2099 && +m[2] >= 1 && +m[2] <= 12) found = ymOf_(+m[1], +m[2]);
    }
    if (found) return found;
    m = line.match(/(?:^|[^\d])(\d{2})\s*\/\s*(\d{1,2})(?!\d)/);
    if (m && +m[1] >= 20 && +m[1] <= 39 && +m[2] >= 1 && +m[2] <= 12) return ymOf_(2000 + +m[1], +m[2]);
    m = line.match(/(?:^|[^\d])(\d{1,2})\s*(?:\/\s*\d{1,2}|月)/);
    if (m && +m[1] >= 1 && +m[1] <= 12) {
      var mon = +m[1], y;
      if (orderDate) {
        y = orderDate.getFullYear();
        if (mon < orderDate.getMonth() + 1) y++;
        return ymOf_(y, mon);
      }
      var cy = +String(cutoverYm).slice(0, 4), cut = cy * 12 + +String(cutoverYm).slice(5, 7) - 1;
      for (y = cy - 1; y <= cy + 1; y++) {
        var idx = y * 12 + mon - 1;
        if (idx >= cut - 8 && idx <= cut + 3) {
          if (info && typeof info === 'object') info.guessed = true;
          return ymOf_(y, mon);
        }
      }
      return '';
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
  var mo = +m[1], dd = +m[2];
  if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return null;
  var cy = +String(cutoverYm).slice(0, 4), cm = +String(cutoverYm).slice(5, 7), cut = cy * 12 + cm - 1;
  for (var y = cy - 1; y <= cy + 1; y++) {
    var idx = y * 12 + mo - 1;
    if (idx >= cut - monthsBefore && idx <= cut + monthsAfter) {
      var d = new Date(y, mo - 1, dd);
      return d.getMonth() === mo - 1 && d.getDate() === dd ? d : null;
    }
  }
  return null;
}

/** 種別セルの言葉で決める。決まらない・空なら品名・内容とタブ名から推定（推定: true）。 */
function inferKind(kindCell, name, content, tab) {
  var cell = String(kindCell || ''), nm = String(name || ''), ct = String(content || '');
  if (cell.trim()) {
    if (/金型/.test(cell + ' ' + nm + ' ' + ct)) return { 種別: '金型', 推定: false };
    if (/開発/.test([cell, nm, ct].join('\n'))) return { 種別: '開発費', 推定: false };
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

/** 管理No.：数字だけなら先頭の 0 を落とす。 */
function manageNo_(cell) {
  var t = String(cell === null || cell === undefined ? '' : cell).trim();
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t;
}

/** 納期だけで決める（未納品列なしの形と、発注数10未満の費用の行で共用）。 */
function dueShown_(dueCell) {
  if (dueCell instanceof Date) return dueCell.getFullYear() + '/' + ('0' + (dueCell.getMonth() + 1)).slice(-2) + '/' + ('0' + dueCell.getDate()).slice(-2);
  return String(dueCell === null || dueCell === undefined ? '' : dueCell).trim() === '' ? '空欄'
    : String(dueCell).replace(/\r?\n/g, '／').slice(0, 20);
}
function decideByDue_(dueYm, dueCell, cutoverYm, guessed) {
  if (!dueYm) {
    var shown = dueShown_(dueCell);
    return { decision: 'skip', reason: '移さず: 納期が読めない（' + shown + '）' };
  }
  if (dueYm < cutoverYm) return { decision: 'skip', reason: '移さず: 納期経過（' + dueYm + (guessed ? ' ← ' + dueShown_(dueCell) : '') + '）' };
  return { decision: 'migrate', reason: '' };
}

/** 旧ヨミ表の1行 → 明細・支払・警告・判定（migrate / skip / silent）。列は見出し名で引く。 */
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
  var qty = numOrBlank_(get(layout === 'nopending' ? ['数量'] : ['発注数']));
  var price, currency = '円';
  if (layout === 'overseas') {
    var totalJpy = numOrBlank_(get(['合計金額（円）H欄×レート', '合計金額（円）', '合計金額']));
    price = totalJpy !== '' && qty ? totalJpy / qty : '';
    warnings.push('外貨単価は合計金額から逆算');
  } else price = numOrBlank_(get(['単価']));
  var cancelled = isCancelled_(name, content, String(get(['メモ']) || ''));
  var no = manageNo_(get(['管理　No.']));
  var dueCell = get(['納期（予定）', '納期']), dueInfo = {};
  var line = { ブランド: ctx.ブランド, 仕入先コード: ctx.仕入先コード, 発注日: orderDate || '',
    稟議AP: ap ? ap[0] : '', 通貨: currency, 換算レート: '', 種別: kind.種別, 商品コード: '', 品名: name || content.split('\n')[0],
    単価: price, 数量: qty, 納期予定月: parseDueMonth(dueCell, orderDate, ctx.移行月, dueInfo),
    状態: cancelled ? '取消' : '発注中', メモ: '移行: 管理No.' + no };
  var payments = parseRemittances_(get(['支払い前金']), ctx, '前金')
    .concat(parseRemittances_(get(['支払い中間金']), ctx, '中間金'))
    .concat(parseRemittances_(get(['支払い後金']), ctx, '後金'));
  payments.forEach(function (p) {
    if (p.予定日 === '' && p.送金日 === '') warnings.push('確認: 送金日が読めない（' + p.区分 + '）');
  });
  var unr = layout === 'nopending' ? '' : numOrBlank_(get(['未納品']));
  var unreceived = unr === '' ? 0 : unr;
  var opening = null;
  if (layout !== 'nopending' && qty !== '' && unr !== '' && qty - unr > 0) opening = { 実績数: qty - unr, 入荷日: '', 確認者: '移行時点の入荷済' };

  var due = line.納期予定月, cut = ctx.移行月, d = { decision: 'silent', reason: '' }, expected = 0;
  if (!line.品名 || layout === 'personal') {
    // silent のまま
  } else if (layout === 'nopending') {
    d = cancelled ? { decision: 'skip', reason: '移さず: 取消' } : decideByDue_(due, dueCell, cut, dueInfo.guessed);
    if (d.decision === 'migrate') {
      warnings.push('確認: 未納品列なし。数量列の全量を発注残にした');
      expected = qty === '' ? 0 : qty;
    }
  } else if (cancelled) {
    d = unr !== '' && unr <= 0 ? { decision: 'silent', reason: '' } : { decision: 'skip', reason: '移さず: 取消' };
  } else if (qty === '' || unr === '') {
    if (unreceived > 0) d = { decision: 'skip', reason: '確認: 発注数が数値でない・未納品あり（移さず）' };
    else if (!due) d = { decision: 'skip', reason: '確認: 発注数か未納品が数値でない、納期も読めない（移さず）' };
    else if (due >= cut) d = { decision: 'skip', reason: '確認: 発注数か未納品が数値でない（移さず）' };
  } else if (unr <= 0) {
    d = { decision: 'silent', reason: '' };
  } else if (qty < 10) {
    d = decideByDue_(due, dueCell, cut, dueInfo.guessed);
    if (d.decision === 'migrate') expected = unr;
  } else {
    d = { decision: 'migrate', reason: '' };
    expected = unr;
    if (!due) warnings.push('確認: 納期が読めない');
    else if (due < cut) warnings.push('確認: 納期経過・未納品あり');
  }
  if (d.decision === 'migrate' && dueInfo.guessed && due) warnings.push('確認: 納期の年を推定（' + dueShown_(dueCell) + ' → ' + due + '）');
  return { line: line, payments: payments, warnings: warnings, unreceived: unreceived, layout: layout, openingReceipt: opening,
    decision: d.decision, reason: d.reason, expected: d.decision === 'migrate' ? expected : 0, manageNo: no };
}

function selectOpenRows(mapped) {
  return mapped.filter(function (m) { return m.decision === 'migrate'; });
}

function alreadyMigrated(inputRows, brand) {
  return inputRows.some(function (r) { return r.ブランド === brand && String(r.メモ || '').indexOf('移行:') === 0; });
}

function reconcileBrand(oldTotal, ledgerTotal) {
  var diff = Math.abs(Number(oldTotal) - Number(ledgerTotal));
  return { ok: diff === 0, diff: diff };
}

function planTab(rows, headerRow, ctx) {
  var layout = detectLayout(headerRow);
  var totals = { oldUnreceived: 0, skippedUnreceived: 0, fromNoPending: 0, expected: 0 };
  if (layout === 'personal') {
    var ci = findCol_(headerRow, ['内容']), n = 0;
    rows.forEach(function (r) { if (ci >= 0 && String(r[ci] === null || r[ci] === undefined ? '' : r[ci]).trim() !== '') n++; });
    return { layout: layout, open: [], logs: [['（対象外）', '個人/他 ' + n + ' 行（移さず）']], totals: totals };
  }
  var mapped = rows.map(function (r) { return mapYomiRow(r, headerRow, ctx); });
  var logs = [], named = 0, skipped = 0;
  mapped.forEach(function (m) {
    if (!m.line.品名) return;
    named++;
    var label = (m.manageNo === '' ? '' : 'No.' + m.manageNo + ' ') + String(m.line.品名).replace(/\s*[\r\n]+\s*/g, ' ');
    if (m.decision === 'skip') { skipped++; logs.push([label, m.reason]); }
    else if (m.decision === 'migrate') m.warnings.forEach(function (w) { logs.push([label, w]); });
    if (m.layout !== 'nopending') {
      var u = Math.max(0, m.unreceived);
      totals.oldUnreceived += u;
      if (m.decision !== 'migrate') totals.skippedUnreceived += u;
    }
    if (m.decision === 'migrate') {
      totals.expected += m.expected;
      if (m.layout === 'nopending' && typeof m.line.数量 === 'number') totals.fromNoPending += m.line.数量;
    }
  });
  var open = selectOpenRows(mapped);
  logs.push(['（集計）', '移した ' + open.length + ' 行／移さず ' + (named - open.length) + ' 行（うちログに出した ' + skipped + ' 行）']);
  return { layout: layout, open: open, logs: logs, totals: totals };
}

function reconcileSummary(totals, ledgerRemaining) {
  var r = reconcileBrand(totals.expected, ledgerRemaining);
  var text = '旧未納品 ' + totals.oldUnreceived + '（移さず ' + totals.skippedUnreceived + '）／未納品列なしのタブから ' + totals.fromNoPending + '／台帳発注残 ' + ledgerRemaining + (r.ok ? ' 一致' : ' 差 ' + r.diff);
  return { ok: r.ok, diff: r.diff, text: text };
}

/**
 * 移行先の台帳が本番かコピー（予行演習）かを、台帳の名前つきで知らせる文を作る。本番のIDが分からないときは本番とみなす（安全側）。
 * 予行演習で本番とコピーを取り違え、本番で移行してしまったことがある（2026-12-02）。
 */
function migrationTarget(activeId, activeName, prodId, brand) {
  var isProd = !prodId || activeId === prodId;
  var where = '『' + activeName + '』（' + (isProd ? '本番の台帳' : 'コピー・予行演習') + '）';
  var message = isProd
    ? where + 'に ' + brand + ' を移行します。本番で移行すると、やり直すには手で消す必要があります。\n本番で移行してよければ「本番」と入力してください。'
    : where + 'に ' + brand + ' を移行します。よろしければ OK を押してください。';
  return { isProd: isProd, message: message };
}

/** 本番では「本番」と打ったときだけ進める。コピーでは OK だけでよい。 */
function migrationConfirmed(isProd, typed) {
  return !isProd || String(typed || '').trim() === '本番';
}

if (typeof module !== 'undefined') module.exports = { migrationTarget: migrationTarget, migrationConfirmed: migrationConfirmed, alreadyMigrated: alreadyMigrated, detectLayout: detectLayout, parseDueMonth: parseDueMonth, windowDate_: windowDate_, parseRemittances_: parseRemittances_, mapYomiRow: mapYomiRow, inferKind: inferKind, isCancelled_: isCancelled_, selectOpenRows: selectOpenRows, reconcileBrand: reconcileBrand, planTab: planTab, reconcileSummary: reconcileSummary };
