#!/usr/bin/env bash
#
# ビルド処理。run.sh と tools/verify-solutions.sh が source して使う。
#
# このマシンにJDKが複数入っていることは珍しくない（Homebrew / sdkman / IDE付属など）。
# javac と java が別のJDKだと "UnsupportedClassVersionError" で起動できないので、
# 必ず同じJDKの javac と java を使い、さらに --release で古いJDKでも動く形に落とす。
#
# source すると次を定義する:
#   JQ_JAVAC / JQ_JAVA … 使うJDKの実行ファイル
#   JQ_JDK_LABEL       … 表示・スタンプ用のバージョン文字列
#   JQ_UTF8            … 日本語を文字化けさせずに出すための、java へ渡す引数
#   jq_build           … 必要なときだけビルドする関数

# 出力クラスが動く最低バージョン。ここを上げると古いJDKで動かなくなる
JQ_TARGET_RELEASE=21

# 出力の文字コード。LANG が UTF-8 でない端末（最小構成のコンテナやCIに多い）だと、Java は
# 標準出力をASCIIとみなして日本語を「????」にする。`file.encoding` は標準出力には効かない。
JQ_UTF8=(-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8)

# javacの警告。既定では黙っているものまで出す。
#
# 説明の付け替え漏れ（dangling-doc-comments）のように、動くけれど読み手を誤らせる
# 間違いはこれでしか出ない。実際に、後から挿し込んだメソッドの上に別のメソッドの説明が
# 残っていた箇所が2件あった。警告0の状態から始めるので、増えたらすぐ分かる。
# `-Werror` にはしない ― 学習者が起動できなくなるのは割に合わない。
JQ_LINT=(-Xlint:all)

# 更新が続いている版と、その最低security baseline。**版の数字を書くのはここだけにする**
# （READMEやガイドへ書き写すと、四半期ごとのCPUのたびに必ず食い違う）。
# 新しいCPU（Critical Patch Update。1月・4月・7月・10月）が出たら、この2行を直す。
# 表に無い古い版は更新が終わったものとして警告し、表より新しい版はそのまま受け付ける。
JQ_JDK_BASELINE_LABEL="2026年10月CPU"
JQ_JDK_BASELINES=(21.0.13 25.0.5 27.0.1)

