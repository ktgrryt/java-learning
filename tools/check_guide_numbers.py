#!/usr/bin/env python3
"""
docs/guide.md に書いた集計を、content/ から数え直した値と突き合わせる。
カフェのアイテムの表と主な数字は、サーバのソースに書いてある値と突き合わせる。
目的別ルートの表は、画面（web/app.js）の LEARNING_ROUTES と突き合わせる。

check-guide-numbers.sh から呼ばれる。`--list` で全項目の実測値を出す。

数え方は `jq.content.Task` / `Lesson` の公開表現（`/api/state`）と同じにしてある。
サーバーは起動しない（content/*.json を直接読む）。
"""
import glob
import json
import os
import re
import sys

GREEN, RED, YELLOW, DIM, RESET = "\033[32m", "\033[31m", "\033[33m", "\033[2m", "\033[0m"

GUIDE = "docs/guide.md"
CATALOG = "src/main/java/jq/progress/CafeCatalog.java"
ECONOMY = "src/main/java/jq/progress/CafeEconomy.java"
APP_JS = "web/app.js"


def task_type(task):
    """Task#type と同じ判定。type が無ければ入れ物の有無から決める。"""
    if task.get("type"):
        return task["type"]
    if task.get("artifact"):
        return "artifact"
    if task.get("project"):
        return "project"
    if task.get("runtimeLab"):
        return "runtime-lab"
    return "single-file"


def is_optional(task):
    """Task#isOptional() と同じ。教材側は `"required": false` と書く（既定は必須）。"""
    return task.get("required") is False


def task_label(task):
    """Task#label() と同じ。任意発展は kind より優先する。"""
    if is_optional(task):
        return "任意発展"
    return {"drill": "ドリル", "applied": "応用"}.get(task.get("kind"), "練習問題")


def case_counts(task):
    """Task#toPublicJson の totalCaseCount / hiddenCaseCount と同じ数え方。"""
    cases = list(task.get("visibleCases") or []) + list(task.get("hiddenCases") or [])
    hidden = len(task.get("hiddenCases") or [])
    kind = task_type(task)
    if kind == "artifact":
        total = len((task.get("artifact") or {}).get("checks") or [])
    elif kind == "project":
        total = 1
    elif kind == "runtime-lab":
        total = len((task.get("runtimeLab") or {}).get("checks") or [])
    else:
        total = len(cases)
    return total, hidden


def measure():
    """content/ から、ガイドが書いている数を全部数える。"""
    m = {
        "chapters": 0, "lessons": 0, "required": 0, "optional": 0,
        "concept": 0, "preflight": 0, "quizzes": 0, "quiz_lessons": 0,
        "quiz_zero_lessons": 0, "quiz_one_lessons": 0, "quiz_multiple_lessons": 0,
        "objectives": 0, "source_checks": 0, "rubric_tasks": 0,
        "cases": 0, "hidden_cases": 0,
    }
    m["parts"] = len(json.load(open("content/manifest.json", encoding="utf-8"))["parts"])
    labels = {}
    types = {}
    rubric_types = {}
    quizzes_per_chapter = []
    multi_file_chapters = set()

    for path in sorted(glob.glob("content/ch*.json")):
        chapter = json.load(open(path, encoding="utf-8"))
        m["chapters"] += 1
        m["objectives"] += len(chapter.get("objectives") or [])
        chapter_quizzes = 0
        chapter_number = re.sub(r"^ch0*", "", chapter["id"])

        for lesson in chapter.get("lessons") or []:
            m["lessons"] += 1
            quizzes = len(lesson.get("quiz") or lesson.get("quizzes") or [])
            chapter_quizzes += quizzes
            m["quizzes"] += quizzes
            if quizzes:
                m["quiz_lessons"] += 1
            if quizzes == 0:
                m["quiz_zero_lessons"] += 1
            elif quizzes == 1:
                m["quiz_one_lessons"] += 1
            else:
                m["quiz_multiple_lessons"] += 1
            if lesson.get("lessonType") == "concept":
                m["concept"] += 1
            if lesson.get("lessonType") == "preflight" or lesson.get("preflight"):
                m["preflight"] += 1

            tasks = ([lesson] if lesson.get("task") is not None else []) \
                + list(lesson.get("extraTasks") or [])
            for task in tasks:
                if is_optional(task):
                    m["optional"] += 1
                else:
                    m["required"] += 1
                labels[task_label(task)] = labels.get(task_label(task), 0) + 1
                kind = task_type(task)
                types[kind] = types.get(kind, 0) + 1
                if kind != "single-file":
                    multi_file_chapters.add(int(chapter_number))
                total, hidden = case_counts(task)
                m["cases"] += total
                m["hidden_cases"] += hidden
                checks = task.get("sourceChecks") or []
                m["source_checks"] += len(checks)
                if task.get("rubric"):
                    m["rubric_tasks"] += 1
                    rubric_types[kind] = rubric_types.get(kind, 0) + 1

        quizzes_per_chapter.append(chapter_quizzes)

    m["labels"] = labels
    m["types"] = types
    m["rubric_types"] = rubric_types
    m["stars"] = m["required"] + m["concept"]     # 概念レッスンはクイズ全問正解で★1つ
    m["quiz_min"] = min(q for q in quizzes_per_chapter if q)
    m["quiz_max"] = max(quizzes_per_chapter)
    m["multi_file_chapters"] = " ".join(str(n) for n in sorted(multi_file_chapters))
    return m


