#!/usr/bin/env bash
#
# 新旧の請求書へ同じ注文を渡し、結果が1件も違わないことを確かめる。
#
#   ./run-tests.sh            … src/ をそのまま検査する（画面から提出したときと同じ）
#   ./run-tests.sh reference  … 模範解答を重ねて検査する
set -uo pipefail

LAB_DIR="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cp -R "$LAB_DIR/src" "$LAB_DIR/test" "$WORK/"
[[ "${1:-}" == "reference" ]] && cp -R "$LAB_DIR/reference/src/." "$WORK/src/"
cd "$WORK"

# OldInvoice は古い書き方なので、警告は出さない（-nowarn と -Xlint:none）
if ! javac -J-Duser.language=ja -J-Dstderr.encoding=UTF-8 -encoding UTF-8 -nowarn -Xlint:none -d out \
    $(find src test -name '*.java') > javac.log 2>&1; then
  echo '  NG   コンパイルできません。1件目のエラーの「ファイル名:行番号」を見てください'
  head -12 javac.log | sed 's/^/       /'
  exit 1
fi
echo '  OK   コンパイルできました'

# 新しい請求書には、古いクラスを残さない
if grep -nE '\b(SimpleDateFormat|Calendar|Vector|Hashtable|StringBuffer|OldInvoice)\b' src/cafe/invoice/NewInvoice.java \
    | grep -vE '^[0-9]+:\s*(//|\*|/\*)' > old.log; then
  echo '  NG   NewInvoice に、古いクラスが残っています'
  head -5 old.log | sed 's/^/       /'
  fail=1
else
  echo '  OK   NewInvoice に、古いクラスが残っていません'
  fail=0
fi

java -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp out CompareOldAndNew || fail=1

echo
if [[ "$fail" -eq 0 ]]; then
  echo '新旧の結果が、すべて同じになりました。'
  exit 0
fi
echo '違いのあった1件目を読み、OldInvoice のどの行の動きかを探してください。'
exit 1
