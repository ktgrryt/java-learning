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

check '3通り' '3
5 200 -3' 'OK 10
検査 大きすぎます: 200
非検査 マイナスです: -3'
check '境界' '2
100 101' 'OK 200
検査 大きすぎます: 101'
check '0 は成功' '1
0' 'OK 0'
check '-1（境界の失敗）' '1
-1' '非検査 マイナスです: -1'
check '2倍される' '1
50' 'OK 100'
check '4件まぜる' '4
1 2 -100 1000' 'OK 2
OK 4
非検査 マイナスです: -100
検査 大きすぎます: 1000'
check '境界を並べる' '3
0 100 -100' 'OK 0
OK 200
非検査 マイナスです: -100'

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '期待と違うところがあります。最初の NG から直してください。'
exit 1
