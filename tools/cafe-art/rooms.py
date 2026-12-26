"""店内。外観と同じ敷地・同じカメラで、屋根と手前の壁だけを外した姿を描く。

外の絵（shops.py）と街並みごと重なるので、画面では外から中へそのまま入っていける。
奥の右の壁（y=+A）がカウンター、奥の左の壁（x=-A）が窓と本棚とソファ席、手前が客席、角が入口。
設備の置き場所（render.SPOTS）は空けておき、家具はその間を埋める。
ランク1は屋台なので部屋を作らず、荷車の前の青空席を描く（yard）。
いす・テーブル・照明などの家具は furniture.py にあり、ランクごとに格が上がる。
"""
import math
import random

import kit
from furniture import bench_, chair_, glow, gold, marble, pendant_, plant_, rug_, table_
from kit import *  # noqa: F401,F403
from shops import cart

A = 5.65          # 部屋の半分の幅
Z = .16           # 床の高さ
WALL = 3.5
CUT = 2.3         # 入口のために落とす角

# ランク → 部屋の仕立て
KEYS = 'floor fcol wall low trim body top rug seat lamp'.split()
THEMES = {n: dict(zip(KEYS, v)) for n, v in {
    1: ('plank', '#c99c68', '#f2dfba', '#a9744a', '#7a5233', '#8a5b3a', '#d0a06c', '#c9764a', '#c9764a', '#f0c070'),
    2: ('plank', '#c4945e', '#f1e2c4', '#7fa58f', '#6f4a2e', '#4f8f86', '#d3a673', '#e0a24c', '#d9694f', '#e8b04c'),
    3: ('plank', '#b98553', '#f3e6cf', '#5b9790', '#6b4329', '#5b9790', '#d3a673', '#c9543c', '#4f86a8', '#c9543c'),
    4: ('plank', '#b57f4e', '#f4e4cc', '#a4543c', '#5b3823', '#7a4a30', '#cf9c66', '#3d6f66', '#3d6f66', '#3d6f66'),
    5: ('plank', '#a87245', '#e9cdb0', '#8a4a34', '#3a2a22', '#3a3431', '#c08a58', '#a8472f', '#b5653c', '#c9784a'),
    6: ('checker', '#e6d8bd', '#f0e0c0', '#2f4f46', '#6b4a2c', '#2f4f46', '#e8dcc6', '#8c3d32', '#2f6a58', '#e2b04a'),
    7: ('weave', '#a86f44', '#f0dcc4', '#7a2f34', '#5a2f28', '#7a2f34', '#eadfca', '#7a2f34', '#a33d42', '#e2b04a'),
    8: ('slab', '#5c6a72', '#4a5a63', '#2f3c44', '#20282d', '#26323a', '#9fb0b5', '#2f8f88', '#2f8f88', '#5ff0d8'),
    9: ('checker', '#c9d0e2', '#aebbd8', '#2f4f9a', '#33406b', '#2f4f9a', '#dfe4f2', '#2f4f9a', '#3f66b8', '#e2b04a'),
    10: ('plank', '#8a4f34', '#f0dcb8', '#8f2a20', '#5a1f18', '#8f2a20', '#3a2420', '#8f2a20', '#b8402f', '#e0503a'),
    11: ('slab', '#4a3f6a', '#3d3560', '#2a2348', '#1d1828', '#2a2348', '#8c7fc0', '#b04fc0', '#8a5fd0', '#ff7ad9'),
    12: ('slab', '#8e9db4', '#b9c8dc', '#4f86ae', '#6d7c92', '#c3cfde', '#f0f5fa', '#3f8fbe', '#3f8fbe', '#8fe0ff'),
    13: ('slab', '#b06a48', '#dbb79c', '#94482c', '#6f4032', '#c98b68', '#fbe6d4', '#94482c', '#d9764a', '#ffb060'),
    14: ('checker', '#8d84c4', '#4b448c', '#332c6e', '#e2b04a', '#3b3480', '#c9c0ee', '#6a4fc0', '#7a5fd8', '#b9a0ff'),
    15: ('weave', '#7a5236', '#5a6c8c', '#33455f', '#a8743c', '#5a3a26', '#c99a58', '#2f6a78', '#2f6a78', '#ffd07a'),
    16: ('checker', '#d8c8a4', '#e3cfa4', '#7a2f5a', '#d9a441', '#6b2a52', '#f0d9a0', '#7a2f5a', '#8a3a78', '#ffe2a0'),
}.items()}


