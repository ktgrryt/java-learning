#!/usr/bin/env bash
# ふりがなの表（web/furigana.js）が、教材で最初に出てくるレッスンを指しているかを見る。
# 教材を書き換えて語が前の章へ出ると、最初の1回にふりがなが付かなくなるため。
set -euo pipefail

cd "$(dirname "$0")/.."

python3 tools/check_furigana.py "$@"
