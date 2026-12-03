# 統合台帳 引継ぎメモ（2026-12-02 夜 時点）

発注・輸送・入荷を1本の台帳にまとめるGASプロジェクト。第0〜1段階のコードは本番の台帳スプシに反映済み。関門1（NX取り込みの実地テスト）は合格。いまは移行の準備中で、商品担当に旧ヨミ表を直してもらっているところ。

## リンク

| もの | 場所 |
|---|---|
| リポジトリ | https://github.com/ogwmkt1230/procurement-ledger-clasp （Private。Orca のプロジェクトは `C:\Users\mogawa\orca\projects\procurement-ledger-clasp`、作業ごとの worktree は Orca が `orca\workspaces\procurement-ledger-clasp\…` に自動で作る） |
| 設計書 | https://claude.ai/artifact/DoQV6iemaHVWCacYW58o81 |
| 実装計画 | `docs/superpowers/plans/2026-11-26-procurement-ledger-phase0-1-plan.md` |
| 実装時の判断・保留した指摘 | `docs/rulings.md` |
| 台帳スプシ | https://docs.google.com/spreadsheets/d/1BgrBHO-cdnawQeekE4yXqrjwMIprx7KwsYunnNNgaZ0/edit |
| 台帳のscriptId | `1ij-SeU5qpatvSX2pL5POo6qwpS4_OT8h79fBikV2x0aB6cBGh7Iq28zc` |
| NX受け取りフォルダ | https://drive.google.com/drive/folders/1n-qDT5yyesk04PaL-a8RNuvU52rOF10h （24日付スケジュール表は取り込み済みで `処理済` にある） |
| 通関書類等フォルダ | https://drive.google.com/drive/folders/1bm51Cv0cWuOyjfmklHcrizNeVYisNH1f |
| 旧ヨミ表 | Yunth `1r31h7SiivdWty_WBLc91dtxLBS4MNzMhRd7f0AaAkZ8` / Brighte `1aYrcWPM5viVCFoyAUSEp8paZoVOixtrkINOtQ1AsCUk` / Straine `1BFmgwQhsFVVec8r9TrKHMDb4qpUz-3sOvXgdfwcWkMk` / LOEM `1LPhn3OIwWb5sRFyBmaKnYEURSgeJfqzDrtzMbJw5bfs`（LOEM は自動で移行しない。下の「業務上の前提」） |
| 04.商品入荷（めぐさん） | https://docs.google.com/spreadsheets/d/1sNr9eDCNYWC5J5Q15CrbTvzILR5DzHvUzuSkVNQ4LSw/edit |
| 04のscriptId | `1gZEpbqo2HtM_kMPmBIHVg6W0HU_QXxAcQY9YzgXgU3yj0J_CxLX0ob3-` |
| 予行演習3のコピー | https://docs.google.com/spreadsheets/d/1kn_2sg2UvRK5jQE_xF84gYcFKu-s3LHIhPo_bycorqk/edit （2026-12-02 に移行を実行済み。次の予行演習で作り直したら消す） |
| 商品担当への確認依頼 | https://docs.google.com/spreadsheets/d/1SHa_JwfrC8m-KDVNOQrRp7coeUv9Zgo5tsw6e2h8Ucc/edit （予行演習3から作った89行。A 発注日なし／B 数字が読めず移さなかった／C 移したが納期が過ぎている／D 単価なし／E LOEM 未完了かも） |

## 済んでいること

