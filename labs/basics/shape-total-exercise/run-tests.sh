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

check '3種類' '3
R 3 4
S 3
T 3 3' '合計 25
平均 8
最小 三角形
三角形の数 1'
check '1つだけ' '1
S 5' '合計 25
平均 25
最小 正方形
三角形の数 0'
check '同じ面積が並ぶ（先が勝つ）' '2
S 4
R 2 8' '合計 32
平均 16
最小 正方形
三角形の数 0'
check '三角形だけ' '2
T 5 5
T 4 3' '合計 18
平均 9
最小 三角形
三角形の数 2'
check '全部 面積 0' '3
R 0 9
S 0
T 0 5' '合計 0
平均 0
最小 四角形
三角形の数 1'
check '平均が切り捨てられる' '3
T 2 2
S 2
R 10 10' '合計 106
平均 35
最小 三角形
三角形の数 1'
check '5つ' '5
R 1 1
S 2
T 6 3
R 2 3
S 1' '合計 21
平均 4
最小 四角形
三角形の数 1'

if ! grep -q 'instanceof' src/Main.java; then
  fail=1
  echo '  NG   三角形の数は、Main.java で instanceof を使って数えてください'
fi

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '期待と違うところがあります。最初の NG から直してください。'
exit 1
