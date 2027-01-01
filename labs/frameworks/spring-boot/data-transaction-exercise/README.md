# @Transactionalの範囲を直す

「全部成功するか、全部元のまま」になっていない `OrderService` を直す演習です。
業務フレームワーク編『Spring Boot実践入門』の「Spring Data JPAとトランザクション」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**Dockerは要りません**。初回は、ライブラリのダウンロードに
時間がかかります。編集するのは `OrderService.java` です。テストは次のことを確かめます。

| テスト | 確かめること |
|---|---|
| `paySavesOneOrder` | 1件だけの支払いが、今までどおり動く |
| `payAllSavesEveryOrder` | 全部が支払い済みになる |
| `payAllRollsBackWhenAnOrderIsMissing` | 途中で失敗したら、1件も支払い済みにならない |
| `cancelAllSavesEveryOrder` | 全部が取り消される |
| `cancelAllRollsBackWhenAnOrderIsShipped` | 発送済みがあれば、1件も取り消されない |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| `expected: <PAID> but was: <NEW>` | トランザクションの外で値を変えている。保存されない |
| `expected: <NEW> but was: <CANCELLED>` | 例外が出たのに、手前の変更が確定している |
