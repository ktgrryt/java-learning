# 15年前の請求書を、結果を変えずに書き直す

本番運用・セキュリティ編『古いシステムを読んで、移す』の章末演習が採点に使います。
必要なのはJDKだけで、Maven・Docker・ネットワークは要りません。

| ファイル | 役割 |
|---|---|
| `src/cafe/invoice/NewInvoice.java` | **編集する。** 新しい請求書 |
| `src/cafe/invoice/OldInvoice.java` | 参照専用。いまの動きの見本 |
| `src/cafe/invoice/Order.java` | 参照専用。注文1件 |
| `test/CompareOldAndNew.java` | 参照専用。新旧へ同じ注文を渡して比べる |

仕様書はありません。`OldInvoice` の動きが、そのまま仕様です。違いがあると、1件目の注文と、
新旧の結果が表示されます。

```bash
cd labs/legacy/invoice-rewrite-exercise
./run-tests.sh              # いまの src/ を検査する（最初は失敗します）
./run-tests.sh reference    # 模範解答を重ねて検査する（すべて通ります）
```
