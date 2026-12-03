/** 毎朝の Slack 通知。平日 9:30（Asia/Tokyo）に時間主導トリガーで動く。Webhook はスクリプトプロパティ SLACK_WEBHOOK_URL（リポジトリに書かない）。 */

var ALERT_MAX_ITEMS_ = 5;

/** トリガーから呼ぶ。土日は送らない。 */
function sendMorningAlerts() {
  if (!isBusinessDay(new Date())) return;
  postMorningAlerts_();
}

/** メニュー「Slack通知を今すぐ送る（テスト）」。曜日に関係なく、今の内容を送る（所有者だけ）。 */
function sendMorningAlertsNow() {
  assertOwner_();
  var r = postMorningAlerts_();
  SpreadsheetApp.getUi().alert(r);
}

/** 通知を組み立てて送る。結果を一文で返す（ログとテスト送信の表示に使う）。 */
function postMorningAlerts_() {
  var url = PropertiesService.getScriptProperties().getProperty('SLACK_WEBHOOK_URL');
  if (!url) { console.warn('SLACK_WEBHOOK_URL が未設定のため、Slack 通知を送らなかった'); return 'スクリプトプロパティ SLACK_WEBHOOK_URL が未設定です。送っていません。'; }
  var ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName(SHEETS.mStaff.name)) { console.warn('担当マスタが無いため、Slack 通知を送らなかった'); return '担当マスタのシートがありません（初期設定を押してください）。送っていません。'; }
  var data = {
    lines: readObjects_('input').filter(function (l) { return l.明細ID; }),
    receipts: readObjects_('receipts'), payments: readObjects_('payments'), orders: readObjects_('orders'),
    shipments: readObjects_('shipments'), shipLines: readObjects_('shipLines'), suppliers: readObjects_('mSuppliers'),
  };
  var blocks = buildAlerts(data, readObjects_('mStaff'), new Date(), getConfig_('CUTOVER_DATE'));
  if (!blocks.length) return 'やることのある人がいないので、送っていません。';
  var res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ text: slackText(blocks, ss.getUrl(), ALERT_MAX_ITEMS_) }), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    console.error('Slack 通知の送信に失敗: ' + res.getResponseCode() + ' ' + res.getContentText());
    return 'Slack への送信に失敗しました（' + res.getResponseCode() + '）。';
  }
  return blocks.length + ' 人分を Slack に送りました。';
}
