#!/usr/bin/env python3
"""1問・1レッスンの量が上限を超えていないかを検査する。

tools/check-workload.sh から呼ばれる。

  python3 tools/check_workload.py          … 検査する
  python3 tools/check_workload.py --list   … 章ごとの平均と最大も一覧する

## なぜ必要か

2026-12-25に利用者から「メソッドとかクラスぐらいのあたりからだんだん説明が分かりにくくなって、
1問解くのにめちゃくちゃ時間がかかって、途中で離脱してしまった」と指摘があった。
数えると、第6章まで1問3〜6行だったものが、第7章で8行、第11章では平均21行（最大61行）に増えていた。
増えた分の多くは、すでに練習した `main` や似たクラスの書き写しで、その問題で学ぶことではなかった。

1問ずつ見ると、どれも「あったほうがよい確認」に見える。足すたびに少しずつ重くなり、
**どの1問も単独では間違っていない**ので、ほかの検査には出ない。だから合計を機械で見張る。

同じ日に、基礎編以外も「わかりやすく、挫折しないような難易度になっているか」を見直すよう依頼があり、
全編へ広げた。そこでも、読み込みから表示までを毎回全部書かせる問題が多かった。

## 上限は、見直す合図

目的は量を減らすことではなく、**習ったことを、ちゃんと書いて練習できること**（2026-12-26の利用者の指摘）。
最初に上限へ合わせたとき、`synchronized`・`@ParameterizedTest`・ジェネリックメソッドの宣言のような
「その回で習う書き方」までひな形へ移してしまい、あとで約30問を元へ戻した。
上限を超えたら、まず「書く行が、その回で習うことの練習か」を見る。そうなら ALLOWED に理由を書いて残す。

## 判定

  1. 学習者が書く行数 … ひな形に無く、模範解答にある行。import と、かっこだけの行は数えない
  2. 課題文の文字数
  3. 解説の文字数 … コードブロック・図・折りたたみ（`:::more`）の中は数えない

上限は2段階ある。基礎編より後は、表で条件を渡す問題が多いぶん、少しだけ緩い。
任意問題の先頭にある「【任意・…】」の段落（毎回同じ断り書き）は、課題文に数えない。
artifact（設定ファイル・JSON・文書）は、決まった形を書き写す行が多いので、行数は見ない。

## 直し方

行数 … 練習することを1つに絞り、習得済みの部分をひな形へ入れる。まだ書けていないクラスに
        依存する行は `/* …ここまで */` で包んでおき、書けたら外してもらう。
課題文 … 解き方の説明をヒントへ移す。出力の説明は例で見せる。
解説 … 解くのに要らない決まりや背景を `:::more` で折りたたむ。
"""
import difflib
import json
import pathlib
import re
import sys

CONTENT = pathlib.Path('content')

# (ふだんの問題で書く行数, 「演習」と付くレッスンで書く行数, 課題文の文字数, 解説の文字数)
LIMITS_BASIC = (10, 16, 600, 1500)   # Java基礎編
LIMITS_LATER = (12, 16, 700, 1600)   # それ以外の編
TASK_PROJECT = 850  # 複数ファイルの課題（project・runtime-lab）の課題文。ファイルごとにすることを書くため

# 上限を超えてよいもの。足すときは理由を必ず書く。
#   'レッスンID' は解説、'レッスンID#問題番号' は問題を指す。
ALLOWED = {
    '9-3': 'package とフォルダの対応を、複数ファイルの問題の前に説明しきる必要がある',
    '9-4#1': '章のまとめ。クラスを最初から1人で組み立てるのはここだけなので、フィールドから全部書く',
    '11-4#1': '章のまとめ。抽象クラスを宣言し、受け継ぎ、親の型でまとめて使うまでを通しで書く',
    '20-4#1': 'Java SE の最終問題。検査例外・throws・switch 式を、宣言から通しで書く',
    '14-2': 'String のメソッド表が本体で、読み通すのではなく見返して使う',
    '53-2#1': '判断と表示を別のクラスに分けることが主題で、2つのメソッドを両方書く必要がある',
    '60-7#2': '章のまとめ。入力の決まり・Controller・例外の受け持ちを、宣言から通しで書く',
    '61-7#2': '章のまとめ。入力の決まり・Resource・ExceptionMapper を、宣言から通しで書く',
    '62-7#2': '章のまとめ。@ConfigMapping・注入・ExceptionMapper を、宣言から通しで書く',
    '16-5': 'Set・変更できないリスト・hashCode の3つを扱い、問題も3問に分かれている',
}

