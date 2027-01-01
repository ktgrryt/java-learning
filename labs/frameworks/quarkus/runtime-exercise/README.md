# Quarkus JVM runtime exercise

`mvn package`で`target/quarkus-app`を作り、JVMモードで実際に起動する演習です。
固定scriptが動的localhost portを渡し、REST、Validation、SmallRye Health、停止をHTTPで検証します。

編集対象は`GreetingResource.java`、`GreetingReadiness.java`、`application.properties`です。
Native Imageは問題にせず、手元で試す手順を隣の`native-exercise`に置いています。
