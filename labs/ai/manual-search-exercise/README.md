# マニュアルを根拠に答える

近い文章を探してモデルに渡す仕組み（RAG）に、見てよい人の絞り込み・近さの下限・出典を足す演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「社内の資料を根拠に答える（RAG）」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、決まった返事を返す偽物
（`ScriptedModel`）、文章を数に変える部品は、言葉の有無だけを見る偽物（`KeywordEmbeddings`）です。
編集するのは `ManualAssistant.java` です。

| テスト | 確かめること |
|---|---|
| `answersWithSource` | 見つけた文章をモデルに渡し、出典を付ける |
| `unrelatedTextIsNotSent` | 近くない文章は渡さない |
| `customerNeverSeesStaffDocument` | 客の質問では、店員向けの資料を使わない |
| `staffCanReadStaffDocument` | 店員なら使える |
| `unknownTopicDoesNotCallTheModel` | 根拠が無ければ、モデルを呼ばずに断る |
| `twoSources` / `sameSourceIsShownOnce` | 出典が複数でも、同じ名前は1回だけ出す |
