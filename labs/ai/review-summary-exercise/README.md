# 口コミの要約を、安全に呼び出す

モデルを呼ぶところに、指示とデータの分離・出力の上限・使った量の記録・途中で切れた返事の確認を足す演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「モデルを呼び出す」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、決まった返事を返す偽物
（`ScriptedModel`）です。編集するのは `ReviewSummarizer.java` です。

| テスト | 確かめること |
|---|---|
| `returnsTheSummary` | モデルの返事を、そのまま返す |
| `instructionAndReviewAreSeparateMessages` | 指示と口コミが、別々のメッセージになっている |
| `outputIsLimited` | 出力の上限が300トークンになっている |
| `cutOffSummaryIsNotUsed` | 途中で切れた返事を使わない。使った量は記録する |
| `blankReviewDoesNotCallTheModel` | 空の口コミでは、モデルを呼ばない |
| `usageIsAddedUp` | 使ったトークン数が足されていく |