- **関門1（2026-11-27）**：24日付スケジュール表で便41件・出荷明細101行。同じファイルの再取り込みで「追加0・更新0」。
- **反映の仕組み**：PRで `test`、mainへのマージで `deploy`（`clasp push --force`）。Actions は checkout・setup-node とも v7（Node 24）
- **PR #2〜#13 でマージしたもの**
  - #4 NX取り込みの時刻を台帳のタイムゾーンに合わせる（一時スプシのタイムゾーンを台帳に合わせ、台帳は Asia/Tokyo に固定）
  - #5 打ち間違いの許可日（列の位置で読む）・釜山のコンテナ別数量（「40：N」をサイズ別に割り当て）・配達先を配達先マスタのコードに（別名列）
  - #6 品目なしの要確認は、便に品目が1つも無いときだけ付ける
  - #7 No.が空の便は取り込まない、NX の文字の列を書式なしテキストにする（先頭の0が消えない）
  - #8 会計区分を仕入先×種別で決める（種別マスタの右端に仕入先コード列）。初期設定はマスタの右端に足した見出しを自動で入れる
  - #9 確定明細の明細IDを変えたら古い入荷予定を消す、14日ルールを候補ありの行にも広げる、`CUTOVER_DATE` より前の出荷明細は14日ルールから外す
  - #10 見出し行から始まる編集も処理する、ロックが取れなかった編集は後回しで処理する
  - #11 移行で終わっている行を移さないルール（未納品・納期・取消・種別の推定）
  - #12 発注日も稟議APも空の行は、移行の管理No.ごとに別の発注にする
  - #13 入荷予定をコンテナ（出荷明細1行）ごとに作る（入荷シートの右端に出荷明細ID列）
  - #15 種別マスタを編集したら入力済みの会計区分を引き直す、種別マスタの仕入先コードは仕入先マスタからプルダウンで選ぶ、切替チェックリストを書き直した
  - #16 NX の納品確認日を便に保存し（便の右端に納品確認日列）、届いた便を V_輸送中 から外す。2026-12-02 の再取り込みで蛇口発 No.1〜11 が納品済になり、V_輸送中 は41便→30便
  - #18 第2段階の設計書と実装計画（`docs/superpowers/specs/2026-12-02-phase2-input-screens-and-morning-alerts-design.md`・`docs/superpowers/plans/2026-12-02-phase2-input-screens-and-morning-alerts.md`）。実装は切替のあと
  - #19 納期予定月がスプシで日付に変わっていても月ごとに分ける（予行演習3で V_発注残 の月見出しが 2026/00 になっていた）。納期予定月は文字の列にした
- **保留した軽微な指摘**：`docs/rulings.md` の「Final: minor (deferred)」8件はすべて resolved。会計区分の追加で出た deferred 2件も 2026-12-02 に直した（種別マスタを編集すると入力済みの会計区分を引き直す、種別マスタの仕入先コードは仕入先マスタから選ぶ）
- **マスタ**：配達先マスタに別名列と別名4件。商品マスタの推測で入れた別名（モカリフト／茶色リフト → ELEKILIFT Natural、化粧水ミスト → ダブルCセラムミスト）は、2026-12-02 にまことさんが「合っている」と確認した
- **移行の予行演習3（2026-12-02）**：明細 Yunth 82・Brighte 28・Straine 2 行。照合は3ブランドとも一致（Yunth 7,511,111／Brighte 532,440／Straine 38,500）

## 次にやること（順番どおり）

1. **商品担当に確認依頼を回す（まことさん）**：上の「商品担当への確認依頼」を共有し、旧ヨミ表を直してもらう
2. **04の自動化：めぐさんに確認（まことさん）**：2026-12-02 に 04 のスクリプトを読んだ結果、どちらの関数も入荷タブを読んでおらず、切り替えても壊れない（`docs/04-automation-notes.md`）。メールの下書き・カレンダー登録を今も使っているか、本文に入荷の中身を入れているかをめぐさんに確かめ、答えで付け替えの要否を決める
3. **種別マスタの開発費の会計区分（経理と確認）**：今は「要確認（経理と確認）」。仕入先で変わるなら、仕入先コードを書いた行を足す（空欄の行が全仕入先の既定）
4. **予行演習4**：旧ヨミ表が直ったら、本番台帳の新しいコピーで「移行」を実行し、確認依頼の A・B・C が減ったか、照合が一致するかを見る。本番の台帳では実行しない
   - 移す行は実行した月で変わる（納期が移行月より前の行は移さない）。切替の直前に、先月が納期の行が本当に届いたかを確かめる
   - LOEM は手入力
5. **切替**：`docs/cutover-checklist.md`（切替日はまことさんが決める）。切替日にスクリプトプロパティ `CUTOVER_DATE` を入れる
6. **第2段階**（入力画面の Web アプリ・毎朝の Slack 通知）：実装は 2026-12-03 にブランチ `feat/phase2` で済ませた（計画のタスク1〜10）。マージしても、最初のデプロイ・担当マスタ・Webhook を入れるまでは本番の動きは変わらない（毎朝の通知は Webhook が空なら送らない）。出す手順は `cutover-checklist.md` の「第2段階を出す」。切替の前に、担当マスタの中身（誰がどのブランドか、Slack のメンバーID）と、Slack のチャンネル・Incoming Webhook を用意しておく

