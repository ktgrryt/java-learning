# 文章から注文を読み取り、値を確かめる

AIサービスのインターフェースを宣言して、文章をJavaのrecordで受け取り、値を確かめてから使う演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「決まった形で受け取り、値を確かめる」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、決まった返事を返す偽物
（`ScriptedModel`）です。編集するのは `OrderReader.java` です。

| テスト | 確かめること |
|---|---|
| `readsAnOrder` | 正しいJSONなら、注文を返す |
| `sendsInstructionAndText` | 指示と、お客さまの文章の両方を渡している |
| `sentenceInsteadOfJson` / `unknownSize` | 決まった形で返らなければ、空にする |
| `nullReply` | 返事が `null` だけでも落ちず、空にする |
| `missingSize` / `missingCount` | 項目が抜けていたら、空にする |
| `itemNotOnTheMenu` / `countOutOfRange` | 形が正しくても、値がおかしければ空にする |
| `countAtTheEdge` | 1個と20個は受け付ける |
| `outageIsNotHidden` | 接続の失敗は、例外のまま伝える |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| `package ... UserMessage is ambiguous` | `data.message` と `service` の両方を `*` で取り込んでいる。注釈は `service` のほう |
| `missingCount` だけが失敗する | `int` は、JSONに項目が無いと `0` になる。例外は出ない |
