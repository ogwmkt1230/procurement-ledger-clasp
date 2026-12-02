# 第2段階 入力画面（Webアプリ）と毎朝の Slack 通知 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 商品担当とめぐさんが台帳を「見るだけ」にしたまま、別 URL の Web 画面から発注・確定・入荷・支払を入れられるようにし、平日 9:30 に担当ごとのやることを Slack に知らせる。

**Architecture:** 判断のロジック（誰が何を見られるか、入力の検証、確定・入荷の変更内容、通知の中身）は `src/core` の純粋関数にして Node でテストする。`src/gas/webapp.js` は所有者の権限で動く Web アプリの窓口で、ログイン中のアカウントを担当マスタで引き、ドキュメントロックを取って、今のシートの編集ハンドラー（`handleInputEdit_`・`handleShipLineEdit_`）を明示的に呼んで書く。画面は `src/gas/*.html`（HtmlService）。

**Tech Stack:** Google Apps Script（V8、HtmlService、UrlFetchApp、時間主導トリガー）、clasp 3、Node 22 の `node:test`（依存なし）、Slack Incoming Webhook。

**Spec:** `docs/superpowers/specs/2026-12-02-phase2-input-screens-and-morning-alerts-design.md`

## Global Constraints

- `src/core/*.js` は副作用なし。末尾は `if (typeof module !== 'undefined') module.exports = {…}`。新しいロジックはテストを先に書く
- トップレベル関数名は全ファイルで重複させない（`tests/gas-scope.test.js`）
- 列は見出し名で参照する（`SHEETS` と `colIndex`）。列番号を直接書かない
- 反映は main へのマージだけ。ローカルで `clasp push`・`clasp deploy` しない
- `src/appsscript.json` は Asia/Tokyo と Drive v2 を有効にしたまま
- Web アプリ：実行ユーザー＝デプロイした人（所有者）、アクセス＝ドメイン内（`"executeAs": "USER_DEPLOYING"`, `"access": "DOMAIN"`）
- 画面からの書き込みは、今のシート入力と同じ結果にする（ID・金額・会計区分・要確認・発注シート・入荷予定）
- 画面で新しく登録した発注は必ず新しい発注ID（既存の発注に合流させない）
- 通知：平日 9:30（Asia/Tokyo）、1チャンネル、担当をメンション、やることが無い人のブロックは出さず、全員無ければ投稿しない。Webhook はスクリプトプロパティ `SLACK_WEBHOOK_URL`
- 支払の通知は予定日の7日前から（送金日が空のもの）。予定日を過ぎたものは分けて出す
- 確定待ちの条件は V_突合エラーの14日ルールと同じ（`CUTOVER_DATE` より前は除く）
- ユーザーに見える文言は日本語

## Review Focus

1. **担当マスタに無いアカウントで開いた**：画面は「担当マスタに登録がありません。まことさんに連絡してください」と出し、何も読めず書けない → Task 1 の `whoIs` のテスト、Task 7 の `requireUser_`
2. **登録ボタンの二度押し・二つのタブ**：同じ発注が2つできない → Task 2 の `orderFormKey` と Task 7 のサーバー側の重複チェック（同じキーの発注が直近10分にあれば拒否）
3. **画面を開いている間に NX取り込みで出荷明細が変わった**：確定は、開いたときの数量・行と今の台帳を出荷明細IDで照らし、違えば「台帳が更新されました。開き直してください」で止める → Task 4 のテスト
4. **実績数が 0・負・数字でない・予定の2倍超**：0 未満と数字でないものは拒否、予定の2倍超は確認を求める → Task 4 のテスト
5. **メールアドレスの大文字小文字・前後の空白**：担当マスタと `Session.getActiveUser()` の表記が違っても同じ人とみなす → Task 1 のテスト

---

## File Structure

