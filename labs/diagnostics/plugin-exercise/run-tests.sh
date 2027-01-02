#!/usr/bin/env bash
#
# アプリとプラグインを別々にコンパイルし、プラグインをJARにしてアプリから読ませる。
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

compile() {
  if ! javac -J-Duser.language=ja -encoding UTF-8 -g -d "$1" $(find "$2" -name '*.java') > javac.log 2>&1; then
    echo '  NG   コンパイルできません。1件目のエラーの「ファイル名:行番号」を見てください'
    head -12 javac.log | sed 's/^/       /'
    exit 1
  fi
}
compile out/plugin src/plugin
compile out/app src/app
jar --create --file plugin.jar -C out/plugin .
echo '  OK   アプリとプラグインをコンパイルできました'

actual="$(java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp out/app cafe.Shop plugin.jar 2>&1)"

fail=0
check() {
  if grep -qxF "$2" <<< "$actual"; then
    printf '  OK   %s\n' "$1"
  else
    printf '  NG   %s\n       期待する行: %s\n' "$1" "$2"
    fail=1
  fi
}
check 'アプリは自分のFormat（バージョン1）を使う' 'アプリ: ブレンド 500円 [Format 1]'
check 'アプリとプラグインが、同じ約束（Drink）を見ている' '約束が同じ: true'
check 'プラグインは自分のFormat（バージョン2）を使う' 'プラグイン: ラテ 1,200円（税込み） [Format 2]'

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'すべて期待どおりです。'
  exit 0
fi
echo '実際の出力:'
head -14 <<< "$actual" | sed 's/^/  /'
exit 1