def checks(m):
    """(説明, 正規表現, 期待値の並び) の一覧。捕獲した数を順に突き合わせる。

    正規表現は「いま書いてある文」に合わせて具体的にしてある。過去の実測を残した表
    （`| 574問 | 57,000 | …`）を巻き込まないためで、文を書き換えたら
    ここも直す（合致しなくなったら失敗として知らせる）。
    """
    t = m["types"]
    r = m["rubric_types"]
    return [
        ("カリキュラムの見出し",
         r"## カリキュラム（全(\d+)章 / (\d+)レッスン / 必須(\d+)問 \+ 任意発展(\d+)問）",
         [m["chapters"], m["lessons"], m["required"], m["optional"]]),
        ("★は必須問題ごと",
         r"★ は必須問題ごと（全(\d+)問）に付きます",
         [m["required"]]),
        ("任意発展問題の数（冒頭）",
         r"このほかに章クリアへ影響しない任意発展問題が(\d+)問あります",
         [m["optional"]]),
        ("★の総数の内訳",
         r"概念レッスン\*\*（(\d+)レッスン）",
         [m["concept"]]),
        ("★の総数の計算",
         r"★の総数は (\d+) \+ (\d+) = (\d+) です",
         [m["required"], m["concept"], m["stars"]]),
        ("完走時の★",
         r"全(\d+)★を取り終えると",
         [m["stars"]]),
        ("確認クイズの総数と章あたりの幅",
         r"\*\*4択の確認クイズ\*\* は全(\d+)問で、\*\*章あたり(\d+)〜(\d+)問\*\*",
         [m["quizzes"], m["quiz_min"], m["quiz_max"]]),
        ("クイズを置いたレッスン数",
         r"(\d+)レッスンのうち\*\*(\d+)レッスン\*\*に1問以上置いてあり"
         r"（1問だけ(\d+)レッスン、複数問(\d+)レッスン）、残り(\d+)レッスンには0問",
         [m["lessons"], m["quiz_lessons"], m["quiz_one_lessons"],
          m["quiz_multiple_lessons"], m["quiz_zero_lessons"]]),
        ("事前確認と概念レッスンの数",
         r"このうち(\d+)レッスンは★対象外の環境事前確認で、(\d+)レッスンはクイズだけで",
         [m["preflight"], m["concept"]]),
        ("到達目標の総数",
         r"到達目標\*\*（`objectives`）を2〜5個、全(\d+)章で(\d+)個",
         [m["chapters"], m["objectives"]]),
        ("目標と紐づく問題・クイズ",
         r"- (\d+)問と(\d+)クイズが必ずどれかの目標へ解決される",
         [m["required"], m["quizzes"]]),
        ("rubricを書いた問題数と内訳",
         r"現在は必須(\d+)問のうち\*\*(\d+)問\*\*へ書いてあります（`single-file` (\d+)・"
         r"`runtime-lab` (\d+)・`artifact` (\d+)・\n`project` (\d+)）",
         [m["required"], m["rubric_tasks"], r.get("single-file", 0),
          r.get("runtime-lab", 0), r.get("artifact", 0), r.get("project", 0)]),
        ("ホームの絵の章数",
         r"すべてを網羅的に v\s+全(\d+)編 (\d+)章",
         [m["parts"], m["chapters"]]),
        ("章末演習を置いた章数",
         r"\*\*章末演習は全(\d+)章に、通常レッスンとは別に収録しています\*\*",
         [m["chapters"]]),
        ("テストケースと隠しテスト・sourceChecks",
         r"実テストは全(\d+)件で、そのうち \*\*(\d+)件が隠しテスト\*\*です"
         r"（`sourceChecks` の(\d+)件",
         [m["cases"], m["hidden_cases"], m["source_checks"]]),
        ("確認クイズの総数（カリキュラムの節）",
         r"加えて、各章に \*\*4択の確認クイズ\*\* が入っています（全(\d+)問）",
         [m["quizzes"]]),
        ("verify-solutionsが確かめる問題数",
         r"必須(\d+)問と任意発展(\d+)問について次を確認します",
         [m["required"], m["optional"]]),
        ("verify-solutionsの集計例",
         r"最後に「レッスン(\d+)件 / 問題(\d+)問（練習問題(\d+)問 / ドリル(\d+)問 / 応用(\d+)問）"
         r" \+ 任意発展(\d+)問 /\nテストケース(\d+)件（うち隠し(\d+)件） / 確認クイズ(\d+)問",
         [m["lessons"], m["required"], m["labels"].get("練習問題", 0),
          m["labels"].get("ドリル", 0), m["labels"].get("応用", 0), m["optional"],
          m["cases"], m["hidden_cases"], m["quizzes"]]),
        ("全件実行の件数（所要の説明）",
         r"(\d+)件のテストケース・構成検査・project/runtime実テストを実行するので",
         [m["cases"]]),
        ("全件実行の件数（範囲の説明）",
         r"全件実行は(\d+)件のテストケースとproject/runtimeの実テストを回すので",
         [m["cases"]]),
        ("single-file問題数と、非single-fileを含む章",
         r"非single-file問題を持つ章（([0-9 ]+)）\s*\|\s*(\d+)問の `single-file`",
         [m["multi_file_chapters"], t.get("single-file", 0)]),
    ]