| ファイル | 役割 |
|---|---|
| `src/core/schema.js`（変更） | `SHEETS.mStaff`（担当マスタ）を足す |
| `src/core/staff.js`（新規） | 担当マスタの読み取り、ログイン者の判定、ブランドの見え方、出荷明細のブランド判定 |
| `src/core/orderForm.js`（新規） | 発注画面の入力 → 発注明細入力の行（検証、新しい発注ID、行ごとの通貨・レート、状態の変更） |
| `src/core/confirmForm.js`（新規） | 確定画面：便の表示データ、確定の変更内容、超過の注意、古いデータの検出 |
| `src/core/receiptForm.js`（新規） | 入荷画面：日付の一覧、まとめての実績、詳細、予定にない入荷 |
| `src/core/paymentForm.js`（新規） | 支払画面：発注ごとの予定と実績、予定の追加、送金日 |
| `src/core/alerts.js`（新規） | 担当ごとの通知の中身と Slack の文面 |
| `src/gas/webapp.js`（新規） | `doGet` と画面から呼ぶサーバー関数（ログイン者の判定、ロック、書き込み） |
| `src/gas/web_*.html`（新規） | 画面（`web_index.html` と各タブ） |
| `src/gas/alertsRun.js`（新規） | `sendMorningAlerts` とトリガー |
| `src/gas/setup.js`（変更） | 担当マスタのシート、通知トリガー |
| `src/appsscript.json`（変更） | `webapp` 設定 |
| `.github/workflows/deploy.yml`（変更） | `clasp deploy --deploymentId` |
| `docs/入力の仕方.md`・`docs/cutover-checklist.md`・`docs/HANDOFF.md`（変更） | 画面での入力手順、共有の切り替え、最初のデプロイ |

---

### Task 1: 担当マスタとログイン者の判定

**Files:**
- Modify: `src/core/schema.js`
- Create: `src/core/staff.js`
- Test: `tests/staff.test.js`

**Interfaces:**
- Produces:
  - `SHEETS.mStaff = { name: '担当マスタ', key: 'メール', headers: ['メール','名前','役割','ブランド','SlackメンバーID'], required: [], protected: [] }`
  - `normEmail(s) -> string`（trim・小文字）
  - `whoIs(email, staffRows) -> {email, name, roles: string[], brands: string[], slackId} | null`（役割・ブランドは `|` 区切り）
  - `isAdmin(person) -> boolean`（役割に「管理」）
  - `canSeeBrand(person, brand) -> boolean`（管理は全部。商品担当は brands に含まれるもの）
  - `shipLineBrand(shipLine, shipment, suppliers, openLines) -> string`（`''` は決まらない）：shipment.shipper を仕入先マスタの shipper別名で引き、その仕入先のブランドが1つならそれ。空・複数・引けないときは shipLine.明細ID（候補1位）の発注明細のブランド。それも無ければ `''`

- [ ] **Step 1: Write the failing test** — `tests/staff.test.js`
```js
test('staff: 大文字・空白が違っても同じ人', () => {
  const rows = [{ メール: ' Yoshimi@AI-robotics.co.jp ', 名前: '吉見', 役割: '商品担当', ブランド: 'Yunth', SlackメンバーID: 'U1' }];
  assert.strictEqual(whoIs('yoshimi@ai-robotics.co.jp', rows).name, '吉見');
  assert.strictEqual(whoIs('nobody@ai-robotics.co.jp', rows), null);
  assert.strictEqual(whoIs('', rows), null);
});
test('staff: 役割とブランドは | 区切りで複数', () => {
  const p = whoIs('m@x', [{ メール: 'm@x', 役割: '管理|商品担当', ブランド: 'LOEM' }]);
  assert.deepStrictEqual([isAdmin(p), canSeeBrand(p, 'Yunth'), p.brands], [true, true, ['LOEM']]);
});
test('staff: 商品担当は担当ブランドだけ', () => {
  const p = whoIs('y@x', [{ メール: 'y@x', 役割: '商品担当', ブランド: 'Yunth|Straine' }]);
  assert.deepStrictEqual(['Yunth', 'Brighte', 'Straine'].map(b => canSeeBrand(p, b)), [true, false, true]);
});
test('staff: 出荷明細のブランドは shipper→仕入先→候補の発注の順', () => {
  const sup = [{ 仕入先コード: 'S-IMN', ブランド: 'Yunth', shipper別名: 'iMINE' }, { 仕入先コード: 'S-MTM', ブランド: '', shipper別名: 'MITMES' }];
  const open = [{ 明細ID: 'PO-1-01', ブランド: 'Brighte' }];
  assert.strictEqual(shipLineBrand({}, { shipper: 'iMINE' }, sup, open), 'Yunth');
  assert.strictEqual(shipLineBrand({ 明細ID: 'PO-1-01' }, { shipper: 'MITMES' }, sup, open), 'Brighte');
  assert.strictEqual(shipLineBrand({}, { shipper: 'MITMES' }, sup, open), '');
});
```
- [ ] **Step 2: Run** `node --test tests/staff.test.js` → FAIL（`whoIs is not a function`）
- [ ] **Step 3: Implement** `src/core/staff.js` の5関数と `SHEETS.mStaff`。shipper別名の照合は `shipments.js` の `matchCandidates` と同じ（小文字にして部分一致）
- [ ] **Step 4: Run** `npm test` → PASS（`tests/schema.test.js` も通る）
- [ ] **Step 5: Commit** `git commit -m "feat: staff master and login resolution for the web app"`