def floor(t):
    P = [(-A, -A), (A - CUT, -A), (A, -A + CUT), (A, A), (-A, A)]
    prism(P, .02, Z - .03, mat(t['trim'], .6), I, .01)
    c, it, it2 = t['fcol'], [], []
    inside = lambda x, y, m=0: x - y < 2 * A - CUT - m
    if t['floor'] == 'plank':
        w = .34
        for i in range(int(2 * A / w)):
            y, x = -A + w * (i + .5), -A - random.uniform(0, 1.6)
            while x < A:
                l = random.uniform(1.8, 2.8)
                a, b = max(-A, x), min(A, x + l, y + 2 * A - CUT)
                if b - a > .05:
                    it.append((((a + b) / 2, y, Z - .02), (b - a - .012, w - .012, .04)))
                x += l
        boxes(it, wood(c, 'x', .42), I, .005, .13)
        return
    if t['floor'] == 'weave':       # 寄せ木。3枚ずつ向きを変えて敷く
        n = 12
        s = 2 * A / n
        prism([(x * .998, y * .998) for x, y in P], Z - .05, Z - .012, wood(c, 'x', .4), I, 0)
        for i in range(n):
            for j in range(n):
                x, y = -A + s * (i + .5), -A + s * (j + .5)
                if inside(x, y, s):
                    for k in (-1, 0, 1):
                        if (i + j) % 2:
                            it.append(((x, y + k * s / 3, Z - .02), (s - .012, s / 3 - .012, .044)))
                        else:
                            it2.append(((x + k * s / 3, y, Z - .02), (s / 3 - .012, s - .012, .044)))
        boxes(it, wood(c, 'x', .4), I, .004, .12)
        boxes(it2, wood(blend(c, '#2a1810', .16), 'y', .4), I, .004, .12)
        return
    s = .94 if t['floor'] == 'checker' else 1.41
    n = int(round(2 * A / s))
    s = 2 * A / n
    prism([(x * .998, y * .998) for x, y in P], Z - .05, Z - .008, mat(c, .3, coat=.3), I, 0)
    for i in range(n):
        for j in range(n):
            x, y = -A + s * (i + .5), -A + s * (j + .5)
            if inside(x, y, s):
                (it if (i + j) % 2 else it2).append(((x, y, Z - .02), (s - .014, s - .014, .044)))
    boxes(it, mat(c, .25, coat=.35, var=.06), I, .006, .05)
    boxes(it2, mat(blend(c, t['low'], .35) if t['floor'] == 'checker' else c, .25, coat=.35, var=.06), I, .006, .05)