def coins(value):
    """ガイドの書き方に合わせた金額（60000000 → 6,000万）。"""
    for unit, name in ((10 ** 16, "京"), (10 ** 12, "兆"), (10 ** 8, "億"), (10 ** 4, "万")):
        if value >= unit and value % unit == 0:
            return f"{value // unit:,}{name}"
    return f"{value:,}"


def cafe_rows():
    """ガイドのアイテムの表にあるべき行。文言は CafeCatalog の ITEMS / ACHIEVEMENT_NOTES と同じにする。"""
    source = open(CATALOG, encoding="utf-8").read()
    notes = dict(re.findall(r'Map\.entry\("([^"]+)",\s*"([^"]+)"\)', source))
    items = re.findall(r'new CafeItem\("[^"]+", "([^"]+)", "([^"]+)",\s*"([^"]+)",'
                       r'\s*[\d_]+L, (\d+), ([\d_]+)L, "([^"]*)"', source)
    if len(items) != source.count("new CafeItem("):
        raise SystemExit(f"{RED}{CATALOG} のアイテムを読み取れません（書き方が変わっています）{RESET}")
    return [f"| {emoji} {name} | {effect} | "
            + (notes[key] if key else f"★{stars} + 累計{coins(int(lifetime))}コイン") + " |"
            for name, emoji, effect, stars, lifetime, key in items]


