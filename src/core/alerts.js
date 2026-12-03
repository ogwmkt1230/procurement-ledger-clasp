/** 毎朝の Slack 通知：担当ごとのやることを組み立て、1つの投稿の文面にする。 */
if (typeof module !== 'undefined') {
  var _al = require('./confirmForm.js'); var isAwaitingConfirm = _al.isAwaitingConfirm, noGoods_ = _al.noGoods_;
  var computeBacklog = require('./backlog.js').computeBacklog;
  var dueMonthKey = require('./orders.js').dueMonthKey;
  var _als = require('./staff.js'); var whoIs = _als.whoIs, hasRole = _als.hasRole, shipLineBrand = _als.shipLineBrand, normEmail = _als.normEmail;
}

/** 担当ごとのブロックに出すセクションの順。 */
var ALERT_SECTIONS_ = ['確定待ち', '要確認', '支払（7日以内）', '支払（予定日を過ぎた）', '納期を過ぎても未入荷', '今日・明日の入荷予定', '予定日を過ぎても実績なし'];
var ALERT_UNROUTED_ = '宛先が決まらなかった項目';

function alDay_(v) {
  if (!v) return null;
  var x = v instanceof Date ? v : new Date(v);
  if (isNaN(x.getTime())) { var m = String(v).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/); if (!m) return null; x = new Date(+m[1], +m[2] - 1, +m[3]); }
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}
function alFmt_(x) { return x ? x.getFullYear() + '/' + ('0' + (x.getMonth() + 1)).slice(-2) + '/' + ('0' + x.getDate()).slice(-2) : ''; }
function alBlank_(v) { return v === '' || v === null || v === undefined; }

/** 土日は送らない。祝日は考えない（設計書 7：builder の判断）。 */
function isBusinessDay(date) { var w = date.getDay(); return w !== 0 && w !== 6; }

/** やることを {section, brand|null, role|null, text} の一覧にする。brand が '' は宛先が決まらない（管理へ）。 */
function alertItems_(data, today, cutover) {
  var t0 = alDay_(today), t1 = new Date(t0.getTime() + 864e5), t7 = new Date(t0.getTime() + 7 * 864e5);
  var items = [], lines = data.lines || [], byLine = {}, ships = {}, orderBrand = {};
  lines.forEach(function (l) { byLine[l.明細ID] = l; if (!orderBrand[l.発注ID]) orderBrand[l.発注ID] = l.ブランド; });
  (data.orders || []).forEach(function (o) { if (o.ブランド) orderBrand[o.発注ID] = o.ブランド; });
  (data.shipments || []).forEach(function (s) { ships[s.便ID] = s; });

  var sl = data.shipLines || [], hasGoods = {};
  sl.forEach(function (s) { if (!noGoods_(s)) hasGoods[s.便ID] = true; });
  sl.forEach(function (s) {
    if (!isAwaitingConfirm(s, today, cutover, hasGoods)) return;
    items.push({ section: '確定待ち', brand: shipLineBrand(s, ships[s.便ID], data.suppliers, lines), text: s.出荷明細ID + ' ' + (s.品目テキスト || '（品目なし）') + '（配達予定 ' + alFmt_(alDay_(s.配達予定日)) + '）' });
  });
  lines.forEach(function (l) {
    if (l.状態 === '取消' || alBlank_(l.要確認)) return;
    items.push({ section: '要確認', brand: l.ブランド || '', text: l.明細ID + ' ' + (l.品名 || '') + '：' + l.要確認 });
  });
  (data.payments || []).forEach(function (p) {
    var due = alDay_(p.予定日);
    if (!due || !alBlank_(p.送金日) || due > t7) return;
    var sec = due < t0 ? '支払（予定日を過ぎた）' : '支払（7日以内）';
    items.push({ section: sec, brand: orderBrand[p.発注ID] || '', text: p.支払ID + ' ' + p.発注ID + ' ' + (p.区分 || '') + ' ' + alFmt_(due) + (alBlank_(p.金額円) ? '' : ' ' + Number(p.金額円).toLocaleString('ja-JP') + '円') });
  });
  var backlog = computeBacklog(lines, data.receipts || []);
  lines.forEach(function (l) {
    if (l.状態 !== '発注中') return;
    var k = dueMonthKey(l.納期予定月), b = backlog.get(l.明細ID);
    if (!k || !b || b.remaining <= 0) return;
    var monthEnd = new Date(Number(k.slice(0, 4)), Number(k.slice(5)), 0);
    if (monthEnd >= t0) return;
    items.push({ section: '納期を過ぎても未入荷', brand: l.ブランド || '', text: l.明細ID + ' ' + (l.品名 || '') + '（納期 ' + k + '、残 ' + b.remaining + '）' });
  });
  (data.receipts || []).forEach(function (r) {
    var p = alDay_(r.入荷予定日);
    if (!p || !alBlank_(r.実績数)) return;
    var name = (byLine[r.明細ID] || {}).品名 || '';
    var text = r.入荷ID + ' ' + alFmt_(p) + ' ' + name + ' ' + (alBlank_(r.予定数) ? '' : r.予定数) + (r.納品場所 ? ' → ' + r.納品場所 : '') + (r.便ID ? '（' + r.便ID + '）' : '');
    if (p < t0) items.push({ section: '予定日を過ぎても実績なし', role: '入荷', text: text });
    else if (p <= t1) items.push({ section: '今日・明日の入荷予定', role: '入荷', text: text });
  });
  return items;
}

