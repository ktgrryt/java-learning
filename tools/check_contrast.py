#!/usr/bin/env python3
"""配色（web/style.css の3枚のパレット）の読みやすさを数字で確かめる。

tools/check-contrast.sh から呼ばれる。`--list` で全組み合わせの実測値を出す。

## なぜ必要か

配色は「暗い」「明るい」「ハイコントラスト」の3枚あり、同じ変数名で色だけが入れ替わる
（`--accent` など）。**1枚だけを見て決めると、ほかで字が沈む。** 実際に、明るい配色の主ボタンは
濃い茶（`#b5761a`）に黒に近い字を乗せていて 4.92:1 しかなく、「茶色が濃くて黒い
テキストと合わせると見づらい」という指摘を受けた（2026-08-23）。同じとき、
`--accent` を**字の色**として使う箇所は白地で 3.77:1、カードの地では 3.28:1 で、
本文の基準（4.5:1）を下回っていた。

どちらも目で見て気づくのは難しく、色を1つ動かすたびに関わる組み合わせを数え直す必要が
ある。ここに置いておけば、パレットを触った回に必ず数字が出る。

## 基準

本文と同じ大きさの字は **4.5:1**（WCAG 2.1 の AA）。字ではない形（スイッチの玉など）は
**3:1** で見る。塗り面いっぱいに字が乗る主ボタンだけは **6:1** で見る ―― 4.92:1 でも
濁って見えるという指摘を受けた組み合わせなので、基準そのものを上げてある。

ハイコントラストは読みやすさのための配色なので、字をすべて **7:1**（AAA）以上で見る。

**面の境目**も見る。暗い配色はカードと地の差が 1.13:1 しかなく、「コンポーネント同士の
境界が分かりにくい」という指摘を受けた（2026-12）。面どうしの差と、縁の線（`--edge`）が
両側の面から離れていることを確かめる。明るい配色は面の差だけで見分けられ、縁を引かない
（`--edge` が透明）ので対象から外してある。

`--text-faint` はこの基準を満たしていない（明るい配色で 2.88:1）が、意味を持たない添え書き
（拡張子・秒数・注記）にだけ使う色なので、いまは対象から外してある ―― 使い所を広げるなら
先に色を濃くすること。
"""
import re
import sys
from pathlib import Path

GREEN, RED, DIM, RESET = "\033[32m", "\033[31m", "\033[2m", "\033[0m"

CSS = Path(__file__).resolve().parent.parent / 'web' / 'style.css'

# (字の色, 地の色, 最低比, 何のことか)
#
# 「字」は本文と同じ大きさで出るものを 4.5:1 で見る。組み合わせは、実際に style.css で
# その2つが重なる場所があるものだけを挙げている（机上の組み合わせを増やしても意味がない）。
PAIRS = [
    ('text', 'bg', 4.5, '本文（ページの地）'),
    ('text', 'bg-elev', 4.5, '本文（カードの地）'),
    ('text', 'bg-elev-2', 4.5, '本文（一段沈んだ地）'),
    ('text-dim', 'bg', 4.5, '添え書き（ページの地）'),
    ('text-dim', 'bg-elev', 4.5, '添え書き（カードの地）'),
    ('text-dim', 'bg-elev-2', 4.5, '添え書き（一段沈んだ地）'),
    ('accent', 'bg', 4.5, 'アクセントの字（ページの地）'),
    ('accent', 'bg-elev', 4.5, 'アクセントの字（カードの地）'),
    ('accent', 'bg-elev-2', 4.5, 'アクセントの字（小さな札の地）'),
    # ここだけ 6.0 で見る。**4.5 では足りなかった**組み合わせである ―― 濃い茶の面
    # （#b5761a）に黒に近い字で 4.92:1 は基準を満たしていたが、「茶色が濃くて黒いテキストと
    # 合わせると見づらい」と指摘された（2026-08-23）。塗り面いっぱいに字が乗るので、
    # 明るさの差が小さいと基準を満たしていても濁って見える。
    ('on-accent', 'accent-surface', 6.0, '主ボタン・スイッチ・開いているレッスンの字'),
    ('ok', 'bg-elev', 4.5, '通った知らせの字'),
    ('ok', 'ok-bg', 4.5, '通った知らせの字（薄い緑の地）'),
    ('ng', 'bg-elev', 4.5, '失敗の知らせの字'),
    ('ng', 'ng-bg', 4.5, '失敗の知らせの字（薄い赤の地）'),
    ('quiz-ok', 'quiz-ok-bg', 4.5, 'クイズの正解の記号と札'),
    ('quiz-ok', 'bg-code', 4.5, 'クイズの「正解！」'),
    ('text', 'quiz-ok-bg', 4.5, 'クイズの正解の選択肢の字'),
    ('quiz-ng', 'quiz-ng-bg', 4.5, 'クイズの外した選択肢の記号'),
    ('quiz-ng', 'bg-code', 4.5, 'クイズの「不正解」'),
    ('text', 'quiz-ng-bg', 4.5, 'クイズの外した選択肢の字'),
    ('info', 'bg-elev', 4.5, '案内の字'),
    ('on-pick', 'pick', 4.5, '選んでいるものの字'),
    ('pick-dim', 'pick', 4.5, '選んでいるものの添え書き'),
    ('on-now', 'now', 4.5, 'いま居る所・この回の目標の字'),
    ('on-now', 'now-strong', 4.5, '食い違った値・途中の章の札の字'),
    ('bar-text', 'bar', 4.5, 'ヘッダの字'),
    ('bar-dim', 'bar', 4.5, 'ヘッダの選んでいない行き先の字'),
    ('code-text', 'code-bg', 4.5, 'コードの字'),
    ('code-tok-comment', 'code-bg', 4.5, 'コードのコメント'),
]

