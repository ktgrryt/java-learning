#!/usr/bin/env sh
# Native Imageをコンテナの中で作り、起動して、ビルド・起動の時間とメモリを出す。手元で試すためのもので、採点はしない。
#
#   ./run-native-lab.sh                                  … Docker（無ければPodman）で試す
#   JQ_CONTAINER_RUNTIME=podman ./run-native-lab.sh      … 使うほうを選ぶ
#   JQ_LAB_PORT=18081 ./run-native-lab.sh                … ポートを変える（既定は18080）
set -u
cd "$(dirname "$0")" || exit 1

port="${JQ_LAB_PORT:-18080}"
base_url="http://127.0.0.1:$port"
container_name="jq-quarkus-native-$$"
image_name="jq-quarkus-native:$$"
builder_image=quay.io/quarkus/ubi9-quarkus-mandrel-builder-image:jdk-21
micro_image=quay.io/quarkus/ubi9-quarkus-micro-image:2.0
work=target/native-lab

ng() { printf 'NG  %s\n' "$1"; exit 1; }
ok() { printf 'OK  %s\n' "$1"; }

# 無いまま進むと「Native Imageを作れませんでした」で止まり、コードの問題に見える。
command -v javac >/dev/null 2>&1 \
  || ng 'JDKが見つかりません。JDK 21以降をインストールし、PATHへ追加してください'
command -v mvn >/dev/null 2>&1 \
  || ng 'Mavenが見つかりません。Maven 3.9以降をインストールし、mvnをPATHへ追加してください'

# DockerとPodmanのどちらでも動かす（labs/jdbc/resource-exercise などのlabと同じ選び方）。
runtime="${JQ_CONTAINER_RUNTIME:-}"
if [ -z "$runtime" ]; then
  if docker version --format '{{.Server.Version}}' >/dev/null 2>&1; then
    runtime=docker
  elif podman info --format '{{.Host.OS}}' >/dev/null 2>&1; then
    runtime=podman
  fi
fi
case "$runtime" in
  docker|podman) ;;
  *) ng 'DockerまたはPodmanへ接続できません。先に起動してください' ;;
esac

# 大きなダウンロードを黙って始めないように、無いイメージは取得のコマンドを見せて止まる。
for image in "$builder_image" "$micro_image"; do
  "$runtime" image inspect "$image" >/dev/null 2>&1 \
    || ng "イメージがありません。先に取得してください: $runtime pull $image"
done

cleanup() {
  "$runtime" rm -f "$container_name" >/dev/null 2>&1 || true
  "$runtime" image rm "$image_name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

mkdir -p "$work"
# 前に作った実行ファイルが残っていると、ビルドに失敗しても古いほうで動いてしまう。
rm -f target/*-runner

# nativeビルドは `quarkus.native.enabled` を直接渡して有効にする。`-Dnative` はpomの
# `native` プロファイルを起こすための名前にすぎず、プロファイルが消えると**mvnは成功したまま
# JVMのjarだけを作る**。プロファイルの有無に左右されない書き方にしておく。
echo 'Native Imageを作っています（初回は数分かかります）...'
started_at=$(date +%s)
if ! mvn -q package -DskipTests -Dquarkus.native.enabled=true \
    -Dquarkus.native.container-build=true \
    -Dquarkus.native.container-runtime="$runtime" \
    -Dquarkus.native.builder-image="$builder_image" \
    -Dquarkus.native.builder-image.pull=never >"$work/native-build.log" 2>&1; then
  tail -100 "$work/native-build.log"
  ng 'Native Imageを作れませんでした（上の記録を見てください）'
fi
build_seconds=$(($(date +%s) - started_at))
find target -maxdepth 1 -type f -name '*-runner' -perm -111 | grep -q . \
  || ng '実行ファイル（target/*-runner）ができていません'
ok "実行ファイルを作りました: ビルド ${build_seconds}秒"

if ! "$runtime" build --pull=false -f Dockerfile.native-micro -t "$image_name" . >"$work/image-build.log" 2>&1; then
  tail -100 "$work/image-build.log"
  ng '実行ファイルを入れたコンテナイメージを作れませんでした'
fi
if ! javac --release 21 -encoding UTF-8 -d "$work/classes" NativeProbe.java >"$work/probe-compile.log" 2>&1; then
  cat "$work/probe-compile.log"
  ng 'NativeProbe.java をコンパイルできませんでした'
fi
if ! "$runtime" run -d --name "$container_name" --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
    --cap-drop ALL --security-opt no-new-privileges -p "127.0.0.1:$port:8080" \
    "$image_name" >"$work/container.log" 2>&1; then
  cat "$work/container.log"
  ng "コンテナを起動できませんでした（ポート${port}が使用中なら、JQ_LAB_PORT で変えてください）"
fi

ready=0
attempt=0
while [ "$attempt" -lt 30 ]; do
  if java -cp "$work/classes" NativeProbe wait "$base_url" >/dev/null 2>&1; then ready=1; break; fi
  attempt=$((attempt + 1))
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  "$runtime" logs "$container_name" 2>&1 | tail -100
  ng '30秒待っても応答がありません'
fi

"$runtime" logs "$container_name" 2>&1 | grep 'started in' || true
printf 'メモリ: %s\n' "$("$runtime" stats --no-stream --format '{{.MemUsage}}' "$container_name" 2>/dev/null || echo '測れませんでした')"

java -Dstdout.encoding=UTF-8 -cp "$work/classes" NativeProbe verify "$base_url" || exit 1
ok 'コンテナを片づけて終わります'
