#!/usr/bin/env bash
#
# src の全ファイルをまとめてコンパイルし、入力ごとの出力を確かめる。
#
#   ./run-tests.sh            … src/ をそのまま検査する（画面から提出したときと同じ）
#   ./run-tests.sh reference  … 模範解答を重ねて検査する
set -uo pipefail

LAB_DIR="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cp -R "$LAB_DIR/src" "$WORK/src"
[[ "${1:-}" == "reference" ]] && cp -R "$LAB_DIR/reference/src/." "$WORK/src/"
cd "$WORK"

if ! javac -J-Duser.language=ja -encoding UTF-8 -g -d out src/*.java > javac.log 2>&1; then
  echo '  NG   コンパイルできません。1件目のエラーの「ファイル名:行番号」を見てください'
  head -12 javac.log | sed 's/^/       /'
  exit 1
fi
echo '  OK   全ファイルをコンパイルできました'

fail=0
# check 名前 入力 期待する出力。くわしく見せるのは、最初に失敗した1件だけ
check() {
  local actual
  actual="$(printf '%s\n' "$2" | java -cp out Main 2>&1)"
  if [[ "$actual" == "$3" ]]; then
    printf '  OK   %s\n' "$1"
    return
  fi
  printf '  NG   %s\n' "$1"
  [[ "$fail" -eq 1 ]] && return
  fail=1
  printf '       入力:\n%s\n       期待:\n%s\n       実際:\n%s\n' \
    "$(sed 's/^/         /' <<< "$2")" "$(sed 's/^/         /' <<< "$3")" \
    "$(head -20 <<< "$actual" | sed 's/^/         /')"
}

check '通常の名前' 'Taro' 'Taro'
check '未登録（null）' '-' 'ゲスト'
check '日本語の名前' '花子' '花子'
check '1文字の名前' 'A' 'A'

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '期待と違うところがあります。最初の NG から直してください。'
exit 1