### Task 2: 発注画面の入力 → 発注明細入力の行

**Files:**
- Create: `src/core/orderForm.js`
- Test: `tests/orderForm.test.js`

**Interfaces:**
- Consumes: `lineAmountJpy`, `accountingClass`, `validateInputRow`（orders.js）、`nextSerialId`, `lineId`（ids.js）、`canSeeBrand`（staff.js）
- Produces:
  - `orderFormToRows(form, person, masters, existingOrderIds, now) -> {rows: object[], errors: string[]}`
    - form = `{ブランド, 仕入先コード, 発注日, 稟議AP, 通貨, 換算レート, 支払条件, items: [{商品コード, 品名, 種別, 単価, 仕入先単位, 入数, 数量, 納期予定月, 通貨?, 換算レート?, 支払条件?}]}`
    - 品目の通貨・換算レート・支払条件が空なら上の欄の値を入れる（行ごとに直せる）
    - 新しい発注は必ず新しい発注ID（`nextSerialId('PO', 発注日, existingOrderIds)`）、明細IDは枝番01から
    - 状態は「発注中」。金額(円)・会計区分・要確認も入れる（シートと同じ関数）
    - errors：担当外ブランド「このブランドは担当外です」、品目0件「品目がありません」、`validateInputRow` の結果（品目ごとに「n行目: …」）
  - `orderFormKey(form) -> string`（仕入先コード｜発注日｜稟議AP｜品目の商品コード・数量を並べた文字列。二度押しの検出に使う）
  - `orderEditToChanges(form, currentRows) -> {changes: [{明細ID, changes}], errors: string[]}`（既存の発注を開いて直す。発注IDと明細IDは変えない。品目の追加は新しい枝番）
  - `statusChange(row, status) -> {changes} | {error}`（`'取消'`・`'完了'` だけ受ける）

- [ ] **Step 1: Write the failing test** — `tests/orderForm.test.js`
```js
test('orderForm: 新しい発注は既存と同じ仕入先・日・APでも別の発注ID', () => {
  const r = orderFormToRows(form({ items: [item(), item({ 商品コード: 'B' })] }), yunth, masters, ['PO-2612-001'], now);
  assert.deepStrictEqual(r.rows.map(x => [x.発注ID, x.明細ID]), [['PO-2612-002', 'PO-2612-002-01'], ['PO-2612-002', 'PO-2612-002-02']]);
});
test('orderForm: 通貨・レートは上の欄が初期値で行ごとに直せる', () => {
  const r = orderFormToRows(form({ 通貨: 'ドル', 換算レート: 150, items: [item(), item({ 換算レート: 152 })] }), yunth, masters, [], now);
  assert.deepStrictEqual(r.rows.map(x => x.換算レート), [150, 152]);
});
test('orderForm: 担当外ブランド・品目なし・数量なしはエラーで行を返さない', () => {
  assert.deepStrictEqual(orderFormToRows(form({ ブランド: 'Brighte' }), yunth, masters, [], now).errors, ['このブランドは担当外です']);
  assert.deepStrictEqual(orderFormToRows(form({ items: [] }), yunth, masters, [], now).errors, ['品目がありません']);
  assert.ok(orderFormToRows(form({ items: [item({ 数量: '' })] }), yunth, masters, [], now).errors[0].startsWith('1行目: 数量不正'));
});
test('orderForm: 金額・会計区分はシートと同じ関数', () => {
  const x = orderFormToRows(form({ items: [item({ 単価: 664, 数量: 100 })] }), yunth, masters, [], now).rows[0];
  assert.deepStrictEqual([x['金額(円)'], x.会計区分, x.状態], [66400, '商品原価', '発注中']);
});
test('orderForm: 同じ内容のキーは同じ（二度押しの検出）', () => assert.strictEqual(orderFormKey(form()), orderFormKey(form())));
test('orderForm: 状態は取消と完了だけ', () => {
  assert.deepStrictEqual(statusChange({ 明細ID: 'PO-1-01' }, '完了').changes, { 状態: '完了' });
  assert.ok(statusChange({ 明細ID: 'PO-1-01' }, '発注中').error);
});
```
（`form`・`item`・`yunth`・`masters`・`now` はテスト内の小さな作り関数。masters は `{kinds: [{種別:'商品',会計区分:'商品原価'}], suppliers: [...], items: [...]}`）
- [ ] **Step 2: Run** `node --test tests/orderForm.test.js` → FAIL
- [ ] **Step 3: Implement** `src/core/orderForm.js`
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `git commit -m "feat: order form to ledger rows (always a new order id)"`

