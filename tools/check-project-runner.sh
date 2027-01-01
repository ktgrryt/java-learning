#!/usr/bin/env bash
# Java/project runnerの実行隔離と、子プロセス回収を回帰検査する。
set -euo pipefail

cd "$(dirname "$0")/.."

# shellcheck source=build.sh
source tools/build.sh
jq_build

mkdir -p build/tools
"$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 \
  -cp build/classes -d build/tools tools/JavaRunnerCheck.java tools/ProjectRunnerCheck.java
# 監視ツールや社内の設定が入ったPCと同じ条件にする（→ JvmOptions.java）
export JAVA_TOOL_OPTIONS=-Djq.check=1.0 _JAVA_OPTIONS=-Djq.check=2.0
"$JQ_JAVA" -cp build/classes:build/tools JavaRunnerCheck
# LANGの無い環境（IDEやサービスからの起動）でも日本語の出力が壊れないことまで見る。
env -u LC_ALL -u LC_CTYPE LANG=C "$JQ_JAVA" -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 \
  -cp build/classes:build/tools ProjectRunnerCheck
