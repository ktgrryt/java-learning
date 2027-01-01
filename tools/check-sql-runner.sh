#!/usr/bin/env bash
# SQL問題の実行役（同梱のH2）を回帰検査する。
# 結果の見せ方・制約の判定・確定していない変更・よくある書き間違いの案内を、実際に動かして確かめる。
set -euo pipefail

cd "$(dirname "$0")/.."

# shellcheck source=build.sh
source tools/build.sh
jq_build

mkdir -p build/tools
"$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 \
  -cp build/classes -d build/tools tools/SqlRunnerCheck.java
"$JQ_JAVA" "${JQ_UTF8[@]}" -cp build/classes:build/tools SqlRunnerCheck
