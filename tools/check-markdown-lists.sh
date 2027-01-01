#!/usr/bin/env bash
#
# リスト項目が2行以上に分かれていないかを見る。
# web/markdown.js はリスト項目を1行しか読まないので、続き行は左端の別の段落になる。
# 8-4（教材 7-4）の手順が別段落へ落ちていたのが発端で、教材に59件あった。
set -euo pipefail

cd "$(dirname "$0")/.."

python3 tools/check_markdown_lists.py "$@"

# 段落の中の改行は、日本語どうしなら詰め、英単語どうしなら空白でつなぐ（web/markdown.js の joinLines）。
# 空白を入れていたころは「入れ物です。 辞書のように」のようなすき間が124レッスンに出ていた。
if command -v node >/dev/null 2>&1; then
  node -e '
    global.window = global;
    require("./web/highlight.js");
    require("./web/markdown.js");
    const cases = [
      ["入れ物です。\n辞書のように", "入れ物です。辞書のように"],
      ["これは **太字**\nの文", "これは <strong>太字</strong>の文"],
      ["止めます。\n`G1` は", "止めます。<code class=\"inline-code\">G1</code> は"],
      ["Java の\nJVM", "Java の JVM"],
      ["hello\nworld", "hello world"]
    ];
    for (const [input, body] of cases) {
      const actual = JQMarkdown.render(input);
      if (actual !== "<p class=\"md-p\">" + body + "</p>") {
        console.error("段落の改行のつなぎ方が違います: " + actual);
        process.exit(1);
      }
    }
    console.log("段落の改行のつなぎ方: すべて合格");'
fi
