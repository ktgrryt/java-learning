# Quarkus Native Imageを手元で試す

採点や★はありません。起動の速さや、はじめに使うメモリを、自分のPCで測ってみたい人のためのラボです。
先に、JVMモードの演習（隣の`runtime-exercise`）を終えておくと比べやすくなります。

## 必要なもの

- JDK 21以降、Maven 3.9以降
- DockerまたはPodman。十分なCPU・メモリ・空き容量（builder imageだけで1GBを超えます）
- 次の2つのimage（scriptは自動で取得しません）

```bash
docker pull quay.io/quarkus/ubi9-quarkus-mandrel-builder-image:jdk-21
docker pull quay.io/quarkus/ubi9-quarkus-micro-image:2.0
```

Podmanを使う場合は `docker` を `podman` に読み替えます。imageは**使う側で取得**します
（Dockerで取得したimageはPodmanからは見えません）。

## 試す

```bash
./run-native-lab.sh
```

コンテナの中でLinux用の実行ファイルを作り、UBI 9 micro imageへ入れて起動し、APIとHealthの答えを
確かめてから、コンテナを片づけます。初回は数分かかります。次の3つが表示されます。

- ビルドにかかった秒数
- `started in` … 起動にかかった時間（Quarkusが出す記録）
- 使っているメモリ

両方が使えるときはDockerを使います。Podmanにしたいときは `JQ_CONTAINER_RUNTIME=podman`、
ポートを変えたいときは `JQ_LAB_PORT=18081` のように、コマンドの前に付けます。

## JVMモードと比べる

```bash
mvn -q package -DskipTests
java -jar target/quarkus-app/quarkus-run.jar
# 別のターミナルで、メモリ（KB）を見る
ps -o rss= -p "$(pgrep -f quarkus-run.jar)"
```

起動したときの `started in` と、メモリ、ビルドの時間を並べて比べます。数字は環境で変わります。
Nativeのほうが起動は速くなりますが、ビルドは長く、長く動かしたときの速さは別に測る必要があります。
どちらを選ぶかは、自分のアプリの使い方で決めます。