def route_rows():
    """目的別ルートの表にあるべき行と、ルートの定義そのものの誤り。

    章の数まで表に書かせるのは、章を足したときに必ずここで止まり、どのルートに入れるかを
    見直してもらうため（編に入れただけでは、その編を対象にしないルートには出ない）。
    """
    source = open(APP_JS, encoding="utf-8").read()
    try:
        block = source[source.index("var ALL_ROUTE = {"):source.index("/** いまのルート。")]
    except ValueError:
        raise SystemExit(f"{RED}{APP_JS} のルートを読み取れません（書き方が変わっています）{RESET}")
    routes = re.findall(r"id: '([^']+)',\s*label: '([^']+)',\s*desc: '[^']*',\s*parts: \[([^\]]*)\],[^\n]*"
                        r"(?:\s*chapters: \[([^\]]*)\],[^\n]*)?(?:\s*chaptersNote: '[^']*',)?\s*startLesson: (?:'([^']+)'|null)", block)
    if len(routes) != block.count("label: '"):
        raise SystemExit(f"{RED}{APP_JS} のルートを読み取れません（書き方が変わっています）{RESET}")

    parts = {}
    titles = {}
    lessons = {}
    for part in json.load(open("content/manifest.json", encoding="utf-8"))["parts"]:
        ids = []
        for name in part["chapters"]:
            chapter = json.load(open(f"content/{name}", encoding="utf-8"))
            ids.append(chapter["id"])
            titles[chapter["id"]] = chapter["title"]
            lessons[chapter["id"]] = [lesson["id"] for lesson in chapter["lessons"]]
        parts[part["id"]] = (part["title"], ids)

    rows, errors = [], []
    for route_id, label, part_text, chapter_text, start in routes:
        chosen = re.findall(r"'([^']+)'", part_text)
        extra = re.findall(r"'([^']+)'", chapter_text)
        unknown = [p for p in chosen if p not in parts] + [c for c in extra if c not in titles]
        if unknown:
            errors.append(f"ルート {route_id}: 教材に無い編・章です → {', '.join(unknown)}")
            continue
        own = [c for p in (chosen or parts) for c in parts[p][1]]
        doubled = [c for c in extra if c in own]
        if doubled:
            errors.append(f"ルート {route_id}: 編ごと入っている章を chapters にも書いています → {', '.join(doubled)}")
        chapters = set(own) | set(extra)
        if start and not any(start in lessons[c] for c in chapters):
            errors.append(f"ルート {route_id}: 入口 {start} がルートの中にありません")
        scope = " / ".join(parts[p][0] for p in chosen) if chosen else "全編"
        if extra:
            scope += " + " + " / ".join(f"{titles[c]}（{c}）" for c in extra)
        rows.append(f"| {label} | {scope} | {len(chapters)}章 | {start or '1-1'} |")
    return rows, errors