# 字ではない形。境目が分かることだけを見るので 3:1（WCAG 1.4.11）。
SHAPES = [
    ('on-accent', 'accent-surface', 3.0, 'スイッチの玉（入のとき）'),
    ('accent-surface', 'bg', 2.0, '主ボタンの縁（地との差）'),
    ('on-quiz', 'quiz-ok', 3.0, 'クイズの ✓ の線'),
    ('on-quiz', 'quiz-ng', 3.0, 'クイズの ✕ の線'),
    ('quiz-ok', 'bg-elev', 3.0, 'クイズの正解の枠'),
    ('quiz-ng', 'bg-elev', 3.0, 'クイズの外した枠'),
]

# 面の境目。縁を引く配色（暗い・ハイコントラスト）だけで見る。
EDGES = [
    ('edge', 'bg', 3.0, 'カードの縁（地との差）'),
    ('edge', 'bg-elev', 2.5, 'カードの縁（カードの面との差）'),
    ('edge-soft', 'bg-elev', 1.8, 'カードの中の面の縁'),
    ('outline', 'bg-elev', 3.0, '押せるものの輪郭'),
    ('fig-edge', 'bg-elev', 3.0, '図の箱の線'),
]
# 面どうしの差。ハイコントラストは線だけで境目を示すので、暗い配色だけで見る。
SURFACES = [
    ('bg-elev', 'bg', 1.25, 'カードと地'),
    ('bg-elev-2', 'bg-elev', 1.25, 'カードの中の札とカード'),
]

DARK, LIGHT, CONTRAST = '暗い配色', '明るい配色', 'ハイコントラスト'


def groups(name):
    """その配色で確かめる組み合わせ。"""
    text_floor = 7.0 if name == CONTRAST else 0
    found = [([(f, b, max(m, text_floor), l) for f, b, m, l in PAIRS], '字'), (SHAPES, '形')]
    if name != LIGHT:
        found.append((EDGES, '縁'))
    if name == DARK:
        found.append((SURFACES, '面'))
    return found


def channel(value):
    value = value / 255
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def luminance(color):
    color = color.lstrip('#')
    r, g, b = (int(color[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def palettes():
    """3枚の配色を読む。

    暗い配色のほかは<b>差分だけ</b>書いてあるので、暗い配色に重ねて読む
    （`--accent-surface` のように片方にしか無い変数があると、そこで取り違える）。
    """
    css = CSS.read_text(encoding='utf-8')

    def block(selector):
        start = css.index('\n' + selector + ' {')
        return dict(re.findall(r'--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})', css[start:css.index('\n}', start)]))

    dark = block(':root')
    return {
        DARK: dark,
        LIGHT: {**dark, **block(':root[data-theme="light"]')},
        CONTRAST: {**dark, **block(':root[data-theme="contrast"]')},
    }


def main():
    listing = '--list' in sys.argv[1:]
    problems = []
    counted = 0
    for name, palette in palettes().items():
        if listing:
            print(f'\n{name}')
        for group, kind in groups(name):
            for fg, bg, minimum, label in group:
                if fg not in palette or bg not in palette:
                    problems.append(f'{name}: --{fg} か --{bg} が見つかりません（変数を消した？）')
                    continue
                ratio = contrast(palette[fg], palette[bg])
                counted += 1
                if listing:
                    print(f'  {ratio:5.2f}:1 （最低 {minimum}）{kind}: {label}'
                          f'{DIM}  --{fg} {palette[fg]} / --{bg} {palette[bg]}{RESET}')
                elif ratio < minimum:
                    problems.append(
                        f'{name}: {label} が {ratio:.2f}:1 です'
                        f'（最低 {minimum}:1 ／ --{fg} {palette[fg]} on --{bg} {palette[bg]}）')
    if listing:
        return 0

    print(f'配色3枚の組み合わせを{counted}件、明るさの比で確かめました。')
    if not problems:
        print(f'  {GREEN}どの配色でも、字が沈んだり境目が消えたりする組み合わせはありません。{RESET}')
        return 0

    print(f'\n{RED}読みにくい組み合わせが{len(problems)}件あります。{RESET}', file=sys.stderr)
    for line in problems:
        print(f'  {line}', file=sys.stderr)
    print('\n色の持ち場は web/style.css の先頭（3枚のパレット）にあります。'
          '塗り面と字の色は別の変数です（--accent-surface / --accent）。', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
