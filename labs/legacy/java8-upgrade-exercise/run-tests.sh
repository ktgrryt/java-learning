#!/usr/bin/env bash
#
# Java 8時代のクラスを、いまのJDKでコンパイルして動かす。
#
#   ./run-tests.sh            … src/ をそのまま検査する（画面から提出したときと同じ）
#   ./run-tests.sh reference  … 模範解答を重ねて検査する
#
# 1ファイルずつコンパイルする。まとめてコンパイルすると、①が直るまで、②と③の実行時の
# 失敗を見られないため。
set -uo pipefail

LAB_DIR="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cp -R "$LAB_DIR/src" "$LAB_DIR/test" "$WORK/"
[[ "${1:-}" == "reference" ]] && cp -R "$LAB_DIR/reference/src/." "$WORK/src/"
cd "$WORK"

fail=0
for name in TicketCode NameCheck MenuFile; do
  if javac -J-Duser.language=ja -J-Dstderr.encoding=UTF-8 -encoding UTF-8 -d out "src/cafe/old/$name.java" > javac.log 2>&1; then
    printf '  OK   %s.java をコンパイルできました\n' "$name"
  else
    printf '  NG   %s.java をコンパイルできません\n' "$name"
    head -8 javac.log | sed 's/^/       /'
    fail=1
    # 足りないクラスの代わりを置き、ほかのクラスの動きは見られるようにする
    mkdir -p stub/cafe/old
    printf 'package cafe.old;\npublic class TicketCode { public static String encode(String t) { throw new IllegalStateException("コンパイルできていません"); } }\n' > stub/cafe/old/TicketCode.java
    printf 'package cafe.old;\npublic class NameCheck { public static Object countWideSpaces(String t) { throw new IllegalStateException("コンパイルできていません"); } }\n' > stub/cafe/old/NameCheck.java
    printf 'package cafe.old;\npublic class MenuFile { public static Object read(java.io.File f) { throw new IllegalStateException("コンパイルできていません"); } }\n' > stub/cafe/old/MenuFile.java
    javac -encoding UTF-8 -d out "stub/cafe/old/$name.java"
  fi
done

javac -encoding UTF-8 -cp out -d out test/UpgradeCheck.java || exit 1
java -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp out UpgradeCheck || fail=1

echo
if [[ "$fail" -eq 0 ]]; then
  echo 'Java 8のころと同じ結果になりました。'
  exit 0
fi
echo '上の NG を、①から順に直してください。'
exit 1
