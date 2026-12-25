#!/usr/bin/env bash
# 1問で書く行数・課題文の長さ・解説の長さが、上限を超えていないかを見る（Java基礎編）。
# 1つずつは正しくても、足し続けると「1問に何十分もかかる」教材へ戻ってしまう。
set -euo pipefail

cd "$(dirname "$0")/.."

python3 tools/check_workload.py "$@"
