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

check '3人（1人が範囲外）' '3
田中 95
佐藤 72
鈴木 -1' '田中 A
佐藤 B
鈴木 範囲外: -1
評価 {A=1, B=1}
最高 95
最低 72
無効 1'
check '1人だけ満点' '1
sato 100' 'sato A
評価 {A=1}
最高 100
最低 100
無効 0'
check '全員範囲外' '2
H -5
I 200' 'H 範囲外: -5
I 範囲外: 200
評価 {}
最高 なし
最低 なし
無効 2'
check '境界の点数' '3
E 60
F 59
G 0' 'E C
F D
G D
評価 {C=1, D=2}
最高 60
最低 0
無効 0'
check '101 は範囲外' '2
B 101
C 90' 'B 範囲外: 101
C A
評価 {A=1}
最高 90
最低 90
無効 1'
check '4人' '4
J 70
K 69
L 61
M 45' 'J B
K C
L C
M D
評価 {B=1, C=2, D=1}
最高 70
最低 45
無効 0'
check '5人' '5
a 100
b 90
c 89
d 70
e 0' 'a A
b A
c B
d B
e D
評価 {A=2, B=2, D=1}
最高 100
最低 0
無効 0'

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '期待と違うところがあります。最初の NG から直してください。'
exit 1