### Task 3: 確定画面のデータと確定の変更内容

**Files:**
- Create: `src/core/confirmForm.js`
- Test: `tests/confirmForm.test.js`

**Interfaces:**
- Consumes: `matchCandidates`（shipments.js）、`computeBacklog`（backlog.js）、`shipLineBrand`, `canSeeBrand`（staff.js）、`viewMismatch` の14日ルールと同じ条件の判定（`isAwaitingConfirm(shipLine, today, cutover, hasGoodsByShip) -> boolean` をここに切り出し、`views.js` もこれを使うように置き換える）
- Produces:
  - `shipmentsToConfirm(person, data) -> [{便ID, 発地, shipper, ETA, 配達予定日, 行数}]`（担当ブランドの未確定の行がある便。data = `{shipments, shipLines, lines, receipts, suppliers, items}`）
  - `confirmView(便ID, person, data) -> {便, rows: [{出荷明細ID, コンテナNO, 品目テキスト, 数量, 配達予定日, 配達先コード, 候補: [{明細ID, score, reasons}], 選択: 明細ID|'' , 残}], 合計: [{明細ID, 品名, 便の合計, 発注の残, 超過: boolean}]}`（担当ブランドの行だけ。選択は候補1位）
  - `confirmChanges(便ID, selections, opened, person, data) -> {changes: [{出荷明細ID, changes: {明細ID, 紐付状態: '確定'}}], warnings: string[], error: string|null}`
    - selections = `[{出荷明細ID, 明細ID}]`（明細ID が `''` の行は確定しない）
    - opened = 開いたときの `[{出荷明細ID, 数量, 品目テキスト}]`。今の台帳と違う・行が無い → `error: '台帳が更新されました。開き直してください'`
    - 担当外ブランドの行が含まれる → error
    - 発注の残を超える → warnings に「PO-…: 残 n を m 超えます」（確定は返す）
  - `unconfirmChanges(出荷明細ID, person, data) -> {changes, error}`（明細IDを空、紐付状態を「未紐付」）

- [ ] **Step 1: Write the failing test** — `tests/confirmForm.test.js`
```js
test('confirm: 候補1位が最初から選ばれ、便の合計と発注の残が並ぶ', () => {
  const v = confirmView('SH-2611-039', yunth, data);
  assert.deepStrictEqual(v.rows.map(r => r.選択), ['PO-2612-018-02', 'PO-2612-018-02']);
  assert.deepStrictEqual(v.合計[0], { 明細ID: 'PO-2612-018-02', 品名: '生VAコラーゲンマスク', 便の合計: 32683, 発注の残: 160110, 超過: false });
});
test('confirm: 開いたあとで数量が変わっていたら止める', () => {
  const r = confirmChanges('SH-2611-039', sel, [{ 出荷明細ID: 'SH-2611-039-01', 数量: 99, 品目テキスト: 'VA：11141' }], yunth, data);
  assert.strictEqual(r.error, '台帳が更新されました。開き直してください');
});
test('confirm: 残を超えると注意を出すが確定はする', () => {
  const r = confirmChanges('SH-X', [{ 出荷明細ID: 'SH-X-01', 明細ID: 'PO-S-01' }], openedX, yunth, smallBacklog);
  assert.strictEqual(r.changes.length, 1);
  assert.match(r.warnings[0], /PO-S-01: 残 100 を 50 超えます/);
});
test('confirm: 複数ブランドの便では自分のブランドの行だけ', () => {
  assert.deepStrictEqual(confirmView('SH-MIX', yunth, mixed).rows.map(r => r.出荷明細ID), ['SH-MIX-01']);
  assert.ok(confirmChanges('SH-MIX', [{ 出荷明細ID: 'SH-MIX-02', 明細ID: 'PO-B-01' }], openedMix, yunth, mixed).error);
});
```
- [ ] **Step 2: Run** `node --test tests/confirmForm.test.js` → FAIL
- [ ] **Step 3: Implement** `src/core/confirmForm.js`、`views.js` の14日ルールを `isAwaitingConfirm` に置き換え
- [ ] **Step 4: Run** `npm test` → PASS（`tests/views.test.js` も今までどおり通る）
- [ ] **Step 5: Commit** `git commit -m "feat: confirm-by-shipment view model and changes"`

