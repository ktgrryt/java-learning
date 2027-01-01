# Spring Data JPAで注文を探す

Repositoryのインターフェースに検索を宣言し、`OrderSearch` から呼ぶ演習です。
業務フレームワーク編『Spring Boot実践入門』の「Spring Data JPAとトランザクション」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**Dockerは要りません**。初回は、ライブラリのダウンロードに
時間がかかります。編集するのは `OrderRepository.java` と `OrderSearch.java` です。テストは次のことを確かめます。

| テスト | 確かめること |
|---|---|
| `statusIsFilteredInIdOrder` | 状態で絞り、番号の順に並ぶ |
| `latestOrdersComeFirst` | 新しい日付から、指定した件数だけ返る |
| `sameDayOrdersAreInDescendingIdOrder` | 同じ日の注文の順番も決まっている |
| `filteringIsDoneByTheDatabase` `onlyRequestedNumberIsLoaded` | 要る注文だけをDBから読んでいる |
| `totalsAreGroupedByCustomer` `totalsAreCalculatedByTheDatabase` | 顧客ごとの合計を、DBに計算させている |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| `No qualifying bean of type 'cafe.order.OrderRepository'` | `JpaRepository` を継承していない |
| `No property '…' found for type 'CafeOrder'` | メソッドの名前に、Entityに無いフィールド名がある |
| `ApplicationContext failure threshold (1) exceeded` | 起動に失敗した。原因は、最初に落ちたテストの `Caused by` に出る |
