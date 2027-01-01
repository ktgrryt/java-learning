# 他人の注文を見せない

ログインした人の注文だけを返し、削除を `ADMIN` に限る演習です。
業務フレームワーク編『Spring Boot実践入門』の「Spring Securityで守る」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**Dockerは要りません**。初回は、ライブラリのダウンロードに
時間がかかります。編集するのは `OrderController.java` です。テストは次のことを確かめます。

| テスト | 確かめること |
|---|---|
| `listShowsOnlyMyOrders` | 一覧には、自分の注文だけが出る |
| `userParameterCannotChangeTheOwner` | `?user=` を付けても、他人の一覧にならない |
| `myOrderIsVisible` | 自分の注文は1件ずつ見られる |
| `othersOrderLooksMissing` | 他人の注文は、無い注文と同じ `404` になる |
| `userCannotDelete` | `USER` の削除は `403` で、注文は残る |
| `adminCanDelete` | `ADMIN` は削除できる |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| 一覧で `Status expected:<200> but was:<400>` | 必須の `?user=` を、まだ受け取ろうとしている |
| `Status expected:<403> but was:<204>` | 削除に `@PreAuthorize` が無い |
