# 生成AIをアプリに組み込む演習

本番運用・セキュリティ編『生成AIをアプリに組み込む』が使う、独立したMavenプロジェクトです。
どれも本物の **LangChain4j 1.26** を使い、モデルだけを偽物（`ScriptedModel`）にしています。
**APIキーも利用料も要りません。** 返事が毎回同じなので、自動テストで確かめられます。

| フォルダ | 内容 |
|---|---|
| [`review-summary-exercise`](review-summary-exercise/README.md) | 呼び出し。指示とデータの分離、出力の上限、途中で切れた返事 |
| [`order-reader-exercise`](order-reader-exercise/README.md) | 文章をrecordで受け取り、値を確かめる |
| [`order-tool-exercise`](order-tool-exercise/README.md) | Javaのメソッドを、ツールとして渡す |
| [`order-owner-exercise`](order-owner-exercise/README.md) | ツールから、他人の注文や内部のエラーを見せない |
| [`manual-search-exercise`](manual-search-exercise/README.md) | 資料を探して根拠にする（RAG） |
| [`refund-approval-exercise`](refund-approval-exercise/README.md) | だまされても、承認なしでは返金しない |

必要なものは、JDK 21以上とMaven 3.9以上です。初回だけ、ライブラリのダウンロードにネットワークを使います。

```bash
cd review-summary-exercise
mvn -q test
```

`reference` は模範解答です。自分で直してから見比べてください。

## 本物のモデルにつなぐ

`pom.xml` に、使う提供元の部品（`langchain4j-anthropic`、`langchain4j-open-ai`、`langchain4j-google-ai-gemini`、
手元で動かす `langchain4j-ollama` など）を足し、`ChatModel` を作るところだけを変えます。
APIキーは、ソースやGitに書かず、環境変数から読みます。利用料がかかるので、先に提供元の画面で上限額を決めてください。
