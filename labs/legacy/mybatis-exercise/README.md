# MyBatisの検索を安全に直す

本番運用・セキュリティ編『古いシステムを読んで移す』のレッスン「MyBatisのSQLを読んで直す」が採点に使います。

本物のMyBatisと、メモリ上で動くデータベースのH2を使います。必要なものはJDK 21以上とMavenです。
初回の `mvn test` はライブラリのダウンロードに時間がかかります。Dockerは要りません。

編集するのは `src/main/resources/cafe/legacy/OrderMapper.xml` だけです。

| ファイル | 役割 |
|---|---|
| `OrderMapper.xml` | **編集する。** 検索のSQL（TODO ①〜③） |
| `OrderMapper.java` | 参照専用。呼び出す側が使うインターフェース |
| `OrderSearch.java` | 参照専用。検索画面で入力された条件 |
| `OrderMapperTest.java` | 参照専用。8つの検索で確かめる |

```bash
cd labs/legacy/mybatis-exercise
mvn -q test
```
