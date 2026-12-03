/** 担当マスタ：Web 画面を開いた人が誰で、何を見られるかを決める。 */

function normEmail(s) { return String(s === null || s === undefined ? '' : s).trim().toLowerCase(); }
function splitBar_(s) { return String(s === null || s === undefined ? '' : s).split('|').map(function (x) { return x.trim(); }).filter(Boolean); }

/** ログイン中のメールアドレスを担当マスタで引く。大文字小文字・前後の空白は無視。無ければ null。 */
function whoIs(email, staffRows) {
  var e = normEmail(email);
  if (!e) return null;
  for (var i = 0; i < (staffRows || []).length; i++) {
    var r = staffRows[i];
    if (normEmail(r.メール) !== e) continue;
    return { email: e, name: String(r.名前 || '').trim() || e, roles: splitBar_(r.役割), brands: splitBar_(r.ブランド), slackId: String(r.SlackメンバーID || '').trim() };
  }
  return null;
}

function hasRole(person, role) { return !!person && person.roles.indexOf(role) >= 0; }
function isAdmin(person) { return hasRole(person, '管理'); }

/** 管理は全ブランド。ほかは担当ブランドだけ。 */
function canSeeBrand(person, brand) {
  if (!person) return false;
  if (isAdmin(person)) return true;
  return person.brands.indexOf(String(brand || '').trim()) >= 0;
}

/** 出荷明細のブランド。便の shipper → 仕入先マスタの shipper別名（小文字の部分一致）→ その仕入先のブランドが1つならそれ。
 *  決まらなければ、出荷明細の明細ID（無ければ候補1位）の発注明細のブランド。それも無ければ ''。 */
function shipLineBrand(shipLine, shipment, suppliers, openLines) {
  var sh = String((shipment && shipment.shipper) || '').toLowerCase();
  if (sh) {
    var brands = [];
    (suppliers || []).forEach(function (s) {
      var hit = splitBar_(s.shipper別名).some(function (a) { return sh.indexOf(a.toLowerCase()) >= 0; });
      if (hit) splitBar_(s.ブランド).forEach(function (b) { if (brands.indexOf(b) < 0) brands.push(b); });
    });
    if (brands.length === 1) return brands[0];
  }
  var id = String((shipLine && shipLine.明細ID) || '').trim();
  if (!id) { var m = String((shipLine && shipLine.候補) || '').match(/^\s*([^\s(,]+)/); id = m ? m[1] : ''; }
  if (!id) return '';
  for (var i = 0; i < (openLines || []).length; i++) if (openLines[i].明細ID === id) return String(openLines[i].ブランド || '');
  return '';
}

if (typeof module !== 'undefined') module.exports = { normEmail: normEmail, whoIs: whoIs, hasRole: hasRole, isAdmin: isAdmin, canSeeBrand: canSeeBrand, shipLineBrand: shipLineBrand, splitBar_: splitBar_ };
