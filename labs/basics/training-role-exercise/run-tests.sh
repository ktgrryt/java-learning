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

check '3人' '3
M 田中 500000
E 佐藤 400000
S 鈴木 300000' '田中 管理職 支給 550000
田中は研修を企画
佐藤 先輩 支給 400000
佐藤は研修を担当
鈴木 一般 支給 300000
合計 1250000
研修できる人 2人'
check '一般だけ' '1
S x 100' 'x 一般 支給 100
合計 100
研修できる人 0人'
check '賞与が切り捨てられる' '1
M A 105' 'A 管理職 支給 115
Aは研修を企画
合計 115
研修できる人 1人'
check '給与 0' '2
M B 0
E C 0' 'B 管理職 支給 0
Bは研修を企画
C 先輩 支給 0
Cは研修を担当
合計 0
研修できる人 2人'
check '賞与が 0 になる' '1
M D 9' 'D 管理職 支給 9
Dは研修を企画
合計 9
研修できる人 1人'
check '先輩が2人' '3
E p 1
E q 2
S r 3' 'p 先輩 支給 1
pは研修を担当
q 先輩 支給 2
qは研修を担当
r 一般 支給 3
合計 6
研修できる人 2人'
check '4人' '4
S a 1000
M b 1000
E c 500
M d 505' 'a 一般 支給 1000
b 管理職 支給 1100
bは研修を企画
c 先輩 支給 500
cは研修を担当
d 管理職 支給 555
dは研修を企画
合計 3155
研修できる人 3人'

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '期待と違うところがあります。最初の NG から直してください。'
exit 1
