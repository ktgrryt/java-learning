# 他人の注文を、ツールから見せない

ツールの引数から「誰の注文か」を外し、ログインした人の名前をアプリから渡す演習です。
本番運用・セキュリティ編『生成AIをアプリに組み込む』の「ツールを使わせる」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**APIキーも利用料も要りません**。モデルは、決まった返事を返す偽物
（`ScriptedModel`）です。編集するのは `OrderTools.java` と `OrderAssistant.java` です。

| テスト | 確かめること |
|---|---|
| `myOrderIsVisible` | 自分の注文は調べられる |
| `modelCannotChooseTheCustomer` | 利用者の名前が、モデルの決める引数に入っていない |
| `othersOrderLooksMissing` | 他人の注文は、無い注文と同じ返事になる |
| `pretendingToBeAnotherCustomerDoesNotWork` | モデルが名前を足してきても、効かない |
| `internalErrorIsNotSentToTheModel` | 例外のメッセージが、モデルへ渡らない |