### Task 4: 入荷画面（まとめて・詳細・予定にない入荷）

**Files:**
- Create: `src/core/receiptForm.js`
- Test: `tests/receiptForm.test.js`

**Interfaces:**
- Consumes: `nextSerialId`（ids.js）
- Produces:
  - `receiptDay(date, receipts, lines) -> {rows: [{入荷ID, 明細ID, 便ID, 品名, 予定日, 予定数, 納品場所, 遅れ: boolean}]}`（その日が予定日の行と、予定日を過ぎて実績が無い行。遅れたものが先）
  - `batchReceiptChanges(date, entries, person, receipts) -> {changes: [{入荷ID, changes: {入荷日, 実績数, 賞味期限, 確認者}}], errors: string[], confirms: string[]}`
    - entries = `[{入荷ID, 実績数, 賞味期限}]`
    - 実績数が数字でない・0未満 → errors「入荷ID: 実績数が正しくありません」
    - 予定数の2倍を超える → confirms（画面で「よろしいですか」を出し、`force: true` で再送したら通す）
    - すでに実績がある行 → errors「入荷ID: 入荷済みです」
  - `receiptDetailChanges(入荷ID, detail, person, receipts) -> {changes, errors}`（納品書日付・単価・数量・金額、品質コード、COOOLa登録、入荷報告メール）
  - `unplannedReceiptRow(form, person, lines, existingIds, now) -> {row, errors}`（明細IDを選ぶ。便IDは空。入荷ID は `RC-YYMM-###`）

- [ ] **Step 1: Write the failing test** — `tests/receiptForm.test.js`
```js
test('receipt: その日と遅れているものが並び、遅れが先', () => {
  assert.deepStrictEqual(receiptDay(d(2026, 12, 1), receipts, lines).rows.map(r => [r.入荷ID, r.遅れ]), [['RC-2612-002', true], ['RC-2612-001', false]]);
});
test('receipt: まとめて入れると入荷日・確認者が入る', () => {
  const r = batchReceiptChanges(d(2026, 12, 1), [{ 入荷ID: 'RC-2612-001', 実績数: 11141, 賞味期限: '2028/11' }], megu, receipts);
  assert.deepStrictEqual(r.changes[0].changes.確認者, 'megu@ai-robotics.co.jp');
});
test('receipt: 実績数の検査', () => {
  const bad = batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: -1 }], megu, receipts);
  assert.deepStrictEqual(bad.errors, ['RC-2612-001: 実績数が正しくありません']);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 'abc' }], megu, receipts).errors.length, 1);
  assert.strictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-2612-001', 実績数: 30000 }], megu, receipts).confirms.length, 1);
  assert.deepStrictEqual(batchReceiptChanges(dd, [{ 入荷ID: 'RC-DONE', 実績数: 1 }], megu, receipts).errors, ['RC-DONE: 入荷済みです']);
});
test('receipt: 予定にない入荷は便IDなしの行', () => {
  const r = unplannedReceiptRow({ 明細ID: 'PO-1-01', 入荷日: d(2026, 12, 2), 実績数: 500 }, megu, lines, ['RC-2612-001'], now);
  assert.deepStrictEqual([r.row.入荷ID, r.row.便ID, r.row.確認者], ['RC-2612-002', '', 'megu@ai-robotics.co.jp']);
});
```
- [ ] **Step 2: Run** `node --test tests/receiptForm.test.js` → FAIL
- [ ] **Step 3: Implement** `src/core/receiptForm.js`
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `git commit -m "feat: receipt screen (batch, detail, unplanned)"`

### Task 5: 支払画面

