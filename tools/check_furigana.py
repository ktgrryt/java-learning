#!/usr/bin/env python3
"""ふりがなの表（web/furigana.js の READINGS）を、教材と突き合わせる。

tools/check-furigana.sh から呼ばれる。

  python3 tools/check_furigana.py             … 検査する
  python3 tools/check_furigana.py --list      … 語ごとに、付く場所の前後の文を出す
  python3 tools/check_furigana.py --find 語 … … その語が最初に出るレッスンを出す（表へ足すとき）

## なぜ必要か

ふりがなは「教材で最初に出てくる1回」だけに付ける約束で、表は語をレッスンidの下に書く。
教材を書き換えて語がもっと前のレッスンへ出ると、最初の1回には何も付かず、後ろの章で
急に付くことになる。画面にエラーは出ないので、ここで見つける。

## 判定

  失敗1  表のレッスンより前に、その語が出ている（または、そのレッスンに出てこない）
  失敗2  読みがひらがなでない・同じ語が2か所にある・実在しないレッスンid

数えるのは、画面が付ける場所（furigana.js の PLACES）と同じで、題名・解説・サンプルの
見出し・課題文・クイズの設問と選択肢。コードと図の中は数えない。クイズの**答えたあとの解説**は、
読まない人もいるので数えない。前後に漢字が続くものは別の語とみなす（`要素数` の中の `素数`）。
"""
import json
import pathlib
import re
import sys

CONTENT = pathlib.Path('content')
SOURCE = pathlib.Path('web/furigana.js')
KANJI = re.compile(r'[一-龥々]')
FENCE = re.compile(r'```[\s\S]*?```')
CODE = re.compile(r'`[^`\n]+`')


def index_of_word(text, word):
    """web/furigana.js の indexOfWord と同じ判定。"""
    at = text.find(word)
    while at >= 0:
        before, after = text[at - 1:at], text[at + len(word):at + len(word) + 1]
        if not (KANJI.match(word[0]) and KANJI.match(before)
                or KANJI.match(word[-1]) and KANJI.match(after)):
            return at
        at = text.find(word, at + 1)
    return -1


def prose(text):
    # 消した跡へ改行を残し、コードの前後の字がつながって1つの語に見えないようにする
    return CODE.sub('\n', FENCE.sub('\n', text or ''))


def lessons():
    """カリキュラムの順に (レッスンid, 学習者が読む文章)。"""
    manifest = json.loads((CONTENT / 'manifest.json').read_text(encoding='utf-8'))
    for part in manifest['parts']:
        for name in part['chapters']:
            chapter = json.loads((CONTENT / name).read_text(encoding='utf-8'))
            for lesson in chapter['lessons']:
                texts = [lesson['title'], lesson.get('explanation')]
                texts += [sample.get('caption') for sample in lesson.get('samples') or []]
                texts += [task.get('task') for task in [lesson] + (lesson.get('extraTasks') or [])]
                for quiz in lesson.get('quiz') or []:
                    texts += [quiz['question']] + quiz['choices']
                yield lesson['id'], '\n'.join(prose(text) for text in texts)


def readings():
    """furigana.js の表を (レッスンid, 語, 読み) で返す。"""
    source = SOURCE.read_text(encoding='utf-8')
    table = re.search(r'var READINGS = \{\n([\s\S]*?)\n  \};', source)
    if not table:
        sys.exit(f'{SOURCE} に READINGS の表が見つかりません')
    found = []
    for line in table.group(1).split('\n'):
        row = re.fullmatch(r"    '([\w-]+)': \{ (.+) \},?", line)
        if not row:
            sys.exit(f'{SOURCE} の表に読めない行があります（1レッスン1行で書きます）: {line.strip()}')
        pairs = re.findall(r"'([^']+)': '([^']*)'", row.group(2))
        if ', '.join(f"'{word}': '{reading}'" for word, reading in pairs) != row.group(2):
            sys.exit(f'{SOURCE} の表に読めない行があります: {line.strip()}')
        found += [(row.group(1), word, reading) for word, reading in pairs]
    return found


def first_lesson(texts, word):
    return next(((lesson, text, index_of_word(text, word))
                 for lesson, text in texts if index_of_word(text, word) >= 0), None)


def around(text, at, word):
    return re.sub(r'\s+', ' ', text[max(0, at - 14):at + len(word) + 14])


def main(args):
    texts = list(lessons())
    if args[:1] == ['--find']:
        for word in args[1:]:
            hit = first_lesson(texts, word)
            print(f'{word}: ' + (f'{hit[0]}  …{around(hit[1], hit[2], word)}…' if hit else '教材に出てきません'))
        return 0
    if args not in ([], ['--list']):
        sys.exit(f'知らない引数です: {" ".join(args)}（使えるのは --list と --find 語）')

    ids = {lesson for lesson, _ in texts}
    problems, seen = [], {}
    table = readings()
    for lesson, word, reading in table:
        if lesson not in ids:
            problems.append(f'{lesson}: そのidのレッスンがありません（{word}）')
            continue
        if word in seen:
            problems.append(f'{word}: {seen[word]} と {lesson} の2か所にあります。先に出るほうだけ残してください')
            continue
        seen[word] = lesson
        if not re.fullmatch(r'[ぁ-んー]+', reading):
            problems.append(f'{word}: 読み「{reading}」はひらがなで書いてください')
        hit = first_lesson(texts, word)
        if not hit:
            problems.append(f'{word}: 教材に出てきません')
        elif hit[0] != lesson:
            problems.append(f'{word}: 表は {lesson} ですが、最初に出るのは {hit[0]} です '
                            f'（…{around(hit[1], hit[2], word)}…）')
        elif args == ['--list']:
            print(f'{lesson:6} {word}（{reading}）  …{around(hit[1], hit[2], word)}…')

    if problems:
        print(f'ふりがなの表に直すところが {len(problems)}件あります（web/furigana.js の READINGS）')
        for problem in problems:
            print(f'  {problem}')
        return 1
    print(f'OK  ふりがな {len(table)}語が、すべて最初に出るレッスンに付いています')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
