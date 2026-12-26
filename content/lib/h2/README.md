# 同梱しているH2 Database Engine

SQLを書く問題（`"type": "sql"`）の実行と採点に使う、本物のデータベースです。
学習者の手元に何も用意しなくても動くように、jarをそのまま置いています。
Java Caféで唯一の、第三者が作ったjarです。中身は変更していません。

| 項目 | 内容 |
|---|---|
| 版 | 2.5.252 |
| 入手元 | Maven Central `com.h2database:h2:2.5.252` |
| SHA-1 | `993ba74eafa574df15f4809f8082a12f67cad34b`（Maven Centralの公開値と一致） |
| ライセンス | MPL 2.0 または EPL 1.0（どちらかを選べます） |
| ライセンス本文・ソースコード | https://h2database.com/html/license.html / https://github.com/h2database/h2database |

## 版を上げるとき

1. Maven Centralからjarを取り、公開されているSHA-1と一致することを確かめる
2. 古いjarを消して置き換え、上の表を直す（`SqlRunner` は、このフォルダの `h2-*.jar` を探します）
3. `./tools/check-sql-runner.sh` と `./tools/verify-solutions.sh --only 46-` を通す
   （実行計画の文面や、エラー番号の扱いが変わることがあります）