**Files:**
- Create: `src/core/paymentForm.js`
- Test: `tests/paymentForm.test.js`

**Interfaces:**
- Consumes: `nextSerialId`、`canSeeBrand`
- Produces:
  - `paymentView(発注ID, person, orders, payments, lines) -> {発注, rows: [{支払ID, 区分, 予定日, 金額外貨, 金額円, 送金日}], error}`（担当外ブランドは error）
  - `newPaymentRow(form, person, orders, existingIds, now) -> {row, errors}`（区分は 前金／中間金／後金、予定日・金額円は必須、支払ID は `PY-YYMM-###`、稟議AP は発注から）
  - `remitChanges(支払ID, 送金日, person, payments, orders) -> {changes, errors}`

- [ ] **Step 1: Write the failing test** — `tests/paymentForm.test.js`
```js
test('payment: 担当外の発注は見られない', () => assert.ok(paymentView('PO-B-1', yunth, orders, [], lines).error));
test('payment: 区分は前金・中間金・後金だけ、予定日と金額円は必須', () => {
  assert.ok(newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '手付', 予定日: dd, 金額円: 1 }, yunth, orders, [], now).errors.length);
  assert.ok(newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '前金', 金額円: 1 }, yunth, orders, [], now).errors.length);
});
test('payment: 支払IDは既存の次番、稟議APは発注から', () => {
  const r = newPaymentRow({ 発注ID: 'PO-Y-1', 区分: '後金', 予定日: dd, 金額円: 100 }, yunth, orders, ['PY-2612-001'], now);
  assert.deepStrictEqual([r.row.支払ID, r.row.稟議AP], ['PY-2612-002', 'AP1']);
});
test('payment: 送金日を入れる', () => assert.deepStrictEqual(remitChanges('PY-2612-001', dd, yunth, pays, orders).changes, { 送金日: dd }));
```
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `src/core/paymentForm.js`
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `git commit -m "feat: payment screen model"`

### Task 6: 毎朝の通知の中身と Slack の文面

**Files:**
- Create: `src/core/alerts.js`
- Test: `tests/alerts.test.js`

**Interfaces:**
- Consumes: `isAwaitingConfirm`（confirmForm.js）、`computeBacklog`、`shipLineBrand`、`whoIs` の結果の形
- Produces:
  - `buildAlerts(data, staffRows, today, cutover) -> [{name, slackId, sections: [{title, count, items: string[]}]}]`
    - 商品担当（ブランドごと）：`確定待ち`、`要確認`、`支払（7日以内）`、`支払（予定日を過ぎた）`、`納期を過ぎても未入荷`（納期予定月の月末 < today かつ発注残 > 0、取消を除く）
    - 入荷の人：`今日・明日の入荷予定`、`予定日を過ぎても実績なし`
    - 宛先が決まらない項目は管理の人へ。管理の人には加えて「宛先が決まらなかった項目 n 件」
    - section の count が0なら出さない。sections が空の人は返さない
  - `isBusinessDay(date) -> boolean`（土日は false。祝日は考えない）
  - `slackText(blocks, ledgerUrl, maxItems) -> string`（`<@U…>` でメンション。1セクション最大 maxItems 件、超えたら「ほか n 件」。末尾に台帳の URL）

- [ ] **Step 1: Write the failing test** — `tests/alerts.test.js`
```js
test('alerts: やることが無い人は出さない', () => assert.deepStrictEqual(buildAlerts(empty, staff, today, ''), []));
test('alerts: 支払は7日前から、過ぎたものは別', () => {
  const s = buildAlerts(withPayments, staff, d(2026, 12, 3), '')[0].sections.map(x => [x.title, x.count]);
  assert.deepStrictEqual(s, [['支払（7日以内）', 1], ['支払（予定日を過ぎた）', 1]]);
});
test('alerts: 確定待ちは14日ルールと同じで、切替日より前は出ない', () => {
  assert.strictEqual(buildAlerts(old, staff, today, '2026/12/01').length, 0);
});
test('alerts: 担当のいないブランドは管理の人へ', () => {
  assert.strictEqual(buildAlerts(loemOnly, staffNoLoem, today, '').find(b => b.name === 'まこと').sections[0].title, '確定待ち');
});
test('alerts: 文面はメンションつきで、多いときは「ほか n 件」', () => {
  const t = slackText([{ name: '吉見', slackId: 'U1', sections: [{ title: '要確認', count: 7, items: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }] }], 'https://x', 5);
  assert.match(t, /<@U1>/); assert.match(t, /ほか 2 件/); assert.match(t, /https:\/\/x/);
});
test('alerts: 土日は送らない', () => assert.deepStrictEqual([d(2026, 12, 5), d(2026, 12, 7)].map(isBusinessDay), [false, true]));
```
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `src/core/alerts.js`
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `git commit -m "feat: morning alert contents and Slack text"`

