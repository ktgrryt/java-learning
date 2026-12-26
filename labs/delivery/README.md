# CI・コンテナ・リリースのラボ

## 必要なもの

- JDK 21以降（`ContainerApp` を直接動かすだけならこれだけ）
- コンテナ部分は Docker または Podman
- `ci-maven.yml` を試すときは GitHub Actions が動くリポジトリ

> `ContainerApp` の直接起動は JDK 21.0.8 (IBM Semeru) / macOS 15 で動作確認。コンテナのビルドと実行はこの環境で未確認です。

`ci-maven.yml` は教材用の例なので、リポジトリ直下の `.github/workflows` には置いていません。
自分のプロジェクトへ移すときは、JDKの配布元と版、Maven Wrapperがあるか、与える権限、
キャッシュのキーを確かめてください。

## まずコンテナなしで動かす

`ContainerApp` はJDKだけで起動します。コンテナの前に、アプリ単体の挙動を見ておきます。

```bash
javac --add-modules jdk.httpserver ContainerApp.java
java --add-modules jdk.httpserver ContainerApp
```

別のターミナルで確認します。

```bash
curl http://localhost:8080/health/ready
```

### 成功したらこう出る

```
READY
```

`Ctrl+C`（SIGTERM）を送ると、新規受付を止めてから終了します。

## コンテナで動かす

`ContainerApp.java` と `Dockerfile` は、管理者（root）以外の権限と、書き込み禁止で動かす最小の例です。
Podmanなら `docker` を `podman` に読み替えられます。

```bash
docker build -t java-cafe-container-lab .
docker run --rm --read-only --tmpfs /tmp --memory=256m --cpus=1 -p 8080:8080 java-cafe-container-lab
curl http://localhost:8080/health/ready
docker stop --time=10 <container-id>
```

`curl` が `READY` を返し、`docker stop` が10秒の猶予内に終わることが目安です。

## 確認すること

- **止まり方** … `docker stop --time=10` のあと、新しい受付を止めて、10秒以内に終わるか
- **メモリの上限** … ヒープだけでなく、Metaspaceやスレッドのぶんも合わせて上限に収まるか。
  `--memory=256m` のときに `-Xmx256m` を指定すると、ヒープだけで使い切って落ちやすくなります
  （アプリ内のレッスン「コンテナとJVMの資源を合わせる」と同じ話です）
- **中身の一覧** … イメージの検査とSBOMに、土台のイメージ・JDK・使っているライブラリが出てくるか
- **同じイメージを使い回せるか** … 作り直さず、設定だけを変えて、検証環境から本番へ移せるか