jq_jdk_meets_security_baseline() {
  local raw="$1" feature update baseline newest=0
  if [[ ! "$raw" =~ ^([0-9]+)(\.0\.([0-9]+))? ]]; then
    return 1
  fi
  feature="${BASH_REMATCH[1]}"
  update="${BASH_REMATCH[3]:-0}"
  for baseline in "${JQ_JDK_BASELINES[@]}"; do
    newest="${baseline%%.*}"
    if (( feature == newest )); then
      (( update >= ${baseline##*.} ))
      return
    fi
  done
  (( feature > newest ))
}

# `javac 21.0.13` の行だけを読む。JAVA_TOOL_OPTIONS や _JAVA_OPTIONS があると、JVMは先に
# 「Picked up JAVA_TOOL_OPTIONS: …」を出す。先頭の行を版として読むと、JDKがあるのに
# 「見つかりません」で止まる（監視ツールや社内の設定が入ったPCで起きる）。
jq_javac_version() {
  "$1" -version 2>&1 | awk '$1 == "javac" { print $2; exit }'
}

# ---- 使うJDKを1つ決める ----------------------------------------------------
jq_resolve_jdk() {
  local candidates=() bin version full_version home

  # 明示指定 > JAVA_HOME > PATH の javac > Homebrew > macOS の既定
  [[ -n "${JQ_JAVA_HOME:-}" ]] && candidates+=("$JQ_JAVA_HOME/bin")
  [[ -n "${JAVA_HOME:-}" ]] && candidates+=("$JAVA_HOME/bin")
  if command -v javac >/dev/null 2>&1; then
    candidates+=("$(cd "$(dirname "$(command -v javac)")" && pwd)")
  fi
  # HomebrewのOpenJDKはmacOSのjava_homeへ登録されず、PATHにも自動で入らないことがある。
  # security update済みのJDKが既にあるのに古いApple側の既定だけを見る事態を避ける。
  for home in \
      /opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home/bin \
      /opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home/bin \
      /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin \
      /usr/local/opt/openjdk/libexec/openjdk.jdk/Contents/Home/bin \
      /usr/local/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home/bin \
      /usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin; do
    [[ -d "$home" ]] && candidates+=("$home")
  done
  if [[ -x /usr/libexec/java_home ]]; then
    home="$(/usr/libexec/java_home 2>/dev/null || true)"
    [[ -n "$home" ]] && candidates+=("$home/bin")
  fi

  for bin in "${candidates[@]}"; do
    [[ -x "$bin/javac" && -x "$bin/java" ]] || continue
    full_version="$(jq_javac_version "$bin/javac")"
    version="${full_version%%.*}"
    [[ "$version" =~ ^[0-9]+$ ]] || continue
    (( version >= JQ_TARGET_RELEASE )) || continue

    JQ_JAVAC="$bin/javac"
    JQ_JAVA="$bin/java"
    JQ_JDK_LABEL="javac $full_version (release $JQ_TARGET_RELEASE)"
    if ! jq_jdk_meets_security_baseline "$full_version"; then
      JQ_JDK_SECURITY_WARNING="$full_version"
    else
      JQ_JDK_SECURITY_WARNING=""
    fi
    return 0
  done
  return 1
}

if ! jq_resolve_jdk; then
  echo "エラー: 対応するJDK ${JQ_TARGET_RELEASE} 以降が見つかりません。" >&2
  echo "" >&2
  echo "  javac が必要です（JRE だけでは足りません。あなたのコードをコンパイルするため）。" >&2
  echo "  例: brew install openjdk@25（インストール後もsecurity updateを適用してください）" >&2
  echo "" >&2
  echo "  すでに入っている場合は、そのJDKの場所を指定してください:" >&2
  echo "    JQ_JAVA_HOME=/path/to/jdk ./run.sh" >&2
  exit 1
fi

if [[ -n "$JQ_JDK_SECURITY_WARNING" ]]; then
  echo "警告: 使用するJDK $JQ_JDK_SECURITY_WARNING はsecurity updateが古い可能性があります。" >&2
  echo "      ${JQ_JDK_BASELINE_LABEL}のbaselineは JDK ${JQ_JDK_BASELINES[*]} 以降です。" >&2
  echo "      起動は続けますが、同じfeature versionの最新security updateを推奨します。" >&2
fi

# ---- 必要なときだけビルドする ----------------------------------------------
jq_build() {
  local build_dir="build/classes"
  local stamp="build/.jdk"
  local needs_build=0

  if [[ ! -d "$build_dir" ]]; then
    needs_build=1
  elif [[ ! -f "$stamp" ]] || [[ "$(cat "$stamp")" != "$JQ_JDK_LABEL" ]]; then
    # 前回と違うJDKでビルドされている。混ざると起動できないので作り直す
    needs_build=1
  elif [[ -n "$(find src -name '*.java' -newer "$build_dir" -print -quit)" ]]; then
    needs_build=1
  fi

  if [[ "$needs_build" == "0" ]]; then
    return 0
  fi

  echo "ビルド中... ($JQ_JDK_LABEL)"
  rm -rf "$build_dir"
  mkdir -p "$build_dir"
  find src -name '*.java' > build/sources.txt
  "$JQ_JAVAC" --release "$JQ_TARGET_RELEASE" -encoding UTF-8 "${JQ_LINT[@]}" \
    -d "$build_dir" @build/sources.txt
  printf '%s' "$JQ_JDK_LABEL" > "$stamp"
  touch "$build_dir"
  echo "ビルド完了"
}