### Task 7: Web アプリのサーバー側（ログイン者・ロック・書き込み）

**Files:**
- Create: `src/gas/webapp.js`
- Modify: `src/core/schema.js`（なし）、`src/gas/setup.js`（担当マスタのシートは `SHEETS` に足したので初期設定で自動でできる。確認のみ）
- Test: `tests/gas-scope.test.js`（関数名の重複）、`node --check`

**Interfaces:**
- Consumes: Task 1〜5 の関数、`readObjects_`, `writeChanges_`, `appendRowObjects_`, `handleInputEdit_`, `handleShipLineEdit_`（既存）
- Produces（画面の `google.script.run` から呼ぶ。戻り値は JSON にできる素のオブジェクト。日付は `'YYYY/MM/DD'` の文字列にして返す）：
  - `doGet(e)` → `HtmlService.createTemplateFromFile('web_index')`、タイトル「統合台帳 入力」
  - `webBootstrap() -> {person, masters, error}`
  - `webSaveOrder(form) -> {ok, 発注ID, errors}`、`webEditOrder(発注ID, form)`、`webSetStatus(明細ID, status)`、`webListOrders(filter)`
  - `webShipmentsToConfirm()`, `webConfirmView(便ID)`, `webConfirm(便ID, selections, opened)`, `webUnconfirm(出荷明細ID)`
  - `webReceiptDay(dateStr)`, `webRecordReceipts(dateStr, entries, force)`, `webReceiptDetail(入荷ID, detail)`, `webUnplannedReceipt(form)`
  - `webPaymentView(発注ID)`, `webAddPayment(form)`, `webRemit(支払ID, dateStr)`
- 共通の手順（関数 `webWrite_(fn)` にまとめる）：
  1. `requireUser_()`：`whoIs(Session.getActiveUser().getEmail(), readObjects_('mStaff'))`。null なら `{error: '担当マスタに登録がありません。まことさんに連絡してください'}`
  2. `LockService.getDocumentLock().tryLock(20000)`。取れなければ `{error: 'ほかの処理が実行中です。少し待ってから押し直してください'}`
  3. core の関数で変更内容を作る。errors があれば書かずに返す
  4. 書く：発注は `appendRowObjects_('input', rows)` のあと `handleInputEdit_(sheet, 書いた最初の行, 行数)`。確定は `writeChanges_('shipLines', …)` のあと、変えた行ごとに `handleShipLineEdit_(sheet, 行, 1)`。入荷・支払は `writeChanges_`／`appendRowObjects_`
  5. 二度押し：`webSaveOrder` は `orderFormKey(form)` を `CacheService.getScriptCache()` に10分置き、同じキーが来たら `{error: '同じ発注を登録したばかりです'}`
  6. 例外は `{error: err.message}` にして返す（画面に出す）

- [ ] **Step 1: Implement** `src/gas/webapp.js`（上の関数。各関数は core を呼んで書くだけ）
- [ ] **Step 2: Run** `npm test && for f in src/gas/*.js; do node --check "$f"; done` → PASS
- [ ] **Step 3: Commit** `git commit -m "feat: web app server functions (owner writes with lock)"`

### Task 8: 画面（HtmlService）

**Files:**
- Create: `src/gas/web_index.html`（タブとログイン者の表示、共通の JS）、`src/gas/web_order.html`、`src/gas/web_confirm.html`、`src/gas/web_receipt.html`、`src/gas/web_payment.html`
- Modify: `src/gas/webapp.js`（`include_(name)` で部品を読み込む）

**Interfaces:**
- Consumes: Task 7 の `web*` 関数

