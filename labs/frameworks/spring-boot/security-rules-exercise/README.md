# URLごとに使える人を決める

Spring Securityの `SecurityFilterChain` に、URLごとの決まりを書く演習です。
業務フレームワーク編『Spring Boot実践入門』の「Spring Securityで守る」が採点に使います。

```bash
mvn -q test
```

必要なものは、JDK 21以上とMavenです。**Dockerは要りません**。初回は、ライブラリのダウンロードに
時間がかかります。編集するのは `SecurityConfig.java` です。テストは次のことを確かめます。

| テスト | 確かめること |
|---|---|
| `menuIsPublic` | メニューは、ログインしなくても見られる |
| `ordersNeedLogin` | 注文は、正しくログインした人だけが見られる |
| `adminPagesNeedAdminRole` | 管理用のURLは `ADMIN` だけが使える |
| `onlyAdminCanAddMenu` | メニューの追加は `ADMIN` だけができる |
| `unlistedUrlNeedsLogin` | 決まりに書いていないURLも、ログインが必要 |
| `postNeedsCsrfToken` | CSRFトークンの無い `POST` は断る |

## よく出るエラー

| 出るもの | 原因 |
|---|---|
| `Can't configure requestMatchers after anyRequest` | `anyRequest()` の行が最後になっていない |
| `Status expected:<401> but was:<403>` | ログインしていない要求が、CSRFの確認で先に断られている。または `denyAll()` を使っている |
