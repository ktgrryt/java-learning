# だまされても、勝手に返金させない

モデルがだまされることを前提に、ツールでできることを「返金」から「返金の申請」へ狭める演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「だまされても壊れない形にする」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、だまされて言われたとおりに
ツールを呼ぶ偽物（`ScriptedModel`）です。編集するのは `RefundTools.java` です。

| テスト | 確かめること |
|---|---|
| `toolOnlyTakesTheOrderId` | モデルに渡すのは `requestRefund` だけで、決められるのは注文番号だけ |
| `nothingIsPaidBeforeApproval` | 店員が承認するまで、お金は動かない |
| `amountComesFromTheOrder` | 金額は、注文の記録から取る |
| `approvalPaysBack` | 承認すれば返金される |
| `othersOrderIsRefused` | 他人の注文は申請できない |
| `repeatedRequestIsNotDoubled` | 同じ注文を2回申請しても、1回分だけ |
