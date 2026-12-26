#!/usr/bin/env bash
# AIツールの作業フォルダを起動時に消す処理が、それ以外に触れないことを検査する。
# 一時ディレクトリで動かすので、手元のファイルは使わない。
set -euo pipefail

cd "$(dirname "$0")/.."

# shellcheck source=build.sh
source tools/build.sh
jq_build

mkdir -p build/tools
"$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 \
  -cp build/classes -d build/tools tools/TempCleanupCheck.java
"$JQ_JAVA" -cp build/classes:build/tools jq.TempCleanupCheck