def blend(a, b, k):
    p, q = ([int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in (a, b))
    return '#%02x%02x%02x' % tuple(round(x + (y - x) * k) for x, y in zip(p, q))


def frame(F, x, z, w, h, t, draw):
    box(F, (x, -.03, z), (w, .06, h), wood(t['trim'], 'x'), .012)
    box(F, (x, -.065, z), (w - .12, .02, h - .12), mat(draw, .8, var=.25), 0)


def sitter(M, *a, **k):
    """座る人。腰がいすの座面に載る高さへ下げる。"""
    person(M @ T((0, 0, -.22)), *a, sit=True, **k)


def guests(P, n, t, looks, angle=100):
    """丸テーブルと、向かい合って座るお客さん。"""
    table_(P @ R(angle - 60), n, t)
    for i in range(2):
        chair_(P @ R(angle + i * 180) @ T((0, .74, 0)), n, t)
    for i, (c, hr, st) in enumerate(looks):
        sitter(P @ R(angle + i * 180) @ T((0, .72, 0)), c, hair=hr, style=st)


def room(n, g):
    t = THEMES[n]
    floor(t)
    tr, trz, lo, wl = wood(t['trim'], 'x'), wood(t['trim'], 'z'), mat(t['low'], .6, var=.05), mat(t['wall'], .85, var=.05)
    body, gd = mat(t['body'], .5, var=.06), gold()
    top = mat(t['top'], .25, coat=.4, var=.08) if n < 6 else marble(t['top'])
    lit = n in (8, 11, 12, 13)          # 光る縁取りの店。ほかの上位の店は金
    base = T((0, 0, Z))
    BACK, SIDE = base @ T((0, A, 0)), base @ T((-A, 0, 0)) @ R(90)      # 右奥の壁（-y 向き）・左奥の壁（+x 向き）
    wins = {0: [(-4.55, 1.15, 1.3, 1.75)], 1: [(-3.9, 1.0, 1.75, 1.95), (-1.35, 1.0, 1.75, 1.95), (1.15, 1.0, 1.75, 1.95)]}
    for k, F in enumerate((BACK, SIDE)):
        wall(F @ T((-A - (.2 if k == 0 else 0), 0, 0)), 2 * A + (.2 if k == 0 else 0), WALL, [(x + A + (.2 if k == 0 else 0), z, w, h) for x, z, w, h in wins[k]], wl)
        for x, z, w, h in wins[k]:
            window(F, x, z, w, h, t['trim'], 2, True, True)
        box(F, (0, -.03, .45), (2 * A, .05, .9), lo, .01)
        m = 16
        boxes([((-A + (i + .5) * 2 * A / m, -.065, .46), (2 * A / m - .16, .03, .62)) for i in range(m)], lo, F, .012)
        boxes([((0, -.06, .92), (2 * A, .1, .08)), ((0, -.05, .07), (2 * A, .09, .14)), ((0, .08, WALL + .05), (2 * A + .3, .42, .12)), ((0, -.04, WALL - .16), (2 * A, .1, .14))], tr, F, .012)
    box(T((-A - .1, A + .1, Z)), (0, 0, WALL + .05), (.5, .5, .125), tr, .012)      # 奥の角
    # 手前の壁は腰の高さで切る。角は入口
    cap = [((-A, -A), (A - CUT, -A)), ((A, -A + CUT), (A, A))]
    for p, q in cap:
        M, L = wallM(p, q, 0)
        box(M, (L / 2, .1, .3), (L, .2, .56), wl, .01)
        box(M, (L / 2, .1, .6), (L + .06, .28, .07), tr, .015)
    for x, y in ((A - CUT, -A + .06), (A - .06, -A + CUT)):
        box(T((x, y, 0)), (0, 0, .62), (.24, .24, 1.24), trz, .02)
        ball(T((x, y, 1.36)), .13, mat('#ffe0b0', .4, emit=2 + g), 2)
    E = T((A - CUT / 2, -A + CUT / 2, Z)) @ R(45)
    box(E, (0, -.03, -.03), (CUT * 1.414 - .2, .22, .08), tr, .015)      # 敷居
    rug_(E @ T((0, .75, 0)), n, t, size=(1.9, .95))

    # ---- カウンター: 奥の作業台と棚、黒板、手前の注文台
    x0, x1 = -3.0, A - .1
    W = x1 - x0
    C = BACK @ T(((x0 + x1) / 2, 0, 0))
    box(C, (0, -.36, .44), (W, .6, .86), body, .02)
    boxes([((-W / 2 + .4 + i * .8, -.67, .44), (.7, .03, .66)) for i in range(int(W / .8))], mat(blend(t['body'], '#ffffff', .12), .5), C, .012)
    box(C, (0, -.37, .9), (W + .04, .68, .07), top, .015)
    trim(C @ T((0, -.71, 0)), W + .04, n, t)
    for x, w in ((-W * .33, W * .3), (W * .35, W * .26)):
        S_ = C @ T((x, 0, 0))
        if n >= 6:           # 裏から照らす飾り棚と、枠
            box(S_, (0, -.02, 2.2), (w + .1, .02, 1.72), mat('#ffd9a0' if not lit else t['lamp'], .5, emit=.55 if n < 12 else .4), .003)
            fr = gd if n >= 9 and not lit else trz
            boxes([((q * (w / 2 + .06), -.17, 2.2), (.07, .32, 1.8)) for q in (-1, 1)], fr, S_, .012)
            box(S_, (0, -.17, 3.1), (w + .26, .36, .08), fr if fr is gd else tr, .015)
        shelf_goods(S_ @ T((0, -.17, 1.5)), w, 4, .28, .42, '#8a5b3a' if n < 5 else t['trim'])
    for i in range(3):       # 黒板のお品書き
        x = -.62 + i * 1.02
        box(C, (x, -.05, 2.35), (.96, .06, 1.2), gd if n >= 9 and not lit else trz, .015)
        if lit:              # 光るお品書き
            box(C, (x, -.085, 2.35), (.86, .02, 1.1), mat('#1d2a3a', .3, coat=.5), .003)
            box(C, (x, -.1, 2.72), (.7, .006, .16), glow(t, 1.6), .002)
        else:
            box(C, (x, -.085, 2.35), (.84, .02, 1.08), mat('#2d3a36', .85), .003)
        boxes([((x - .06 * (j % 2), -.1, 2.68 - .15 * j), (.5 - .12 * (j % 3), .006, .03)) for j in range(1 if lit else 0, 6)], mat('#fbf0d8', .8, emit=.4), C, 0)
    espresso(C @ T((-.15, -.36, .94)), .95, t['seat'] if n < 14 else '#e2b04a')
    if n >= 5:               # 繁盛店は2台並べる
        espresso(C @ T((.85, -.36, .94)), .95, t['seat'] if n < 14 else '#e2b04a')
    for i in range(5):
        cup(C @ T((-W * .43 + i * .3, -.4, .94)) @ R(i * 50), .15, seg=16)
    for i in range(3):
        lathe(C @ T((W * .3 + i * .34, -.36, .94)), [(0, 0), (.11, 0), (.12, .3), (.08, .36), (0, .37)], mat(('#7a4a2c', '#c79a55', '#5d7a4c')[i], .3, coat=.4), 18)
    # 注文台: 設備（抽出・自動営業）の間に立つ
    D = base @ T((2.05, 3.05, 0))
    box(D, (0, 0, .44), (1.75, .62, .88), body, .02)
    boxes([((-.72 + i * .36, -.33, .44), (.31, .03, .7)) for i in range(5)], mat(blend(t['body'], '#ffffff', .12), .5), D, .012)
    box(D, (0, -.02, .92), (1.92, .8, .08), top, .02)
    trim(D @ T((0, -.42, 0)), 1.92, n, t)
    lathe(D @ T((-.5, 0, .96)), [(0, 0), (.27, 0), (.29, .02), (0, .03)], mat('#fff', .3), 28)     # ケーキとガラスのふた
    for i in range(5):
        ball(D @ T((-.5 + .13 * math.cos(i * 1.26), .13 * math.sin(i * 1.26), 1.04)), .075, mat(('#c98a45', '#e6b56a', '#8a4a2a')[i % 3], .6), 2, (1.2, 1, .8))
    lathe(D @ T((-.5, 0, .98)), [(.27, 0), (.27, .16), (.2, .28), (0, .33)], glass(), 28)
    box(D, (.45, .05, 1.02), (.36, .3, .12), mat('#3a3532', .4), .02)       # レジ
    box(D @ T((.45, .02, 1.22)) @ R(-24, 'X'), (0, 0, 0), (.38, .03, .26), mat('#2b2725', .3), .01)
    cup(D @ T((.02, -.14, .96)), .17, seg=18)
    person(base @ T((2.05, 3.95, 0)) @ R(6), '#fff8ea', hair='#3a2720', style='bun', apron=t['seat'])
    person(base @ T((-1.3, 4.35, 0)) @ R(160), '#fff8ea', hair='#a5672f', style='short', apron=t['seat'])
    person(base @ T((2.6, 1.95, 0)) @ R(178), '#4f86a8', hair='#201a1c', style='bob')

    # ---- 客席
    frame(SIDE, 2.62, 1.95, .62, .8, t, t['seat'])
    bench_(SIDE @ T((-3.9, -.42, 0)), n, t, 2.3)
    Q = base @ T((-A + 1.28, -3.9, 0))
    table_(Q, n, t)
    sitter(base @ T((-A + .5, -3.6, 0)) @ R(90), '#d9694f', hair='#5a3a28', style='bun')
    chair_(Q @ R(-90) @ T((0, .74, 0)), n, t)
    guests(base @ T((-1.15, .2, 0)), n, t, (('#e4b04c', '#3a2720', 'short'), ('#8a6db0', '#a5672f', 'bob')), 60)
    guests(base @ T((.95, -3.75, 0)), n, t, (('#5f9a72', '#201a1c', 'short'),), 100)
    for x, y, s in ((-A + .5, -A + .55, 1.25), (-A + .5, A - .55, 1.25), (A - .5, .55, 1.1)):
        plant_(T((x, y, Z)), s, n)
    rug_(base @ T((3.7, -1.2, 0)), n, t, r=1.5)
    rug_(base @ T((-3.95, -.1, 0)), n, t, size=(2.3, 2.5))

    for p in ((2.05, 3.0), (-4.3, -3.9)):      # 設備は後から重ねるので、画面で設備と重なる所には吊らない
        pendant_(p[0], p[1], 2.75, WALL + .1, n, t, g)
    luxury(n, t, g, BACK, SIDE, base)


# 屋台の店先: 設備を置くすのこ (中心x, y, 幅, 奥行き)。真ん中は render.SPOTS に合わせる
PADS = ((-4.3, 3.6, 1.9, 2.5), (-3.95, -.1, 2.0, 2.4), (-1.75, -3.7, 2.5, 2.0), (0, 2.9, 2.5, 1.9), (4.2, 2.9, 2.2, 1.9), (3.7, -1.2, 2.1, 2.5))


def yard_bare(x, y):
    """すのこの下には芝を植えない（葉が板を突き抜けるため）。"""
    hit = x * 0 > 1
    for px, py, w, d in PADS:
        hit = hit | ((abs(x - px) < w / 2 + .02) & (abs(y - py) < d / 2 + .02))
    return hit


def yard(g):
    """ランク1の店先。屋台に建物は無いので、外観と同じ原っぱで、荷車の前に席と設備を並べる。"""
    t, n = THEMES[1], 1
    base = T((0, 0, .06))
    for px, py, w, d in PADS:
        k = round(w / .24)
        boxes([((px - w / 2 + (i + .5) * w / k, py, Z - .03), (w / k - .03, d, .05)) for i in range(k)], wood('#c79a68', 'y', .6), I, .008, .14)
        boxes([((px, py + s * d * .36, Z - .08), (w - .06, .1, .06)) for s in (-1, 0, 1)], wood('#8a5b3a', 'x', .7), I, .006)
    cart(base @ T((2.05, 4.55, 0)), g)
    person(base @ T((2.5, 2.75, 0)) @ R(178), '#4f86a8', hair='#201a1c', style='bob')
    # 客席: 木箱のテーブルと丸いす。日よけは設備と重ならない所だけに立てる
    guests(base @ T((-1.15, .2, 0)), n, t, (('#e4b04c', '#3a2720', 'short'), ('#8a6db0', '#a5672f', 'bob')), 60)
    guests(base @ T((.95, -3.75, 0)), n, t, (('#5f9a72', '#201a1c', 'short'),), 100)
    guests(base @ T((-4.4, -3.9, 0)), n, t, (('#d9694f', '#5a3a28', 'bun'),), -80)
    parasol(base @ T((-4.95, -4.5, 0)), '#d2583f', '#fdf1da', 1.25, 2.5)
    # 裏手の柵と、電球の紐
    fence((-6, 6), (5.9, 6), .05, '#c7a47c', .6)
    fence((-6, -2.6), (-6, 6), .05, '#c7a47c', .6)
    P = [(-5.75, -2.5), (-5.75, 1.7), (-5.75, 5.75), (-.4, 5.75), (5.6, 5.75)]
    for x, y in P:
        box(T((x, y, 1.5)), (0, 0, 0), (.09, .09, 3.0), wood('#8a5b3a', 'z'))
    string_lights([(x, y, 2.95) for x, y in P], 9, .4, 3)
    # 豆の袋と木箱、鉢
    for x, y, s in ((4.55, 4.75, .46), (5.2, 4.5, .4)):
        N = T((x, y, .05)) @ R(20)
        ball(N @ T((0, 0, s * .8)), s, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, 1.05))
        ball(N @ T((0, 0, s * 1.75)), s * .3, mat('#c7ab7f', .95), 2)
    for x, y, s in ((-2.6, 5.3, 1.1), (5.3, .75, 1.0), (.1, 5.35, .9)):
        pot(T((x, y, .05)), s, ['#f49ab0', '#fff', '#ffd95e'])
    tree(T((-1.3, 5.35, .05)), .95, SAKURA)
    bicycle(T((5.35, -3.5, .06)) @ R(90), '#c9543c')


