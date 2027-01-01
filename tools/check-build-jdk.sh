#!/usr/bin/env bash
# build.shのJDK選び（版の読み取りと、警告に使うsecurity baseline判定）を検査する。
set -euo pipefail

cd "$(dirname "$0")/.."

# shellcheck source=build.sh
source tools/build.sh

fail() { echo "$1" >&2; exit 1; }

# baselineの数字は build.sh だけが持つ。ここへ書き写さず、表から境目の版を作る
newest=0
for baseline in "${JQ_JDK_BASELINES[@]}"; do
  feature="${baseline%%.*}"
  update="${baseline##*.}"
  newest="$feature"
  for version in "$baseline" "$baseline+7" "$baseline.1" "$feature.0.$((update + 1))"; do
    jq_jdk_meets_security_baseline "$version" || fail "受け付けるべきJDKを拒否しました: $version"
  done
  for version in "$feature" "$feature.0.$((update - 1))"; do
    ! jq_jdk_meets_security_baseline "$version" || fail "古いJDKを受け付けました: $version"
  done
done
jq_jdk_meets_security_baseline "$((newest + 1))" || fail "表より新しいJDKを拒否しました"
for version in 20.0.2 22.0.2 24.0.2 invalid; do
  ! jq_jdk_meets_security_baseline "$version" || fail "更新が終わったJDKを受け付けました: $version"
done

# JAVA_TOOL_OPTIONS があると、javac は版の前に「Picked up …」を出す
expected="$(env -u JAVA_TOOL_OPTIONS -u _JAVA_OPTIONS "$JQ_JAVAC" -version 2>&1 | awk '{print $2}')"
actual="$(JAVA_TOOL_OPTIONS=-Djq.check=1 _JAVA_OPTIONS=-Djq.check=2 jq_javac_version "$JQ_JAVAC")"
[[ "$actual" == "$expected" ]] \
  || fail "JAVA_TOOL_OPTIONS があるとJDKの版を読めません: '$actual'（正しくは '$expected'）"

echo "JDKの版の読み取りと security baseline: すべて合格"
