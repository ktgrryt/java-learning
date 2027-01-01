# 注文を調べるツールを渡す

Javaのメソッドをツールとしてモデルに渡し、結果をモデルへ返すまでをつなぐ演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「ツールを使わせる」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、決まった返事を返す偽物
（`ScriptedModel`）です。編集するのは `OrderTools.java` と `OrderAssistant.java` です。

| テスト | 確かめること |
|---|---|
| `modelSeesTheTool` | ツールの名前・説明・引数の説明が、モデルに渡る |
| `resultGoesBackToTheModel` | ツールの結果が、モデルへ戻る |
| `missingOrderIsExplained` | 無い注文は、無いと伝える |
| `endlessCallsAreStopped` | モデルが呼び続けても、5往復で止まる |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| 自分のプロジェクトへ写すと、引数が `null` になる | `-parameters` を付けずにコンパイルしている。この演習の `pom.xml` には `<parameters>true</parameters>` がある。`@P(name = "…", value = "…")` で名前を書いてもよい |