def cafe_checks(m):
    """カフェの (表示名, ガイドの正規表現, 期待する値)。"""
    source = open(ECONOMY, encoding="utf-8").read()

    def constant(name):
        value = float(re.search(rf"\b{name} = ([\d_.]+(?:e\d+)?)L?;", source).group(1))
        return int(value) if value.is_integer() else value

    unlocks = re.search(r"STORE_UNLOCK_STARS =\s*\{([^}]*)\}", source).group(1).split(",")
    start, step = constant("ENDGAME_INVESTMENT_START_STARS"), constant("ENDGAME_INVESTMENT_STAR_INTERVAL")
    levels = max(0, (m["stars"] - start) // step)
    growth = constant("ENDGAME_INVESTMENT_STEP")
    return [
        ("スペシャルアイテムの数", r"いまは全(\d+)種です", [len(cafe_rows())]),
        ("設備の段数", r"それぞれ(\d+)段階あり、現在の",
         [open(CATALOG, encoding="utf-8").read().count("new CafeAutomation(")]),
        ("出店上限", r"出店上限は★(\d+)〜(\d+)で\n段階的に広がり、最大([\d,]+)店舗です",
         [unlocks[0], unlocks[-1], f"{constant('MAX_CAFE_STORES'):,}"]),
        ("終盤プロジェクトの効果", r"すべての報酬が(\d+)%ずつ\n増えます。(\d+)問分の★",
         [constant("ENDGAME_INVESTMENT_BONUS_PERCENT_PER_LEVEL"), step]),
        ("終盤プロジェクトの段階", r"現行教材（(\d+)★）では\n★(\d+)から(\d+)までの(\d+)刻みで(\d+)段階",
         [m["stars"], start + step, start + step * levels, step, levels]),
        ("終盤プロジェクトの価格", r"価格は基準([\d,]+[京兆億万])コインから\*\*1段ごとに([\d.]+)倍",
         [coins(constant("ENDGAME_INVESTMENT_BASE_COST")), growth]),
        ("ラッキーコインの抽選", r"\*\*(\d+)%の確率\*\*で抽選します[\s\S]{0,80}?\*\*(\d+)回外れ続けることはなく",
         [constant("LUCKY_COIN_UNLOCK_CHANCE_PER_MILLE") // 10, constant("LUCKY_COIN_UNLOCK_GUARANTEE_DRAWS")]),
        ("ひらめきメガホンの連続数", r"`CafeEconomy\.QUIZ_STREAK_ITEM_RUN`（(\d+)問",
         [constant("QUIZ_STREAK_ITEM_RUN")]),
    ]


def main():
    if not os.path.exists(GUIDE):
        print(f"{RED}{GUIDE} がありません。プロジェクトのルートから実行してください。{RESET}")
        return 1
    guide = open(GUIDE, encoding="utf-8").read()
    m = measure()

    if "--list" in sys.argv:
        print("content/ から数え直した値:")
        for key in ("chapters", "lessons", "required", "optional", "stars", "concept",
                    "preflight", "quizzes", "quiz_lessons", "quiz_zero_lessons",
                    "quiz_one_lessons", "quiz_multiple_lessons", "quiz_min", "quiz_max",
                    "objectives", "source_checks", "rubric_tasks", "cases", "hidden_cases"):
            print(f"  {key:14} {m[key]}")
        print(f"  labels         {m['labels']}")
        print(f"  types          {m['types']}")
        print(f"  rubric_types   {m['rubric_types']}")
        print(f"  非single-fileの章 {m['multi_file_chapters']}")
        return 0

    failures = []
    checked = 0
    for label, pattern, expected in checks(m) + cafe_checks(m):
        found = re.findall(pattern, guide)
        if not found:
            failures.append(
                f"{label}: 該当する記述が見つかりません（文を書き換えたなら "
                f"tools/check_guide_numbers.py の正規表現も直してください）")
            continue
        if len(found) > 1:
            failures.append(f"{label}: 同じ記述が{len(found)}箇所あります（どれが正か決められません）")
            continue
        actual = found[0] if isinstance(found[0], tuple) else (found[0],)
        for got, want in zip(actual, expected):
            checked += 1
            if str(got).strip() != str(want).strip():
                failures.append(f"{label}: ガイドは「{got}」だが実際は「{want}」")

    for row in cafe_rows():
        checked += 1
        if row not in guide:
            failures.append(f"アイテムの表: {CATALOG} と同じ行がありません → {row}")

    rows, errors = route_rows()
    failures += errors
    for row in rows:
        checked += 1
        if row not in guide:
            failures.append(f"目的別ルートの表: {APP_JS} と教材から作った行がありません → {row}\n"
                            f"    （章を足したなら、どのルートに入れるかを見直してから、表を直してください）")

    print(f"docs/guide.md の数字を{checked}件、content/・カフェのソース・目的別ルートに突き合わせました。")
    if failures:
        print(f"{RED}食い違い {len(failures)}件{RESET}")
        for f in failures:
            print(f"  {RED}· {f}{RESET}")
        print(f"\n{DIM}実測値の一覧は --list で出せます。{RESET}")
        return 1
    print(f"  {GREEN}ガイドの数字は教材・カフェ・ルートと一致しています。{RESET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
