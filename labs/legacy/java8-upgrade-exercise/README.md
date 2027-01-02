# Java 8のころのコードを、いまのJavaで動かす

本番運用・セキュリティ編『古いシステムを読んで、移す』のレッスン「Java 8のアプリを、Java 21で動かす」が
採点に使います。必要なのはJDKだけで、Maven・Docker・ネットワークは要りません。

Java 8では動いていた3つのクラスが、いまのJDKではそれぞれ違う形で失敗します。

| ファイル | 何が起きるか | いつ気づくか |
|---|---|---|
| `src/cafe/old/TicketCode.java` | `sun.misc.BASE64Encoder` が見つからない | コンパイル |
| `src/cafe/old/NameCheck.java` | `InaccessibleObjectException` が出る | 実行 |
| `src/cafe/old/MenuFile.java` | 文字化けする。例外は出ない | 結果を読んだとき |

`test/UpgradeCheck.java` は直しません。Windows-31J のメニューのファイルも、この中で作ります。

```bash
cd labs/legacy/java8-upgrade-exercise
./run-tests.sh              # いまの src/ を検査する（最初は3つとも失敗します）
./run-tests.sh reference    # 模範解答を重ねて検査する（すべて通ります）
```