## 踏んだ地雷（同じことをしない）

- `clasp create-script` が `src/appsscript.json` を初期状態で上書きし、Drive v2 とタイムゾーンが消えた（「Drive is not defined」）。deploy にマニフェスト確認を入れてある
- ローカルで `clasp push` しない。反映は main へのマージだけ
- GASは全ファイルが1つのグローバルスコープ。トップレベル関数名の重複は `tests/gas-scope.test.js` が検出する
- Drive v2 の `Files.copy` で xlsx を変換するには `{ convert: true }` が要る
- NX取り込みと移行は台帳の所有者（OWNER_EMAIL）しか実行できない
- 台帳が太平洋時間の設定だったとき、取り込みの日時と文字の日付が17時間ずれた。台帳は Asia/Tokyo に固定してある（#4）。シートに書いた日時は、あとからタイムゾーンを変えても直らない
- 移行は台帳に書き込む。予行演習は必ず台帳のコピーで行う（本番で実行すると、本番の移行が「移行済み」で止まる）。コピーは Drive の「コピーを作成」で作るとスクリプトも付いてくる
- 2026-12-02 の予行演習3で、コピーと取り違えて本番の台帳で移行してしまった。2026-12-03 に控え（【控え】統合台帳 2026-12-03 移行取り消し前）を取ってから、本番の発注明細入力・発注・入荷・支払・移行ログの値を消して戻した。それ以降、移行は最初に台帳の名前と本番かコピーかを出し、本番では「本番」と打たないと進まない
- 旧ヨミ表は日々更新される。予行演習の数字は、実行した日とヨミ表の中身で変わる
- 手元の gh は 2.45.0 で、`gh pr edit` が GitHub の Projects (classic) 廃止のエラーで失敗する。全体設定で `Bash(gh api *)` と `Bash(gh pr merge *)` が禁止されているので、Claude は PR の名前を変えられず、マージもできない（マージはまことさん）
- 「NX取り込み」と「ビュー更新」を続けて押すと、ロックが取れず「ほかの処理が実行中です」で取り込みが止まる。少し待って押し直す
- PR のブランチは、PR がマージ済みかを確かめてから消す（マージ前に消すと PR が自動で閉じる）
- マージ済みの PR のブランチに push しても main には入らない（#14 のあとに push した 04 の調査結果が抜けていた）。追加の変更は新しいブランチ・新しい PR で出す
- 並列作業（orca-team-dispatch-task）の PR は、依頼ファイルの1行目がそのまま PR 名になる。依頼ファイルの1行目には改修内容のタイトルを書く
- WSL から `/mnt/c` が見えなくなったら `sudo mount -t drvfs C: /mnt/c`
- `C:\Users\mogawa\procurement-ledger-clasp`（最初の置き場所）と WSL の `~/procurement-ledger-clasp` は古いコピー。使わない

## 業務上の前提（コードに効いているもの）

- NXの便は「発地＋表の便番号」で識別（H B/L が後から付く便があるため）
- IMINE のヨミ表「支払い前金」の「11/4送金：26,400箱」は入荷ではなく送金記録 → 支払として移行
- 数量は倉庫で数える単位。外貨の明細は行ごとに換算レートを持つ
- 対象は Yunth・Brighte・Straine・LOEM。PROTEIN は 04 に残す
- LOEM のヨミ表（2026-12-03 に見つけた）は未納品の列がなく、分納の状況はメモの文章（「残り2680」「一部到着」など）にしかないので、自動で移行しない。終わっていなさそうな12行を確認依頼の区分 E に入れ、LOEM の担当に残数を書いてもらい、切替で手で入れる
- 入荷はすべて倉庫でめぐさんが記録、支払実績は商品担当が書く
- 入荷予定はコンテナ（出荷明細1行）ごと
- 質問はまことさんに選択肢形式で、日本語で聞く