FENCE = re.compile(r'```.*?```', re.S)
FOLDED = re.compile(r'^:::more.*?^:::$', re.S | re.M)


def code_lines(source):
    """空白・import・かっこだけの行を除いた、中身のある行を並べる。"""
    result = []
    for line in source.split('\n'):
        line = re.sub(r'\s+', '', line)
        if line.startswith('import') or not re.sub(r'[{}();]', '', line):
            continue
        result.append(line)
    return result


def lines_to_write(starter, solution):
    """ひな形から模範解答までに、学習者が書く（直す）行数。

    ひな形のコメントは外して比べる。`/* …ここまで */` の中は、書かずに外すだけの行だから。
    """
    given = re.sub(r'^\s*//\s?', '', starter, flags=re.M).replace('/*', '').replace('*/', '')
    before = code_lines(given)
    after = code_lines(re.sub(r'//.*', '', solution))
    matcher = difflib.SequenceMatcher(None, before, after, autojunk=False)
    return sum(j2 - j1 for tag, _, _, j1, j2 in matcher.get_opcodes()
               if tag in ('insert', 'replace'))


def main():
    listing = '--list' in sys.argv[1:]
    manifest = json.load(open(CONTENT / 'manifest.json', encoding='utf-8'))
    failures, seen, checked = [], set(), 0

    def judge(chapter, target, what, value, limit, unit):
        if value <= limit:
            return
        if target in ALLOWED:
            seen.add(target)
            return
        failures.append(f'{chapter} {target}: {what}が{value}{unit}（上限{limit}{unit}）')

    chapters = [(filename, LIMITS_LATER if index else LIMITS_BASIC)
                for index, part in enumerate(manifest['parts']) for filename in part['chapters']]
    for filename, (lines, lines_exercise, task_length, explanation) in chapters:
        data = json.load(open(CONTENT / filename, encoding='utf-8'))
        counts = []
        for lesson in data['lessons']:
            text = FENCE.sub('', FOLDED.sub('', lesson.get('explanation') or ''))
            judge(data['id'], lesson['id'], '解説', len(text), explanation, '字')
            if re.search(r'^:::', text, re.M):
                failures.append(f"{data['id']} {lesson['id']}: `:::more` と `:::` の数が合っていません")
            limit = lines_exercise if '演習' in lesson['title'] else lines
            tasks = ([lesson] if lesson.get('task') else []) + list(lesson.get('extraTasks') or [])
            for number, task in enumerate(tasks, start=1):
                checked += 1
                target = f"{lesson['id']}#{number}"
                body = re.sub(r'\A【任意・.*?\n\n', '', task['task'], flags=re.S)
                judge(data['id'], target, '課題文', len(body),
                      TASK_PROJECT if task.get('type') in ('project', 'runtime-lab') else task_length, '字')
                if not task.get('solution') or task.get('type') == 'artifact':
                    continue
                count = lines_to_write(task.get('starterCode') or '', task['solution'])
                counts.append(count)
                judge(data['id'], target, '書く行', count, limit, '行')
        if listing and counts:
            print(f"  {data['id']} {len(counts):3}問  書く行 平均{sum(counts) / len(counts):4.1f}"
                  f"  最大{max(counts)}")

    for target in sorted(set(ALLOWED) - seen):
        failures.append(f'{target}: ALLOWED にありますが、上限を超えていません（表から外してください）')

    print(f'全{checked}問について、書く行数・課題文・解説の量を見ました'
          f'（意図して超える{len(ALLOWED)}件は対象外）。')
    if not failures:
        print('  上限を超えるものはありません。')
        return 0
    print(f'\n量の多すぎるところが{len(failures)}件あります。', file=sys.stderr)
    for failure in failures:
        print(f'  {failure}', file=sys.stderr)
    print('\n上限は「見直す合図」です。書く行が、その回で習うことの練習なら減らさず、ALLOWED へ理由を書いて残します。'
          '\nその回で習うことと関係のない作業（読み込み・表示・前に書いたクラスの書き写し）ならひな形へ、'
          '\n解くのに要らない説明なら `:::more` へ移してください。',
          file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