/**
 * 担当ごとのブロック。商品担当には担当ブランドの項目、入荷の人には入荷の項目。宛先が決まらない項目（ブランドが空・担当のいないブランド・入荷の人がいない）は管理の人へ、その数も添える。
 * 項目の無いセクション・人は出さない。
 */
function buildAlerts(data, staffRows, today, cutover) {
  var people = [], seen = {};
  (staffRows || []).forEach(function (r) {
    var e = normEmail(r.メール);
    if (!e || seen[e]) return;
    seen[e] = true;
    people.push(whoIs(e, staffRows));
  });
  var buckets = people.map(function () { return {}; }), unrouted = 0;
  var push = function (i, it) { (buckets[i][it.section] = buckets[i][it.section] || []).push(it.text); };
  var admins = [];
  people.forEach(function (p, i) { if (hasRole(p, '管理')) admins.push(i); });
  alertItems_(data, today, cutover).forEach(function (it) {
    var to = [];
    people.forEach(function (p, i) {
      if (it.role ? hasRole(p, it.role) : (it.brand && hasRole(p, '商品担当') && p.brands.indexOf(it.brand) >= 0)) to.push(i);
    });
    if (!to.length) { unrouted++; to = admins; }
    to.forEach(function (i) { push(i, it); });
  });
  var out = [];
  people.forEach(function (p, i) {
    var sections = ALERT_SECTIONS_.filter(function (t) { return buckets[i][t]; }).map(function (t) { return { title: t, count: buckets[i][t].length, items: buckets[i][t] }; });
    if (hasRole(p, '管理') && unrouted) sections.push({ title: ALERT_UNROUTED_, count: unrouted, items: [] });
    if (sections.length) out.push({ name: p.name, slackId: p.slackId, sections: sections });
  });
  return out;
}

function slackEsc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/** Slack の1投稿の文面。担当はメンション（SlackメンバーIDが無ければ名前）。1セクション maxItems 件まで、残りは「ほか n 件」。末尾に台帳の URL。 */
function slackText(blocks, ledgerUrl, maxItems) {
  var lines = ['おはようございます。統合台帳の今日のやることです。'];
  blocks.forEach(function (b) {
    lines.push('');
    lines.push((b.slackId ? '<@' + b.slackId + '>' : slackEsc_(b.name)) + ' さん');
    b.sections.forEach(function (s) {
      lines.push('*' + slackEsc_(s.title) + '* ' + s.count + '件');
      s.items.slice(0, maxItems).forEach(function (t) { lines.push('• ' + slackEsc_(t)); });
      if (s.items.length > maxItems) lines.push('　ほか ' + (s.items.length - maxItems) + ' 件（台帳の V_ ビューで見られます）');
    });
  });
  lines.push('');
  lines.push('台帳: ' + ledgerUrl);
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { buildAlerts: buildAlerts, slackText: slackText, isBusinessDay: isBusinessDay };
