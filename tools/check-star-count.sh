#!/usr/bin/env bash
# 教材の問題がすべて必須で★が1つずつ付くこと、いまの教材に無い問題を★に数えないこと、
# 問題が増えても制覇した章の報酬が下がらないことを回帰検査する。
set -euo pipefail

cd "$(dirname "$0")/.."
source tools/build.sh
jq_build

mkdir -p build/tools
"$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 \
  -cp build/classes -d build/tools tools/StarCountCheck.java
"$JQ_JAVA" "${JQ_UTF8[@]}" -cp build/classes:build/tools StarCountCheck
