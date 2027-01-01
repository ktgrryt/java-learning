#!/usr/bin/env bash
# 事前確認の版判定、必須・任意、ポート検査を回帰確認する。
set -euo pipefail

cd "$(dirname "$0")/.."

# shellcheck source=build.sh
source tools/build.sh
jq_build

mkdir -p build/tools
"$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 \
  -cp build/classes -d build/tools tools/PreflightRunnerCheck.java tools/RunnerPipeCheck.java
"$JQ_JAVA" "${JQ_UTF8[@]}" -cp build/classes:build/tools jq.runner.RunnerPipeCheck
# 監視ツールや社内の設定が入ったPCと同じ条件にする（→ JvmOptions.java）
export JAVA_TOOL_OPTIONS=-Djq.check=1.0 _JAVA_OPTIONS=-Djq.check=2.0
"$JQ_JAVA" "${JQ_UTF8[@]}" -cp build/classes:build/tools PreflightRunnerCheck