def trim(M, w, n, t):
    """カウンターの前の縁取りと足かけ。M は天板の前の縁の真下。"""
    if n >= 5:
        box(M, (0, -.004, .9), (w, .014, .03), glow(t, 3.5) if n in (8, 11, 12, 13) else gold(), .003)
    if n >= 7:
        box(M, (0, .06, .06), (w - .1, .03, .08), glow(t, 2) if n in (8, 11, 12, 13) else gold(), .004)


def luxury(n, t, g, BACK, SIDE, base):
    """店のランクが上がるほど増える飾り。"""
    gd = mat('#e6b04e', .3, .45, coat=.5)
    if n in (6, 7, 9, 14, 15, 16):         # 壁の付け柱
        m = gd if n >= 14 else mat(blend(t['wall'], '#ffffff', .5), .6)
        for F, xs in ((SIDE, (-5.2, -2.62, -.1, 2.15)), (BACK, (-3.6, 5.35))):
            for x in xs:
                box(F, (x, -.05, 2.1), (.2, .1, 2.35), m, .02)
                box(F, (x, -.07, 3.22), (.34, .14, .12), gd, .02)
                box(F, (x, -.07, 1.0), (.3, .13, .1), gd, .02)
    if n in (8, 11, 12, 13):                # 壁を走る光の線
        e = mat(t['lamp'], .4, emit=2.6 + g * .5)
        for F in (BACK, SIDE):
            box(F, (0, -.09, 3.18), (11.1, .03, .05), e, 0)
            box(F, (0, -.1, .2), (11.1, .03, .04), e, 0)
    if n == 10:                             # ちょうちん
        for i in range(5):
            lantern(base @ T((-3.6 + i * 2.1, 4.9 if i else 4.6, 2.75)), .8, t['lamp'], 2.4)


def lights(lt):
    """店内の明かり。部屋と設備は別々に描いて重ねるので、同じ明かりをどちらにも当てる。"""
    k = {'day': .62, 'dusk': .5, 'night': .42, 'space': .3}[lt]
    for x, y, e, s in ((1.6, 3.4, 260, 5), (-3.2, .4, 220, 4), (1.2, -2.2, 200, 5)):
        lamp((x, y, WALL + 1.2), '#ffd2a0', e * k, s, 'AREA')
