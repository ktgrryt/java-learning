# 注文と明細をJPAの関連でつなぐ

注文（`CafeOrder`）と明細（`OrderItem`）を、JPAの関連でつなぐ演習です。
Web・Jakarta EE編『Jakarta Persistence (JPA)』の「Entityどうしをつなぐ」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**Dockerは要りません**。本物のJPA実装（Hibernate）を、
メモリ上のデータベースH2で動かします。初回は、ライブラリのダウンロードに時間がかかります。

編集するのは `CafeOrder.java` と `OrderItem.java` の2つです。表の形は `schema.sql` にあります。
テストは次のことを確かめます。

| テスト | 確かめること |
|---|---|
| `addItemKeepsBothSides` | `addItem` で、注文の一覧と、明細が覚える注文の両方がそろう |
| `savingOrderSavesItems` | 注文だけを `persist` すれば、明細も `order_id` 付きで入る |
| `itemsAreReadable` | 読み直した注文から、明細をたどれる |
| `orderIsLazy` | 明細だけを読んだときは、注文をまだ読まない |
| `removedItemIsDeleted` | 一覧から外した明細の行が消える |
| `deletingOrderDeletesItsItems` | 注文を消すと、その注文の明細だけが消える |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| `Table "CAFE_ORDER_ORDER_ITEM" not found` | `mappedBy` が無い。JPAが、2つをつなぐ別の表があると考えている |
| `not-null property references a null or transient value` | 明細の側が、注文を覚えていない。または `orphanRemoval` が無く、外した明細を消せない |
