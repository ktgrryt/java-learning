#!/usr/bin/env sh
set -u

rm -rf out
mkdir -p out/mods/example.tools

fail=0
pass() { printf 'JQ_CHECK\tPASS\t%s\t%s\n' "$1" "$2"; }
bad() { printf 'JQ_CHECK\tFAIL\t%s\t%s\n' "$1" "$2"; fail=1; }
show() {
  [ -s "$2" ] || return 0
  printf '%s\n' "--- $1 ---"
  sed 's/^JQ_CHECK/JQ-CHECK/' "$2"
}

# jlinkは、ふつうJDK同梱のJMODから縮小ランタイムを組み立てる。JDK 24からは、JMODを同梱せず
# JDK自身を材料にできる配布物もある（jlink --help の最後に enabled と出る）。
jdk_home=''
if [ -n "${JAVA_HOME:-}" ] && [ -d "$JAVA_HOME/jmods" ]; then
  jdk_home="$JAVA_HOME"
else
  javac_path="$(command -v javac 2>/dev/null || true)"
  if [ -n "$javac_path" ]; then
    real_javac="$(readlink -f "$javac_path" 2>/dev/null || printf '%s' "$javac_path")"
    jdk_home="$(cd "$(dirname "$real_javac")/.." 2>/dev/null && pwd)"
  fi
fi
module_path=''
if [ -n "$jdk_home" ] && [ -d "$jdk_home/jmods" ]; then
  module_path="$jdk_home/jmods:out/mods"
elif jlink --help 2>/dev/null | grep -q 'run-time image enabled'; then
  module_path='out/mods'
fi
if [ -z "$module_path" ]; then
  message='このJDKにはjlinkの材料（jmods）が無いため縮小ランタイムを作れません。jmodsを同梱したJDK 21以降で試してください'
  bad jlink-module-compile "$message"
  bad jlink-image "$message"
  bad jlink-modules "$message"
  bad jlink-run "$message"
  exit 1
fi

# 1. モジュールとしてコンパイルする（依存の宣言が足りなければここで止まる）
compiled=0
if javac --release 21 -d out/mods/example.tools \
    exercise/module-info.java src/example/tools/Menu.java >out/javac.log 2>&1; then
  compiled=1
  pass jlink-module-compile 'モジュール宣言つきでコンパイルできました'
else
  bad jlink-module-compile 'module-info.javaへ、Menu.javaが使うJDKモジュールを宣言してください'
fi

# 2. 縮小ランタイムを組み立てる
linked=0
if [ "$compiled" -eq 1 ] \
    && jlink --module-path "$module_path" --add-modules example.tools \
        --output out/runtime >out/jlink.log 2>&1 \
    && [ -x out/runtime/bin/java ]; then
  linked=1
  pass jlink-image 'jlinkでこのモジュール専用のランタイムイメージを作りました'
else
  bad jlink-image 'jlinkがイメージを作れませんでした。下のjlinkの出力を読んでください'
fi

# 3. イメージへ入ったモジュールを確かめる（JDK全部ではないこと）
if [ "$linked" -eq 1 ]; then
  out/runtime/bin/java --list-modules >out/modules.txt 2>&1
fi
if [ "$linked" -eq 1 ] \
    && grep -q '^example.tools' out/modules.txt \
    && grep -q '^java.base' out/modules.txt \
    && grep -q '^java.net.http' out/modules.txt \
    && ! grep -qE '^(java.sql|java.desktop|java.xml|jdk.compiler)' out/modules.txt; then
  pass jlink-modules 'イメージにexample.tools・java.base・java.net.httpだけが入りました'
else
  bad jlink-modules '宣言した依存だけがイメージへ入るようにしてください（余分なモジュールは要りません）'
fi

# 4. 縮小ランタイムだけでプログラムが動く
expected="$(printf 'first=espresso last=mocha\npath=/menu\n')"
if [ "$linked" -eq 1 ]; then
  out/runtime/bin/java -m example.tools/example.tools.Menu >out/run.txt 2>&1
fi
if [ "$linked" -eq 1 ] && [ "$(cat out/run.txt 2>/dev/null)" = "$expected" ]; then
  pass jlink-run '縮小ランタイムのjavaだけでプログラムが動きました'
else
  bad jlink-run '出来たイメージのbin/javaで -m 起動し、期待した2行を出してください'
fi

show 'javac' out/javac.log
show 'jlink' out/jlink.log
show 'イメージのモジュール一覧' out/modules.txt
show '実行結果' out/run.txt
exit "$fail"