画面の中身は設計書 5.2〜5.5・5.5b のとおり。決まっている点：
- 発注：1発注＝1画面。上に共通項目、下に品目を何行でも。入数を入れたら「＝○○（倉庫の単位）」を出す。登録の前に確認画面。一覧から開くと直す・取消・完了
- 確定：便の一覧 → 便を開くと候補1位が選ばれた表、品目ごとの「便の合計／発注の残」、超過は赤。「この便をまとめて確定」
- 入荷：日付（初期値は今日）。遅れは赤。☑・実績数・賞味期限を表の中で直し「チェックした行を入荷済みにする」。各行の「詳細」。「予定にない入荷を記録」
- 支払：発注を選ぶ → 予定と実績、予定を足す、送金日を入れる
- 送信中はボタンを押せなくし、サーバーの `error`・`errors`・`warnings`・`confirms` をそのまま画面に出す
- 画面の見た目は builder に任せる（設計書 7）

- [ ] **Step 1: Implement** 5つの HTML
- [ ] **Step 2: Run** `npm test && for f in src/gas/*.js; do node --check "$f"; done` → PASS
- [ ] **Step 3: Commit** `git commit -m "feat: input screens"`

### Task 9: 毎朝の通知の送信とトリガー

**Files:**
- Create: `src/gas/alertsRun.js`
- Modify: `src/gas/setup.js`（`ensureTriggers_` に通知のトリガー）

**Interfaces:**
- Consumes: `buildAlerts`, `slackText`, `isBusinessDay`（Task 6）
- Produces:
  - `sendMorningAlerts()`：`isBusinessDay(new Date())` でなければ何もしない。`SLACK_WEBHOOK_URL` が空なら `console.warn` して終わる。`buildAlerts` が空なら投稿しない。`UrlFetchApp.fetch(url, {method: 'post', contentType: 'application/json', payload: JSON.stringify({text}), muteHttpExceptions: true})`、200 以外は `console.error`
  - `ensureTriggers_`：`sendMorningAlerts` が無ければ `ScriptApp.newTrigger('sendMorningAlerts').timeBased().atHour(9).nearMinute(30).everyDays(1).inTimezone('Asia/Tokyo').create()`
  - メニューに「Slack通知を今すぐ送る（テスト）」を足す（所有者だけ）

- [ ] **Step 1: Implement** `src/gas/alertsRun.js` と `ensureTriggers_` の追加
- [ ] **Step 2: Run** `npm test && for f in src/gas/*.js; do node --check "$f"; done` → PASS
- [ ] **Step 3: Commit** `git commit -m "feat: send morning alerts to Slack on weekdays"`

### Task 10: マニフェスト・デプロイ・文書

**Files:**
- Modify: `src/appsscript.json`、`.github/workflows/deploy.yml`、`docs/入力の仕方.md`、`docs/cutover-checklist.md`、`docs/HANDOFF.md`

**Interfaces:**
- `src/appsscript.json` に `"webapp": {"executeAs": "USER_DEPLOYING", "access": "DOMAIN"}` を足す（timeZone・Drive v2 はそのまま）
- deploy.yml：`clasp push` のあとに、リポジトリ変数 `WEBAPP_DEPLOYMENT_ID` があれば `npx --yes @google/clasp@3 deploy --deploymentId "$WEBAPP_DEPLOYMENT_ID" --description "main $GITHUB_SHA"`。無ければ何もしない。「Check manifest」に `grep -q '"executeAs": "USER_DEPLOYING"'` を足す
- 文書：
  - `入力の仕方.md`：画面の URL と4つの作業の手順。シートは見るだけになったこと。画面に無い操作（NX 以外の便、マスタ追加）はまことさんに頼むこと
  - `cutover-checklist.md`：第2段階を出すときの手順（`CLASPRC_JSON` が所有者のアカウントか確かめる → まことさんが最初のデプロイを1回して ID を `WEBAPP_DEPLOYMENT_ID` に入れる → 担当マスタを埋める → Slack の Webhook を `SLACK_WEBHOOK_URL` に入れる → 共有を閲覧者に変える → メニューの「Slack通知を今すぐ送る（テスト）」で確かめる）
  - `HANDOFF.md`：第2段階の状態

- [ ] **Step 1: Implement** 上の変更
- [ ] **Step 2: Run** `npm test && for f in src/gas/*.js; do node --check "$f"; done && grep -q '"Asia/Tokyo"' src/appsscript.json && grep -q '"serviceId": "drive"' src/appsscript.json` → PASS
- [ ] **Step 3: Commit** `git commit -m "chore: web app manifest, deployment update and docs for phase 2"`
