"""ランク1〜16の店。敷地は一辺12、店は奥（-x, +y 側）へ寄せて手前のL字を空ける。

入口は全ランクで同じ位置（角を落とした面の中央 = DOOR）に置く。玄関マットや鉢などの
小物は店とは別に描いて重ねるので、ここがずれると小物が浮く。
"""
import math
import random

import kit
from kit import *  # noqa: F401,F403
from building import *  # noqa: F401,F403
import stage
from stage import pavers, slab

X1, Y0, CC = 2.3, -2.3, 1.7
DOOR = (X1 - CC / 2, Y0 + CC / 2)
GOLD_ = '#e2b04a'


def even(L, n, w, z, h, m=.5):
    """壁の長さ L に窓を n 枚、等間隔で割り付ける。"""
    st = (L - 2 * m) / n
    return [(m + st * (i + .5), z, min(w, st - .2), h) for i in range(n)]


def steps(B, col='#a79f92', w=1.9):
    m = mat(col, .85, var=.1, scale=6, bump=.25)
    boxes([((B[1] / 2, -.42, .09), (w, .85, .18)), ((B[1] / 2, -.9, .045), (w + .4, .4, .09))], m, B[0], .03)


# ------------------------------------------------------------------ 1〜3 はじまり

def cart(M, g):
    """木の荷車と縞の幌。外観（shop1）と、店先に寄った絵（rooms.yard）で同じ物を使う。"""
    w, d = 2.9, 1.5
    for sx in (-1, 1):
        for y in (-d / 2 - .06, d / 2 + .06):
            W = M @ T((sx * .95, y, .46)) @ R(90, 'X')
            ring(W, .42, .045, wood('#5c3b27', 'x'), 40)
            ring(W, .42, .02, mat('#c9a24a', .35, .8), 40)
            cyl(W, .08, -.07, .07, mat('#c9a24a', .35, .8), 16)
            for a in range(8):
                tube([(0, 0, 0), (.4 * math.cos(a * .785), .4 * math.sin(a * .785), 0)], .018, wood('#8a5b3a', 'x'), W)
    box(M, (0, 0, .62), (w, d, .1), wood('#6b4329', 'x'))
    boxes([((-w / 2 + .1 + i * .207, -d / 2 + .04, 1.0), (.195, .05, .7)) for i in range(14)] + [((-w / 2 + .1 + i * .207, d / 2 - .04, 1.0), (.195, .05, .7)) for i in range(14)], wood('#4f8f86', 'z'), M, .012, .1)
    boxes([((s * (w / 2 - .04), -d / 2 + .15 + i * .2, 1.0), (.05, .19, .7)) for s in (-1, 1) for i in range(7)], wood('#4f8f86', 'z'), M, .012, .1)
    box(M, (0, -.12, 1.39), (w + .3, d + .35, .08), wood('#b98050', 'x', .35), .02)
    sign(M @ T((-w / 2, -d / 2 - .02, 0)), w, 1.02, .46, plate='#fbeed6', col='#7a3f26', w=1.9)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(M, (sx * (w / 2 - .06), sy * (d / 2 - .02), 2.05), (.075, .075, 1.35), wood('#8a5b3a', 'z'))
    # 幌（前後へ流す縞の屋根）
    for s in (0, 180):
        awning(M @ R(s), 0, 3.12, w + .5, d / 2 + .42, .42, '#d2583f', '#fdf1da', .27)
    box(M, (0, 0, 3.13), (w + .5, .08, .08), wood('#8a5b3a', 'x'))
    espresso(M @ T((-.75, .1, 1.43)), .85)
    cup(M @ T((.0, -.45, 1.43)), .17, seg=18)
    cup(M @ T((.28, -.4, 1.43)) @ R(60), .17, seg=18)
    lathe(M @ T((1.05, -.25, 1.43)), [(0, 0), (.16, 0), (.18, .3), (.12, .36), (0, .36)], glass(), 20)
    for i in range(7):
        ball(M @ T((1.05 + .07 * math.cos(i * 2.2), -.25 + .07 * math.sin(i * 2.2), 1.5 + i * .025)), .06, mat('#c98a45', .6), 2)
    shelf_goods(M @ T((.62, .25, 1.6)), .8, 2, .2, .34)
    person(M @ T((.1, 1.02, 0)), '#fbf4e6', apron='#2f6f64', hair='#5a3420', style='bun')
    for x in (-1.2, 0, 1.2):
        lantern(M @ T((x, -d / 2 - .3, 2.42)), .55, '#ffb765', 1.6 * g)


def shop1(g):
    """屋台カフェ: 木の荷車と縞の幌。原っぱでの最初の一杯。"""
    cart(T((-.3, .3, .06)) @ R(24), g)
    # 荷車のまわり
    for p in ((-2.6, 1.2), (-2.95, .55)):
        N = T((*p, .06)) @ R(random.uniform(-20, 20))
        for z in range(2 if p[0] > -2.8 else 1):
            boxes([((0, s * .26, .08 + z * .44 + i * .13), (.62, .03, .11)) for s in (-1, 1) for i in range(3)] + [((s * .3, 0, .08 + z * .44 + i * .13), (.03, .54, .11)) for s in (-1, 1) for i in range(3)], wood('#b98a58', 'x', .75), N, .008)
            for _ in range(12):
                ball(N @ T((random.uniform(-.2, .2), random.uniform(-.16, .16), .4 + z * .44)), .07, mat('#7a4526', .5), 2)
    for p, s in (((1.3, 2.2), .5), ((1.8, 1.8), .42)):
        N = T((*p, .05)) @ R(20)
        ball(N @ T((0, 0, s * .8)), s, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, 1.05))
        ball(N @ T((0, 0, s * 1.75)), s * .3, mat('#c7ab7f', .95), 2)
    tree(T((-4.6, 4.6, .05)), 1.25, GREEN)
    tree(T((1.3, 5.2, .05)), 1.0, SAKURA)
    fence((-6, 6), (2.4, 6), .05, '#c7a47c', .6)
    fence((-6, 0), (-6, 6), .05, '#c7a47c', .6)
    bicycle(T((-3.4, -2.4, .06)) @ R(18), '#c9543c')


def ground2():
    """コーヒースタンドの敷石と、まわりの木と柵。店内の絵（rooms）でも同じ物を敷く。"""
    pavers(-4.8, 6, -6, 4.8, .075, .9, .6, '#cbbca4', brickwise=True, jit=.1, b=.02)
    tree(T((-5.2, 5.2, .05)), 1.1, GREEN)
    tree(T((1.6, 5.5, .05)), .9, SAKURA)
    fence((-6, 6), (2.4, 6), .05, '#e9e0cf', .6)
    fence((-6, 0), (-6, 6), .05, '#e9e0cf', .6)


def shop2(g):
    """街角のコーヒースタンド: 板張りの小屋。大きな窓口から手渡す。"""
    P = Plan(-4.1, 1.7, -1.7, 4.1, 0)
    ground2()
    wm = mat('#4f8a84', .8)
    H = 2.75
    hs = [(2.9, 1.05, 3.9, 1.25)]
    A, _, C = P.faces(.15)
    prism(P.poly(.12), 0, .2, mat('#8b8377', .85, var=.1, scale=6, bump=.25))
    for M, L in (A, C):
        wall(M, L, H - .15, hs, wm, pattern=('vboard', '#5b9790', 0, H - .15))
        boxes([((x, -.07, H / 2 - .07), (.17, .14, H - .15)) for x in (.05, L - .05)] + [((L / 2, -.07, .98), (4.3, .16, .1)), ((L / 2, -.07, 2.36), (4.3, .16, .12))] + [((L / 2 + s * 2.02, -.07, 1.66), (.13, .16, 1.3)) for s in (-1, 1)], wood('#f3e6cd', 'x', .6), M, .015)
        box(M, (L / 2, -.36, .99), (4.2, .56, .07), wood('#b98050', 'x', .35), .015)
        for s in (-1, 1):
            tube([(L / 2 + s * 1.7, -.05, .55), (L / 2 + s * 1.7, -.5, .94)], .025, mat('#35302d', .5, .6), M)
        awning(M, L / 2, 2.72, 4.7, .85, .34, '#e0a03e', '#fdf1da')
        cup(M @ T((L / 2 - .9, -.4, 1.03)), .17, seg=18)
        cup(M @ T((L / 2 - .5, -.36, 1.03)) @ R(70), .17, seg=18)
    interior(P, .15, H - .3, g, .95, people=False)
    espresso(A[0] @ T((4.2, .0, 1.03 - .15)), .62, '#e0a03e')
    person(A[0] @ T((2.5, .5, .15)), '#fbf4e6', apron='#8a4b32', hair='#2f2320')
    person(C[0] @ T((3.3, .5, .15)), '#fbf4e6', apron='#8a4b32', hair='#a5672f', style='pony')
    N = T((-1.2, 1.2, .1))
    gable(N, 5.8, 5.8, H, 1.9, '#a8553d', .42, mat('#5b9790', .8), '#f3e6cd')
    sign(C[0] @ T((0, -.02, 0)), C[1], H + .5, .72, plate='#5b3823', w=3.1)
    cup(T((-1.2, 1.2, H + 2.05)) @ R(30), 1.0)
    boxes([((-1.2, 1.2, H + 2.0), (1.0, 1.0, .16))], wood('#5b3823', 'x'), I, .03)
    for p, f in (((-4.6, -2.1), ['#f49ab0', '#fff']), ((2.1, 4.4), ['#ffd95e', '#fff'])):
        pot(T((*p, .07)), 1.1, f)


def shop3(g):
    """こだわりの小さな店: 漆喰の壁と瓦屋根、角の玄関。"""
    P = Plan(-3.9, X1, Y0, 3.9, CC)
    H = 3.05
    LA = 3.9 + X1 - CC
    base = mat('#9a8f80', .9, var=.12, scale=5, bump=.3)
    wm = mat('#f2e2c2', .9, var=.06, kind='plaster')
    ho = even(LA, 2, 1.55, .85, 1.55, .35)
    A, B, C = storey(P, .0, H, ho, ho, wm, g, '#6b4329', 2, hb=[(CC * .707, .1, 1.15, 2.15)], fl=['#e9796a', '#ffe08a', '#fff'])
    prism(P.poly(.08), 0, .16, base)
    for M, L in (A, C):
        wall(M @ T((0, -.001, 0)), L, .62, [], base, pattern=('stone', '#ad9f8b', .16, .62))
        for x, z, w, h in ho:
            boxes([((x + s * (w / 2 + .2), -.06, z + .1 + i * .11), (.32, .035, .095), R(18, 'X')) for s in (-1, 1) for i in range(int(h / .11))], mat('#4f7f86', .6), M, .004)
            box(M, (x, -.05, z + h + .1), (w + .3, .14, .16), wood('#7a4c30', 'x'))
        wall_lamp(M, L / 2, 2.05, 2.4 * g)
    boxes([((x, -.05, H / 2), (.2, .14, H)) for x in (.08, B[1] - .08)], wood('#7a4c30', 'z'), B[0], .02)
    door(B[0] @ T((0, 0, .1)), B[1] / 2, 1.15, 2.15, '#a8483a')
    steps(B)
    cx, cy = P.mid
    hip(T((cx, cy, 0)), 6.2, 6.2, H, 2.3, '#b9583a', .42, .12)
    # 屋根窓と煙突
    for a, q in ((0, -.6), (90, .6)):
        N = T((cx, cy, H + .5)) @ R(a) @ T((q, -2.25, 0))
        box(N, (0, .5, .45), (1.15, 1.5, .9), wm)
        window(N @ T((0, -.25, 0)), 0, .2, .75, .62, '#f3e6cd', 2)
        box(N, (0, -.2, .5), (.7, .06, .5), mat('#ffc987', .8, emit=.8 * g), 0)
        gable(N @ T((0, .5, 0)) @ R(90), 1.5, 1.15, .9, .5, '#c0603f', .14, wm)
    chimney(T((-2.7, 2.6, H + .8)), 1.6)
    sign(B[0] @ T((0, -.02, 0)), B[1], 2.72, .4, plate='#5b3823', w=2.0)
    # 屋根から下がるカップの突き出し看板
    N = B[0] @ T((B[1] + .1, -.1, 2.5))
    N2 = C[0] @ T((.5, 0, 2.55))
    tube([(0, 0, .1), (0, -.95, .1)], .025, mat('#35302d', .5, .7), N2)
    cyl(N2 @ T((0, -.62, -.32)) @ R(90, 'Y'), .36, -.04, .04, wood('#5b3823', 'x'), 32)
    cup(N2 @ T((.02, -.6, -.52)) @ R(0), .32, saucer=False)
    ivy(A[0], .1, .5, .8, 2.8, 12)
    for q in ((-5.2, 5.0), (1.0, 5.4)):
        tree(T((*q, .05)), 1.05, GREEN if q[0] < 0 else SAKURA)


def shop4(g):
    """人気カフェ: レンガと木の角店。角の上に大きなカップ。"""
    P = Plan(-4.9, X1, Y0, 4.9, CC)
    H = 3.6
    base = mat('#8b8377', .85, var=.1, scale=6, bump=.25)
    prism(P.poly(.1), 0, .2, base)
    bm = mat('#efe0c4', .85, var=.05, kind='plaster')
    hs = [(1.5, .72, 2.2, 2.0), (4.0, .72, 2.2, 2.0)]
    A, B, C = storey(P, 0, H, hs, hs, bm, g, panes=3, hb=[(CC * .707, .1, 1.2, 2.2)])
    for M, L in (A, C):
        wall(M @ T((0, -.001, 0)), L, .68, [], bm, pattern=('brick', '#a9593f', .2, .68))
        box(M, (L / 2, -.05, .7), (L + .06, .14, .07), mat('#e9dcc2', .7))
        boxes([((x, -.05, 1.75), (.26, .12, 2.1)) for x in (.18, L / 2, L - .18)], wood('#7a4c30', 'z'), M, .02)
        wall_lamp(M, .2, 2.0, 2.4 * g)
        wall_lamp(M, L - .2, 2.0, 2.4 * g)
    boxes([((x, -.04, 1.5), (.3, .12, 2.9)) for x in (.2, B[1] - .2)], wood('#7a4c30', 'z'), B[0], .02)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.2, 2.2, '#35685e')
    steps(B)
    band = 3.35
    for M, L in (A, B, C):
        boxes([((L / 2, -.09, band - .28 + i * .2), (L + .16, .1, .185)) for i in range(5)], wood('#80502f', 'x', .45), M, .012, .1)
    cornice(P.poly, band + .72, '#5b3823', False, .26, .24)
    prism(P.poly(.16), band - .44, band - .36, wood('#5b3823', 'x'))
    for M, L in (A, C):
        awning(M @ T((0, -.12, 0)), L / 2, band - .4, L - .25, .7, .36)
        sign(M @ T((0, -.12, 0)), L, band + .14, .8, emit=.2 if g < 2 else 2.2)
    top = band + .98
    parapet(P, top, .2, wood('#6b4329', 'x'), .2)
    roof_deck(P, top + .02, '#b3a797')
    cup_sign(B[0], B[1], top + .16, 1.35)
    ac(T((-3.6, 3.9, top + .06)))
    ac(T((-2.2, 4.0, top + .06)), .8)
    chimney(T((-4.2, .6, top + .06)), 1.35)
    for i in range(3):
        N = T((-.4 + i * .95, 4.1, top + .06))
        box(N, (0, 0, .16), (.8, .55, .32), wood('#8a5b3a', 'x'))
        bush(N @ T((-.18, 0, .28)), .24, FRESH, ['#fff', '#f49ab0'])
        bush(N @ T((.18, 0, .28)), .24, GREEN, ['#ffd95e'])
    # 屋上の小さな木のテラス
    boxes([((-1.75, .1 + i * .2, top + .06), (3.3, .185, .06)) for i in range(15)], wood('#b98050', 'x', .5), I, .01, .1)
    table(T((-2.55, .75, top + .09)), ('#2f7f78', '#fdf1da', .95, 1.9))
    table(T((-.95, 2.1, top + .09)), ('#d9962f', '#fdf1da', .95, 1.9))
    for x, y in ((-3.3, 2.75), (-.2, .2), (-3.3, -.05)):
        pot(T((x, y, top + .06)), .8, ['#fff', '#f49ab0'])


# ----------------------------------------------------------------- 5〜7 名店へ

def shop5(g):
    """大型ロースタリー: 赤レンガの焙煎工場。銅の釜とサイロ、煙突。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    LA = 5.0 + X1 - CC
    base = mat('#7f786d', .9, var=.12, scale=5, bump=.3)
    bm = mat('#a4543c', .85)
    pat = ('brick', '#ad5b41')
    h1 = even(LA, 3, 1.5, .55, 2.3, .3)
    A, B, C = storey(P, 0, 3.5, h1, h1, bm, g, '#2f2c2b', 3, pattern=(*pat, .2), hb=[(CC * .707, .1, 1.35, 2.3)], bar=True)
    prism(P.poly(.1), 0, .22, base)
    prism(P.poly(.12), 3.42, 3.6, mat('#e4d3b4', .75))
    h2 = even(LA, 3, 1.3, .55, 1.5, .3)
    storey(P, 3.6, 2.6, h2, h2, bm, g, '#2f2c2b', 3, pattern=pat, inn='lit', hb=[(CC * .707, .55, 1.2, 1.5)])
    for z, hs in ((0, h1), (3.6, h2)):
        for F in P.faces(z)[::2]:
            for x, zz, w, h in hs:   # 窓の上のアーチ状のレンガ
                n = 9
                boxes([((x - w / 2 + (i + .5) * w / n, -.06, zz + h + .13 + .05 * math.sin(math.pi * (i + .5) / n)), (w / n - .015, .12, .26), R((n / 2 - i - .5) * -4, 'Y')) for i in range(n)], mat('#d9b48a', .8, var=.1), F[0], .01, .12)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.35, 2.3, '#2f2c2b', double=True)
    steps(B)
    for M, L in (A, C):
        sign(M, L, 3.15, .56, plate='#2f2c2b', w=3.0, emit=.2 if g < 2 else 2)
        for x in (.15, L - .15, L / 3, L * 2 / 3):
            box(M, (x, -.05, 3.1), (.24, .1, 6.1), mat('#96492f', .85, var=.1), .015)
        for x in (L / 3, L * 2 / 3):
            wall_lamp(M @ T((0, -.05, 0)), x, 2.3, 2.4 * g)
    cornice(P.poly, 6.15, '#d9c3a0', True, .34, .22, (A, C))
    top = 6.49
    parapet(P, top, .22, mat('#a4543c', .85), .2, mat('#d9c3a0', .75))
    roof_deck(P, top + .02, '#a39a8c')
    # のこぎり屋根の天窓
    for i in range(3):
        y = .2 + i * 1.5
        N = T((-1.6, y, top + .05))
        obj([(-2.1, -.6, 0), (2.1, -.6, 0), (2.1, .6, 0), (-2.1, .6, 0), (-2.1, .5, .95), (2.1, .5, .95)], [(3, 2, 1, 0), (0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)], mat('#6d726f', .5, .5), N, .03)
        boxes([((-1.7 + j * .85, -.08, .53), (.74, .92, .04), R(40.8, 'X')) for j in range(5)], mat('#ffdca0' if g > 2 else '#a9ccd4', .08, var=0, ao=0, coat=1), N, 0, .03)
    # 銅の焙煎釜のサイロと煙突
    cop = mat('#c9784a', .28, .9, var=.1, scale=3)
    N = T((-4.0, -1.0, top))
    for a in range(4):
        box(N @ R(45 + a * 90), (.62, 0, .35), (.09, .09, .7), mat('#35302d', .5, .7))
    lathe(N, [(0, .35), (.25, .45), (.78, .95), (.8, 1.0), (.8, 2.0), (.76, 2.06), (.2, 2.45), (.16, 2.5), (.16, 2.7), (0, 2.7)], cop, 40)
    for z in (1.15, 1.85):
        ring(N @ T((0, 0, z)), .81, .03, mat('#8f4f2c', .3, .9))
    for p, h in (((-4.3, 4.3), 2.3), ((-3.2, 4.4), 1.8)):
        chimney(T((*p, top)), h, 1.1)
    tube([(-3.4, -.6, top + .3), (-2.7, .1, top + .3), (-2.7, 4.2, top + .3)], .13, mat('#b9b4aa', .3, .9))
    N = T((1.2, 3.9, top))
    for i, (x, y) in enumerate(((0, 0), (-.62, .1), (-.3, -.55), (-.28, -.2))):
        ball(N @ T((x, y, .3 + (.42 if i == 3 else 0))), .36, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, .9))
    cup_sign(B[0], B[1], top + .28, 1.3, '#2f2c2b')


def shop6(g):
    """Java Café チェーン: クリーム色の石造り。緑の日よけと屋上テラス。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    LA = 5.0 + X1 - CC
    st = mat('#ead9b9', .8, var=.05, kind='plaster')
    tr = mat('#f8ecd6', .65)
    h1 = even(LA, 3, 1.55, .5, 2.35, .3)
    A, B, C = storey(P, 0, 3.5, h1, h1, st, g, '#2f4f46', 2, pattern=('stone', '#dcc8a4', .2, 3.4), hb=[(CC * .707, .1, 1.35, 2.35)])
    prism(P.poly(.12), 0, .24, mat('#8b8377', .85, var=.1, scale=6, bump=.25))
    prism(P.poly(.18), 3.4, 3.62, tr)
    h2 = even(LA, 3, 1.1, .6, 1.75, .3)
    storey(P, 3.6, 2.9, h2, h2, st, g, '#2f4f46', 2, inn='lit', trimc='#f8ecd6', hb=[(CC * .707, .5, 1.2, 1.9)], fl=['#e9796a', '#fff'])
    for M, L in (A, C):
        for x, z, w, h in h1:
            awning(M @ T((0, -.05, 0)), x, 3.3, w + .35, .8, .42, '#3f8a6c', '#fdf4e0', .27)
        sign(M @ T((0, 0, 3.62)), L, -.12 + .0, .34, col='#3a2a1e', w=2, txt='Java Café')
        for x in (L / 3 + .1, L * 2 / 3 - .1):
            wall_lamp(M, x, 2.2, 2.4 * g)
        flag(M @ T((L * .5, -.1, 5.9)) @ R(48, 'X'), 1.3, '#3f8a6c')
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.35, 2.35, '#2f6f58', double=True)
    steps(B)
    boxes([((x, -.1, 1.75), (.3, .28, 3.3)) for x in (.16, B[1] - .16)], tr, B[0], .04)
    sign(B[0] @ T((0, -.12, 0)), B[1], 3.05, .4, plate='#2f4f46', w=2.1, emit=2)
    cornice(P.poly, 6.45, '#f3e6cc', True, .4, .3, (A, C))
    top = 6.85
    roof_deck(P, top - .02, '#c2b59f', '#b98050')
    rail(P, top, .7, '#2f3b36', -.05)
    Rz = top + .1
    table(T((-3.4, .3, Rz)), ('#3f8a6c', '#fdf4e0', 1.05, 2.1))
    table(T((-.9, -.2, Rz)), ('#e0a03e', '#fdf4e0', 1.05, 2.1))
    table(T((1.0, 2.6, Rz)), ('#3f8a6c', '#fdf4e0', 1.05, 2.1))
    person(T((-2.2, .2, Rz)) @ R(80), '#d9694f', style='bob')
    person(T((.6, 1.1, Rz)) @ R(-40), '#4f86a8', hair='#201a1c')
    for x in (-4.4, -3.6, -2.8):
        pot(T((x, 4.4, Rz)), .95, ['#fff', '#f49ab0'])
    N = T((-1.0, 3.4, Rz))   # 屋上の小さなバー
    box(N, (0, .4, .9), (2.6, 1.5, 1.8), st)
    box(N, (0, -.36, .55), (2.4, .1, 1.0), wood('#7a4c30', 'z'))
    awning(N, 0, 1.75, 2.7, .7, .3, '#3f8a6c', '#fdf4e0')
    P2 = [(-4.7, -2.0, top), (.4, -2.0, top), (2.0, -.4, top), (2.0, 4.6, top)]
    for p in P2:
        tube([p, (p[0], p[1], top + 1.9)], .03, mat('#35302d', .5, .6))
    string_lights([(p[0], p[1], top + 1.88) for p in P2], 9, .3, 3 + g)
    cup_sign(B[0], B[1], top - .02, 1.25, '#2f4f46')


def mansard(P, z, h, inset, col):
    """上がすぼまる腰折れ屋根。"""
    a, b = P.poly(.12), P.poly(-inset)
    n = len(a)
    it = []
    for i in range(n):
        p, q = Vector((*a[i], z)), Vector((*a[(i + 1) % n], z))
        r, s = Vector((*b[i], z + h)), Vector((*b[(i + 1) % n], z + h))
        rows = int(h / .27)
        for k in range(rows):
            t = (k + .5) / rows
            u, v = p.lerp(r, t), q.lerp(s, t)
            L = (v - u).length
            c = max(1, int(L / .32))
            ang = math.degrees(math.atan2((v - u).y, (v - u).x))
            lean = math.degrees(math.atan2(inset + .12, h))
            for j in range(c):
                m = u.lerp(v, (j + .5) / c)
                it.append((tuple(m), (L / c - .02, .05, .33), R(ang) @ R(-lean + 5, 'X')))
    boxes(it, mat(col, .5, var=.14, scale=6, coat=.2), I, .01, .2)
    v = [(*p, z) for p in P.poly(.06)] + [(*p, z + h - .02) for p in P.poly(-inset - .06)]
    obj(v, [tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat(col, .7))


def globe(M, r, land=GOLD_, sea='#2f6f9a', glow=0):
    """陸を金で浮かせた地球儀。"""
    m = bpy.data.materials.new('globe')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    t = n.new('ShaderNodeTexCoord')
    z = n.new('ShaderNodeTexNoise')
    z.inputs['Scale'].default_value, z.inputs['Detail'].default_value = 1.5 / r, 5
    c = n.new('ShaderNodeValToRGB')
    c.color_ramp.interpolation = 'CONSTANT'
    c.color_ramp.elements[0].color, c.color_ramp.elements[1].color = rgb(sea), rgb(land)
    c.color_ramp.elements[1].position = .53
    l.new(t.outputs['Object'], z.inputs['Vector'])
    l.new(z.outputs[0], c.inputs[0])
    l.new(c.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value, b.inputs['Coat Weight'].default_value = .3, .6
    if glow:
        l.new(c.outputs[0], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = glow
    ball(M, r, m, 5)
    gd = mat(GOLD_, .22, 1)
    ring(M @ R(24, 'Y') @ R(90, 'X'), r * 1.14, r * .035, gd, 64)
    ring(M, r * 1.02, r * .015, gd, 64)


def shop7(g):
    """世界的Javaカフェ: 3階建ての石造りに青い屋根。角の塔に地球儀。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    LA = 5.0 + X1 - CC
    st = mat('#e9dcc6', .75, var=.05, kind='plaster')
    tr = mat('#f7eedd', .6)
    h1 = even(LA, 3, 1.55, .5, 2.25, .3)
    A, B, C = storey(P, 0, 3.3, h1, h1, st, g, '#7a2f34', 2, pattern=('stone', '#dfd0b4', .2, 3.2), hb=[(CC * .707, .1, 1.35, 2.3)])
    prism(P.poly(.12), 0, .24, mat('#8b8377', .85, var=.1, scale=6, bump=.25))
    prism(P.poly(.2), 3.2, 3.42, tr)
    h2 = even(LA, 4, .85, .3, 1.7, .25)
    storey(P, 3.4, 2.4, h2, h2, st, g, '#f7eedd', 2, inn='lit', trimc='#f7eedd', hb=[(CC * .707, .3, 1.1, 1.7)])
    for M, L in (A, C):
        for x, z, w, h in h1:
            awning(M @ T((0, -.05, 0)), x, 3.12, w + .3, .75, .36, '#93343a', '#f7e7cb', .27)
        # 2階の鉄の手すり
        N = M @ T((0, 0, 3.42))
        k = mat('#2b2a2e', .4, .7)
        box(N, (L / 2, -.2, .0), (L - .2, .42, .08), tr)
        tube([(.1, -.38, .55), (L - .1, -.38, .55)], .022, k, N)
        boxes([((.12 + i * (L - .24) / 38, -.38, .28), (.02, .02, .54)) for i in range(39)], k, N, 0)
        for x, *_ in h2:
            bush(N @ T((x, -.28, .06)), .17, GREEN, ['#e9596a', '#fff'])
        for x in (L / 3 + .1, L * 2 / 3 - .1):
            wall_lamp(M, x, 2.1, 2.4 * g)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.35, 2.3, '#7a2f34', double=True)
    steps(B)
    sign(B[0] @ T((0, -.06, 0)), B[1], 2.9, .42, plate='#5e2228', w=2.2, emit=2.2)
    cornice(P.poly, 5.78, '#f7eedd', True, .4, .3, (A, C))
    z = 6.18
    mansard(P, z, 1.7, .75, '#4d5f7c')
    prism(P.poly(-.6), z + 1.66, z + 1.8, tr)
    for M, L in (A, C):
        for x in even(L, 3, 1, 0, 1, .5):
            N = M @ T((x[0], .3, z + .1))
            box(N, (0, .3, .6), (1.0, .9, 1.2), tr)
            box(N, (0, -.13, .6), (.62, .04, .85), mat('#ffc987', .8, emit=.9 * g), 0)
            window(N @ T((0, -.17, 0)), 0, .17, .68, .9, '#f7eedd', 2, sill=False)
            lathe(N @ T((0, -.2, 1.2)) @ R(90, 'X') @ R(0), [(0, -1.0), (.58, -1.0), (.58, .08), (0, .08)], mat('#4d5f7c', .5), 24, 180)
    # 角の塔と地球儀
    bx, by = DOOR
    N = T((bx - .35, by + .35, 5.7))
    cyl(N, 1.15, 0, 2.3, st, 40)
    for a in range(8):
        W = N @ R(a * 45 + 22.5)
        box(W, (0, -1.12, 1.2), (.5, .1, 1.3), mat('#ffc987', .8, emit=.9 * g), .02)
        box(W @ R(22.5), (0, -1.14, 1.15), (.18, .16, 2.3), tr)
    for zz, r in ((0, 1.26), (2.2, 1.3), (2.32, 1.4)):
        cyl(N, r, zz, zz + .13, tr, 40)
    lathe(N @ T((0, 0, 2.45)), [(1.3, 0), (1.22, .25), (.95, .55), (.5, .75), (.3, .82), (0, .84)], mat('#4d5f7c', .45, coat=.3), 40)
    globe(N @ T((0, 0, 4.0)), .72, glow=.35)
    cyl(N @ T((0, 0, 3.2)), .14, 0, .2, mat(GOLD_, .25, 1), 20)
    flag(T((-4.4, 4.4, z + 1.7)), 1.7, '#93343a')


# ------------------------------------------------------------ 8〜11 世界の都市

def shop8(g):
    """テック街区ロースタリー: ガラスと黒い木の箱を積んだ旗艦店。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    N1, N2 = '#5ff0d8', '#ffb765'
    dk, fr = mat('#2c3238', .4, .4), '#20262b'
    LA = 5.0 + X1 - CC
    h1 = even(LA, 2, 3.0, .25, 2.9, .12)
    A, B, C = storey(P, 0, 3.5, h1, h1, dk, g, fr, 4, hb=[(CC * .707, .1, 1.6, 2.7)], bar=False, sill=False)
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.6, 2.6, '#20262b', double=True, frame='#20262b')
    steps(B, '#5a6168')
    ln = lambda p, z, c=N1, t=.045: tube([(x, y, z) for x, y in p], t, mat(c, .4, emit=5), I, True)
    prism(P.poly(.35), 3.45, 3.75, mat('#3a4148', .35, .4), I, .04)
    ln(P.poly(.36), 3.6)
    P2 = Plan(-5.0, 1.2, -1.2, 5.0, 0)
    h2 = even(6.2, 3, 1.85, .2, 2.3, .15)
    A2, _, C2 = storey(P2, 3.75, 2.75, h2, h2, dk, g, fr, 2, bar=False, sill=False, people=True)
    for M, L in (A2, C2):   # 縦の木ルーバー
        boxes([((i * .16 + .08, -.12, 1.4), (.06, .18, 2.7)) for i in range(int(L / .16)) if (i // 6) % 2], wood('#8a5b3a', 'z'), M, .008)
    prism(P2.poly(.3), 6.45, 6.72, mat('#3a4148', .35, .4), I, .04)
    ln(P2.poly(.31), 6.58, N2)
    # 2階テラス
    pl = Plan(X1 - 3.4, X1, Y0, 5.0, CC)
    rail(P, 3.75, .7, '#20262b', .15, glass('#d6fff6'))
    for p in ((-3.6, -1.75), (-1.6, -1.75), (1.75, 1.4), (1.75, 3.6)):
        pot(T((*p, 3.75)), .85, None, TEAL if p[0] < -2 else GREEN, '#3a4148')
    # 屋上: 太陽光パネル・緑・ドローンポート
    for i in range(3):
        for j in range(2):
            N = T((-4.0 + i * 1.35, 2.6 + j * 1.5, 6.95)) @ R(24, 'X')
            box(N, (0, 0, .1), (1.2, 1.15, .05), mat('#1d3f7a', .12, .3, coat=1, var=0), .01)
            boxes([((-.4 + k * .4, 0, .13), (.015, 1.1, .01)) for k in range(3)] + [((0, -.38 + k * .38, .13), (1.15, .015, .01)) for k in range(3)], mat('#b9c4cf', .3, .8), N, 0)
    N = T((-.6, 1.0, 6.72))
    cyl(N, 1.15, 0, .1, mat('#4a525a', .5, .3), 40)
    ring(N @ T((0, 0, .11)), .95, .03, mat(N1, .4, emit=5), 48)
    text(N @ T((0, 0, .12)) @ R(45) @ R(-90, 'X'), 'J', 1.0, mat('#e8fffb', .4, emit=1.5), .005)
    D = N @ T((0, 0, 1.05)) @ R(20)   # 配達ドローン
    box(D, (0, 0, 0), (.42, .42, .16), mat('#e9edf0', .3, coat=.5), .06)
    box(D, (0, 0, -.26), (.36, .36, .3), wood('#b98a58', 'x', .8), .02)
    for a in range(4):
        W = D @ R(45 + 90 * a)
        tube([(0, 0, .02), (.52, 0, .08)], .03, mat('#3a4148', .4, .5), W)
        cyl(W @ T((.52, 0, .1)), .27, 0, .015, glass('#cfeee8'), 24)
        ball(W @ T((.52, 0, .08)), .04, mat(N1, .4, emit=5), 2)
    # 立体の光るカップ
    cyl(T((*DOOR, 3.75)), .55, 0, .25, mat('#20262b', .4, .4), 32)
    cup(T((*DOOR, 4.05)) @ R(30), 1.1, '#eafffa')
    for r, z in ((.95, 4.35), (1.1, 4.7)):
        ring(T((*DOOR, z)), r, .025, mat(N1, .4, emit=6), 48)
    for M, L in (A, C):
        sign(M @ T((0, -.38, 0)), L, 3.62 + .42, .72, '#eafffa', 3)


def shop9(g):
    """全国Java Café連合: 列柱と時計塔の本部。旗がはためく。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    LA = 5.0 + X1 - CC
    st = mat('#dcdfe6', .7, var=.05, kind='plaster')
    tr = mat('#f3f3f2', .5)
    bl = '#2f55a4'
    h1 = even(LA, 3, 1.35, .6, 2.6, .35)
    A, B, C = storey(P, 0, 4.0, h1, h1, st, g, bl, 2, hb=[(CC * .707, .1, 1.45, 2.6)], pattern=('stone', '#d3d6de', .25, 3.9))
    prism(P.poly(.4), 0, .2, tr)
    prism(P.poly(.25), .2, .32, tr)
    for M, L in (A, C):
        for x in [L * i / 3 + (.22 if i == 0 else -.22 if i == 3 else 0) for i in range(4)]:   # 列柱
            N = M @ T((x, -.24, .3))
            lathe(N, [(0, 0), (.27, 0), (.27, .12), (.21, .2), (.2, .3), (.17, 3.2), (.2, 3.3), (.27, 3.42), (.27, 3.55), (0, 3.55)], tr, 24)
        sign(M @ T((0, -.32, 0)), L, 4.18, .42, '#fff2d4', 2.4)
        for i, x in enumerate(even(L, 3, 1, 0, 1, .35)):   # 垂れ幕
            N = M @ T((x[0], -.42, 3.55))
            boxes([((0, 0, 0), (.5, .02, .04))], mat(GOLD_, .3, 1), N, 0)
    prism(P.poly(.5), 3.85, 4.45, tr, I, .04)
    prism(P.poly(.6), 4.45, 4.58, tr, I, .03)
    P2 = Plan(-4.7, 1.6, -1.6, 4.7, 1.3)
    LB = 4.7 + 1.6 - 1.3
    h2 = even(LB, 4, .8, .35, 1.35, .25)
    A2, _, C2 = storey(P2, 4.58, 2.1, h2, h2, st, g, bl, 2, inn='lit', trimc='#f3f3f2')
    cornice(P2.poly, 6.62, '#f3f3f2', True, .36, .26, P2.faces(0)[::2])
    roof_deck(P2, 6.96, '#8d95a5')
    hip(T((-1.55, 1.55, 0)), 6.3, 6.3, 6.94, 1.35, '#4a72b8', .22, .12)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.45, 2.6, bl, double=True)
    steps(B, '#c9ccd4', 2.0)
    # 角の時計塔
    N = T((DOOR[0] - .4, DOOR[1] + .4, 4.5)) @ R(45)
    box(N, (0, 0, 1.6), (1.9, 1.9, 3.2), st, .04)
    boxes([((sx * .93, sy * .93, 1.6), (.22, .22, 3.2)) for sx in (-1, 1) for sy in (-1, 1)] + [((0, 0, z), (2.2, 2.2, .14)) for z in (.1, 3.15)], tr, N, .03)
    for a in (0, 90, -90):
        W = N @ R(a) @ T((0, -.97, 1.42)) @ R(90, 'X')
        cyl(W, .68, 0, .06, mat(GOLD_, .25, 1), 48)
        cyl(W, .6, .04, .08, mat('#fff4d6', .5, emit=1.6), 48)
        k = mat('#1f2a44', .5)
        for q in range(12):
            box(W @ R(q * 30), (0, .5, .09), (.03 if q % 3 else .06, .1, .02), k, 0)
        box(W @ R(-60), (0, .17, .1), (.055, .36, .02), k, 0)
        box(W @ R(55), (0, .23, .11), (.04, .5, .02), k, 0)
    lathe(N @ R(45) @ T((0, 0, 3.2)), [(1.5, 0), (1.35, .12), (.55, 1.15), (.1, 1.75), (0, 1.8)], mat('#3c5f9e', .4, coat=.3), 4)
    ball(N @ T((0, 0, 5.05)), .14, mat(GOLD_, .2, 1), 3)
    for i, x in enumerate((-4.4, -2.9, -1.4)):
        flag(T((x, -2.35, 4.58)), 1.5, ('#3c6fd0', '#e8b84a', '#d9534a')[i])
        flag(T((2.35, 1.4 + i * 1.5, 4.58)), 1.5, ('#d9534a', '#e8b84a', '#3c6fd0')[i])


def pagoda_roof(M, w, z, rise, col='#3f7f74', ov=.9, top=.0, tip=.42):
    """反りのある屋根。隅を持ち上げる。"""
    n = 16
    W = w / 2 + ov
    v, f = [], []
    rows = 9
    for r in range(rows + 1):
        t = r / rows
        a = W * (1 - t) + top * t
        zz = z + rise * (t ** 1.6)
        for s in range(4):
            for i in range(n):
                q = -1 + 2 * i / n
                x, y = ((q, -1), (1, q), (-q, 1), (-1, -q))[s]
                lift = tip * abs(q) ** 4 * (1 - t) ** 2
                v.append((x * a, y * a, zz + lift))
    m = 4 * n
    for r in range(rows):
        for i in range(m):
            f.append((r * m + i, r * m + (i + 1) % m, (r + 1) * m + (i + 1) % m, (r + 1) * m + i))
    o = obj(v, f, mat(col, .4, var=.1, scale=5, coat=.4), M, 0, True)
    o.modifiers.new('s', 'SOLIDIFY').thickness = .1
    rib = mat(col, .35, var=.05, coat=.4)
    for s in range(4):   # 瓦の筋
        for i in range(0, 25):
            q = -1 + 2 * i / 24
            pts = []
            for r in range(rows + 1):
                t = r / rows
                a = W * (1 - t) + top * t
                lim = a
                x = q * W
                if abs(x) > lim:
                    break
                pts.append((x, -a, z + rise * t ** 1.6 + tip * abs(x / max(a, .01)) ** 4 * (1 - t) ** 2 + .05))
            if len(pts) > 1:
                tube(pts, .035, rib, M @ R(90 * s), res=1)
    gd = mat(GOLD_, .25, 1)
    for s in range(4):
        N = M @ R(90 * s)
        pts = []
        for r in range(rows + 1):
            t = r / rows
            a = W * (1 - t) + top * t
            pts.append((a, -a, z + rise * t ** 1.6 + tip * (1 - t) ** 2 + .07))
        tube(pts, .06, gd, N)
        lantern(N @ T((W - .05, -W + .05, z + tip - .35)), .8, '#ff6a4a', 5)
        tube([(-W, -W, z + tip), *[(-W + 2 * W * i / 16, -W, z + tip * abs(-1 + i / 8) ** 4) for i in range(1, 16)], (W, -W, z + tip)], .05, gd, N)


def shop10(g):
    """アジア太平洋チェーン: 朱塗りの三重の楼閣。提灯が揺れる。"""
    P = Plan(-4.7, X1 - .1, Y0 + .1, 4.7, CC)
    LA = 4.7 + X1 - .1 - CC
    rd = mat('#b5392c', .5, var=.06, coat=.2)
    wl = mat('#f3e3c8', .8, var=.05)
    h1 = even(LA, 3, 1.4, .5, 2.2, .3)
    A, B, C = storey(P, 0, 3.4, h1, h1, wl, g, '#8f2a20', 3, hb=[(CC * .707, .1, 1.45, 2.4)], sill=False)
    prism(P.poly(.35), 0, .2, mat('#8a8580', .85, var=.1, bump=.3))
    for M, L in (A, C):
        for i in range(4):
            x = L * i / 3
            cyl(M @ T((min(max(x, .12), L - .12), -.12, .2)), .14, 0, 3.2, rd, 20)
        boxes([((L / 2, -.1, z), (L, .16, .2)) for z in (.42, 3.0)], rd, M, .02)
        sign(M @ T((0, -.16, 0)), L, 3.0, .38, '#ffe2a0', 2.5)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.45, 2.4, '#8f2a20', double=True, frame='#5e1c16')
    steps(B, '#a29c94')
    cx, cy = P.mid
    M = T((cx, cy, 0))
    pagoda_roof(M, 6.9, 3.35, 1.0, top=2.4, ov=.55, tip=.35)
    for z, w, hh, r, ov, tp in ((4.25, 4.8, 1.5, .8, .7, 1.7), (6.35, 3.2, 1.3, 1.5, .65, .0)):
        Q = Plan(cx - w / 2, cx + w / 2, cy - w / 2, cy + w / 2, 0)
        hs = even(w, 3 if w > 4 else 2, 1.0, .25, .95, .2)
        A2, _, C2 = storey(Q, z, hh, hs, hs, wl, g, '#8f2a20', 3, inn='lit', sill=False)
        for F, L in (A2, C2):
            boxes([((L * i / (3 if w > 4 else 2), -.06, hh / 2), (.17, .16, hh)) for i in range(4 if w > 4 else 3)] + [((L / 2, -.06, q), (L, .14, .13)) for q in (.1, hh - .08)], rd, F, .02)
            tube([(-.2, -.4, .3), (L + .2, -.4, .3)], .03, rd, F)
            boxes([((-.2 + i * (L + .4) / 14, -.4, .1), (.04, .04, .4)) for i in range(15)], rd, F, 0)
        prism(Q.poly(.45), z - .12, z, rd)
        pagoda_roof(M, w, z + hh, r, top=tp, ov=ov, tip=.38)
    N = M @ T((0, 0, 9.1))
    lathe(N, [(0, 0), (.2, 0), (.24, .12), (.1, .22), (.16, .36), (.06, .5), (.03, .95), (0, 1.0)], mat(GOLD_, .22, 1), 24)
    for F, L in (A, C):
        for i in range(5):
            lantern(F @ T((.5 + i * (L - 1) / 4, -.62, 2.72)), .8, '#ff6a4a', 5)
    for p in ((-5.4, 5.3),):
        tree(T((*p, .05)), 1.0, SAKURA)


def shop11(g):
    """世界開発者ラウンジ: 円盤を重ねたガラスの塔。光の輪が回る。"""
    P = Plan(-5.0, X1, Y0, 5.0, CC)
    PK, BL = '#ff6ad5', '#7ab8ff'
    dk = mat('#2a2438', .35, .4)
    LA = 5.0 + X1 - CC
    h1 = even(LA, 2, 3.0, .25, 2.6, .12)
    A, B, C = storey(P, 0, 3.2, h1, h1, dk, g, '#1d1828', 4, hb=[(CC * .707, .1, 1.6, 2.5)], bar=False, sill=False)
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.6, 2.45, '#1d1828', double=True, frame='#1d1828')
    steps(B, '#5b5470')
    prism(P.poly(.3), 3.15, 3.45, dk, I, .05)
    tube([(x, y, 3.3) for x, y in P.poly(.31)], .045, mat(PK, .4, emit=5), I, True)
    for F, L in (A, C):
        sign(F @ T((0, -.33, 0)), L, 3.75, .7, '#ffe6fa', 3)
    M = T((-1.35, 1.35, 0))
    z = 3.45
    for i, (r, h) in enumerate(((3.0, 1.25), (2.45, 1.15), (2.7, 1.15))):   # 円形の階
        cyl(M @ T((0, 0, z)), r - .75, 0, h, mat('#d98f6a', .9, emit=.1 * g), 48)
        lathe(M @ T((0, 0, z)), [(r - .1, 0), (r - .1, h)], glass('#e9dcff'), 64)
        n = 28
        boxes([(((r - .08) * math.cos(2 * math.pi * k / n), (r - .08) * math.sin(2 * math.pi * k / n), h / 2), (.05, .05, h), R(360 * k / n)) for k in range(n)], dk, M @ T((0, 0, z)), 0)
        for k in range(12):
            W = M @ T((0, 0, z)) @ R(k * 30 + 12 * i)
            if k % 3 == 0:
                person(W @ T((0, -r + .42, .02)), random.choice(['#4f86a8', '#d9694f', '#e4b04c', '#b06ad0']), s=.62, hair='#201a1c')
            else:
                cyl(W @ T((0, -r + .4, 0)), .14, 0, .4, mat('#8a5b3a', .5), 14)
        z += h
        cyl(M @ T((0, 0, z)), r + .35, 0, .2, dk, 64)
        ring(M @ T((0, 0, z + .1)), r + .36, .04, mat((PK, BL, PK)[i], .4, emit=5), 72)
        for k in range(10):
            if i < 2:
                bush(M @ T((0, 0, z + .16)) @ R(k * 36) @ T((0, -r - .1, 0)), .18, VIOLET if k % 2 else TEAL)
        z += .2
    # 天辺のドームと光の輪
    lathe(M @ T((0, 0, z)), [(1.45 * math.cos(a), 1.2 * math.sin(a)) for a in [i * math.pi / 2 / 10 for i in range(11)]], glass('#ffe1f6'), 48)
    cup(M @ T((0, 0, z + .05)) @ R(30), .95, '#fff0fa')
    for k, c in ((0, PK), (60, BL), (120, PK)):
        ring(M @ T((0, 0, z + .6)) @ R(k) @ R(70, 'X'), 1.62, .03, mat(c, .4, emit=6), 72)
    rail(P, 3.45, .6, '#1d1828', .12, glass('#f3dcff'))
    for p in ((-4.4, -1.8), (1.7, 4.3), (1.75, 2.9)):
        pot(T((*p, 3.45)), .85, None, VIOLET, '#3a3350')


# ----------------------------------------------------------------- 12〜16 宇宙へ

def module(M, L, r, g, stripe='#e8743b', win=3):
    """横に寝かせた居住モジュール（+x 方向）。"""
    w = mat('#eef0f2', .35, .1, var=.03, coat=.3)
    N = M @ R(90, 'Y')
    lathe(N, [(0, -L / 2 - .3), (r * .6, -L / 2 - .3), (r, -L / 2), (r, L / 2), (r * .6, L / 2 + .3), (0, L / 2 + .3)], w, 40)
    for x in (-L / 2 + .15, L / 2 - .15):
        ring(N @ T((0, 0, x)), r + .01, .06, mat(stripe, .4), 48)
    for i in range(win):
        W = M @ T((-L / 2 + (i + .5) * L / win, 0, 0)) @ R(22, 'X') @ T((0, -r + .02, 0)) @ R(90, 'X')
        ring(W, .32, .06, mat('#9aa3ad', .35, .7), 32)
        cyl(W, .3, -.05, .02, mat('#ffcf8c', .3, emit=1.0 * g), 32)
    boxes([((-L / 2 + .5 + i * .7, 0, r + .02), (.5, .5, .08)) for i in range(int(L / .75))], mat('#c4cad1', .5, .3), M, .02)
    for s in (-1, 1):
        box(M, (s * L * .32, 0, -r * .72), (.25, r * 1.5, r * .7), mat('#8b939d', .5, .5), .04)


def dome(M, r, tint='#dff6ff', col='#cfd6dd', n=10, h=1.0):
    """骨組みつきのガラスドーム。"""
    pr = [(r * math.cos(a), r * h * math.sin(a)) for a in [i * math.pi / 2 / 12 for i in range(13)]]
    lathe(M, pr, glass(tint, 1.3), 64)
    k = mat(col, .35, .6)
    for i in range(n):
        tube([(p, 0, q) for p, q in pr], .035, k, M @ R(i * 360 / n))
    for i in (0, 4, 8):
        ring(M @ T((0, 0, pr[i][1])), pr[i][0], .04 if i else .09, k, 64)


def shop12(g):
    """軌道コーヒーベース: 白いモジュールと温室ドームの宇宙ステーション。"""
    P = Plan(-4.4, X1, Y0, 4.4, CC)
    w = mat('#eceff2', .4, .1, var=.03, coat=.2)
    LA = 4.4 + X1 - CC
    h1 = even(LA, 2, 2.3, .6, 1.9, .2)
    A, B, C = storey(P, 0, 3.0, h1, h1, w, g, '#9aa3ad', 3, hb=[(CC * .707, .1, 1.4, 2.4)], bar=False, sill=False)
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.4, 2.35, '#e8743b', double=True, frame='#9aa3ad')
    steps(B, '#aab2bb')
    prism(P.poly(.2), 0, .22, mat('#8b939d', .5, .5))
    for M, L in (A, C):
        box(M, (L / 2, -.04, .42), (L, .1, .16), mat('#e8743b', .45))
        sign(M @ T((0, -.22, 0)), L, 3.02, .6, '#eaf8ff', 3)
    prism(P.poly(.22), 2.95, 3.2, w, I, .06)
    tube([(x, y, 2.98) for x, y in P.poly(.24)], .04, mat('#6fe3ff', .4, emit=6), I, True)
    M = T((-.9, .9, 3.2))
    cyl(M, 2.75, 0, .3, w, 64)
    for i in range(9):   # ドームの中のコーヒーの森
        a = i * 40
        N = M @ R(a) @ T((1.75, 0, .3))
        tree(N, .5, (GREEN, FRESH, DEEP)[i % 3])
        bush(N @ T((-.5, .5, 0)), .24, FRESH, ['#e9463a', '#ffd95e'])
    cup(M @ T((0, 0, .32)) @ R(30), 1.1)
    dome(M @ T((0, 0, .3)), 2.6)
    lamp((-.9, .9, 5.4), '#ffe2b0', 260, .8)
    module(T((-5.2, .9, 1.35)) @ R(90), 5.0, 1.05, g)
    # 太陽電池の翼とアンテナ
    for s, y in ((1, 3.4), (1, -1.6)):
        N = T((-5.2, y, 3.0))
        tube([(0, 0, -.8), (0, 0, 1.0)], .07, mat('#8b939d', .4, .7), N)
        W = N @ T((0, 0, 1.2)) @ R(45) @ R(38, 'X')
        box(W, (0, 0, 0), (3.6, 1.25, .05), mat('#23408c', .15, .4, coat=1, var=0), .01)
        boxes([((-1.8 + i * .45, 0, .03), (.03, 1.25, .02)) for i in range(9)] + [((0, q, .03), (3.6, .03, .02)) for q in (-.6, 0, .6)], mat('#e2b04a', .3, .9), W, 0)
    N = T((1.2, 3.9, 3.2))
    cyl(N, .09, 0, 1.1, mat('#8b939d', .4, .7), 12)
    D = N @ T((0, 0, 1.3)) @ R(35) @ R(50, 'X')
    lathe(D, [(0, 0), (.4, .06), (.75, .24), (.95, .46), (.93, .48), (.7, .27), (.35, .1), (0, .05)], w, 40)
    tube([(0, 0, .05), (0, 0, .7)], .025, mat('#8b939d', .4, .7), D)
    ball(D @ T((0, 0, .72)), .07, mat('#ff5a4a', .4, emit=6), 2)


def rocket(M, s=1.0, c='#e8743b'):
    N = M @ S(s)
    w = mat('#f3f1ea', .3, coat=.6, var=.02)
    r = mat(c, .3, coat=.6)
    lathe(N, [(0, .5), (.42, .5), (.55, 1.0), (.62, 1.8), (.55, 2.7), (.42, 3.25)], w, 40)
    lathe(N, [(.42, 3.25), (.25, 3.75), (.08, 4.1), (0, 4.15)], r, 40)
    lathe(N, [(.0, .35), (.36, .2), (.3, .5), (.0, .5)], mat('#5b626d', .4, .7), 32)
    ring(N @ T((0, 0, 1.05)), .565, .03, r, 40)
    for a in range(3):
        W = N @ R(a * 120 - 45)
        obj([(-.04, -.5, 1.3), (-.04, -1.05, .5), (-.04, -1.05, .0), (-.04, -.42, .55), (.04, -.5, 1.3), (.04, -1.05, .5), (.04, -1.05, .0), (.04, -.42, .55)],
            [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], r, W, .03)
    W = N @ R(45) @ T((0, -.58, 2.2)) @ R(90, 'X')
    ring(W, .24, .055, mat(GOLD_, .25, 1), 32)
    cyl(W, .23, -.06, .02, mat('#ffd99a', .2, emit=2.5), 32)


def shop13(g):
    """惑星間ブリュー拠点: 赤い惑星のドーム街。豆を積んだロケットが待つ。"""
    w = mat('#f0e6da', .5, var=.05, coat=.2)
    ac_ = '#ff9a4a'
    P = Plan(-1.9, X1, Y0, 1.9, CC)
    N = T((-1.3, 1.3, 0))
    cyl(N, 3.75, 0, .35, mat('#a9785e', .7, var=.08), 72)
    # 正面の玄関棟
    LA = 1.9 + X1 - CC
    h1 = even(LA, 1, 1.7, .6, 1.7, .2)
    A, B, C = storey(P, 0, 2.8, h1, h1, w, g, '#8b6a58', 2, hb=[(CC * .707, .1, 1.4, 2.35)], bar=False, sill=False)
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.4, 2.3, '#c9543c', double=True, frame='#8b6a58')
    steps(B, '#b9907a')
    prism(P.poly(.22), 2.75, 3.0, w, I, .06)
    tube([(x, y, 2.8) for x, y in P.poly(.24)], .04, mat(ac_, .4, emit=6), I, True)
    sign(B[0] @ T((0, -.22, 0)), B[1], 3.3, .62, '#fff0dc', 3)
    # 大ドーム
    cyl(N, 3.3, .3, 1.9, w, 72)
    for i in range(18):
        a = i * 20 + 4
        W = N @ R(a)
        box(W, (0, -3.28, 1.1), (.62, .1, .85), mat('#ffcf8c', .3, emit=1.1 * g), .04)
    ring(N @ T((0, 0, 1.92)), 3.32, .09, mat('#c9543c', .4), 72)
    M = N @ T((0, 0, 1.95))
    for i in range(10):
        W = M @ R(i * 36) @ T((2.2, 0, 0))
        (tree if i % 2 else pine)(W, .55, (GREEN, TEAL)[i % 2] if i % 2 else DEEP)
    for i in range(4):
        table(M @ R(45 + i * 90) @ T((1.1, 0, .0)))
    cup(M @ R(-15), 1.0)
    dome(M, 3.15, '#ffeede', '#d9a88a', 12)
    lamp((-1.3, 1.3, 4.4), '#ffd9a0', 320, 1)
    # 小ドームと連絡通路
    for p, r in (((-6.4, .4), 1.0), ((-.4, 6.4), 1.0)):
        W = T((*p, 0))
        cyl(W, r + .1, 0, .7, w, 48)
        dome(W @ T((0, 0, .7)), r, '#ffeede', '#d9a88a', 8)
        for k in range(5):
            bush(W @ R(k * 72) @ T((.6, 0, .7)), .28, (FRESH, TEAL)[k % 2], ['#e9463a'])
        lamp((*p, 1.6), '#ffd9a0', 40, .4)
    # ロケットと発射台
    W = T((-5.4, 5.4, 0))
    cyl(W, 1.35, 0, .3, mat('#6d625e', .6, .4), 40)
    ring(W @ T((0, 0, .31)), 1.1, .04, mat(ac_, .4, emit=6), 48)
    rocket(W @ T((0, 0, .2)), 1.5)
    k = mat('#8b7f7a', .5, .6)
    G = W @ R(-45) @ T((1.55, .5, .3))
    boxes([((sx * .28, sy * .28, 2.6), (.07, .07, 5.2)) for sx in (-1, 1) for sy in (-1, 1)] + [((0, sy * .28, .3 + i * .6), (.6, .05, .05)) for sy in (-1, 1) for i in range(9)] + [((sx * .28, 0, .3 + i * .6), (.05, .6, .05)) for sx in (-1, 1) for i in range(9)], k, G, 0)


def crystal(M, h, r, col, glow=1.6):
    n = 6
    v = [(0, 0, 0)] + [(r * .7 * math.cos(i * 1.047), r * .7 * math.sin(i * 1.047), 0) for i in range(n)] + [(r * math.cos(i * 1.047), r * math.sin(i * 1.047), h * .7) for i in range(n)] + [(0, 0, h)]
    f = [(0, 1 + (i + 1) % n, 1 + i) for i in range(n)] + [(1 + i, 1 + (i + 1) % n, 7 + (i + 1) % n, 7 + i) for i in range(n)] + [(7 + i, 7 + (i + 1) % n, 13) for i in range(n)]
    m = kit._mats.get(('cr', col))
    if not m:
        m = bpy.data.materials.new('cr')
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value, b.inputs['Roughness'].default_value = rgb(col), .08
        b.inputs['Coat Weight'].default_value = 1
        b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = rgb(col), glow
        lw = m.node_tree.nodes.new('ShaderNodeLayerWeight')
        ml = m.node_tree.nodes.new('ShaderNodeMath')
        ml.operation = 'MULTIPLY'
        ml.inputs[1].default_value = glow * 1.3
        m.node_tree.links.new(lw.outputs['Facing'], ml.inputs[0])
        m.node_tree.links.new(ml.outputs[0], b.inputs['Emission Strength'])
        kit._mats[('cr', col)] = m
    obj(v, f, m, M, .015)


def shop14(g):
    """銀河Javaロースタリー: 輪をまとった巨大な焙煎球。水晶の浮島に建つ。"""
    P = Plan(-4.6, X1, Y0, 4.6, CC)
    st = mat('#4a4478', .5, var=.06, coat=.2)
    LA = 4.6 + X1 - CC
    h1 = even(LA, 3, 1.4, .55, 1.9, .3)
    A, B, C = storey(P, 0, 3.0, h1, h1, st, g, '#e2b04a', 2, hb=[(CC * .707, .1, 1.4, 2.35)], sill=False)
    gd = mat(GOLD_, .22, 1)
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.4, 2.3, '#6a4ab0', double=True, frame='#c99a3c')
    steps(B, '#8d86b8')
    prism(P.poly(.25), 0, .22, mat('#6d66a0', .6))
    prism(P.poly(.3), 2.95, 3.2, st, I, .05)
    prism(P.poly(.34), 3.2, 3.28, gd, I, .02)
    for F, L in (A, C):
        boxes([((x, -.06, 1.6), (.16, .12, 2.75)) for x in [L * i / 3 + (.1 if i == 0 else -.1 if i == 3 else 0) for i in range(4)]], gd, F, .02)
        sign(F @ T((0, -.34, 0)), L, 3.62, .7, '#f3e6ff', 3)
    M = T((-1.25, 1.25, 3.28))
    for i, (r, h) in enumerate(((3.1, .35), (2.6, .35), (2.1, .4))):
        cyl(M @ T((0, 0, i * .35)), r, 0, h, st, 64)
        ring(M @ T((0, 0, i * .35 + h)), r, .035, gd, 64)
    # 焙煎球: 銅の球の中で豆が光る
    C0 = M @ T((0, 0, 3.05))
    cop = mat('#d98a52', .22, 1, var=.08, scale=2)
    ball(C0, 1.95, cop, 5)
    for a in range(6):
        ring(C0 @ R(a * 30) @ R(90, 'X'), 1.965, .03, gd, 72)
    for z, r in ((-.95, 1.7), (0, 1.96), (.95, 1.7)):
        ring(C0 @ T((0, 0, z)), r, .045, gd, 72)
    W = C0 @ R(45) @ R(-12, 'X') @ T((0, -1.86, 0)) @ R(90, 'X')
    ring(W, .85, .13, gd, 48)
    cyl(W, .82, -.2, .05, mat('#ffb35a', .3, emit=4.5), 48)
    for i in range(16):
        q, r = i * 2.4, .2 * math.sqrt(i)
        ball(W @ T((r * math.cos(q), r * math.sin(q), .08)), .12, mat('#5a2f18', .4, coat=.4), 2, (1, .7, .6))
    # 土星の輪（光の粒の帯）
    RM = C0 @ R(20) @ R(16, 'X') @ R(-10, 'Y')
    for a, b, c, e in ((2.55, 2.75, '#b79bff', 2.6), (2.82, 3.2, '#ffd98a', 2.2), (3.27, 3.38, '#7ae0ff', 3.4)):
        lathe(RM, [(a, 0), (b, .002)], mat(c, .5, emit=e), 128)
    for i in range(46):
        a, r = random.uniform(0, 6.28), random.uniform(2.6, 3.7)
        ball(RM @ T((r * math.cos(a), r * math.sin(a), random.uniform(-.1, .15))), random.uniform(.04, .1), mat(random.choice(['#8a5a34', '#ffe6b0', '#b79bff']), .5, emit=random.choice([0, 0, 2])), 2, (1.2, .8, .8))
    for p, hs in (((-6.9, -5.7), 2.0), ((-6.2, 5.6), 3.0), ((6.0, 7.0), 2.6), ((-6.7, .6), 1.8), ((1.8, 6.7), 2.0)):
        for i in range(5):
            a = i * 72
            crystal(T((p[0] + .35 * math.cos(a) * (i > 0), p[1] + .35 * math.sin(a) * (i > 0), 0)) @ R(a) @ R(16 if i else 3, 'X'), hs * (1 if i == 0 else random.uniform(.35, .65)), .24 if i == 0 else .15, ('#8a6aff', '#5ad8ff', '#ff8ae0')[(i + int(hs * 10)) % 3])
    for p in ((-4.4, 6.0), (3.6, 7.0)):
        tree(T((*p, 0)), .9, VIOLET, '#5a4a78')


def gear(M, r, t, m, n=16, holes=6):
    """歯車（M の xy 面）。"""
    v = []
    k = []
    for i in range(n * 4):
        a = 2 * math.pi * i / (n * 4)
        rr = r if i % 4 in (0, 1) else r * .85
        k.append((rr * math.cos(a), rr * math.sin(a)))
    c = len(k)
    inn = [(r * .62 * math.cos(2 * math.pi * i / c), r * .62 * math.sin(2 * math.pi * i / c)) for i in range(c)]
    v = [(*p, 0) for p in k] + [(*p, t) for p in k] + [(*p, 0) for p in inn] + [(*p, t) for p in inn]
    f = []
    for i in range(c):
        j = (i + 1) % c
        f += [(i, j, c + j, c + i), (c + i, c + j, 3 * c + j, 3 * c + i), (3 * c + i, 3 * c + j, 2 * c + j, 2 * c + i), (2 * c + i, 2 * c + j, j, i)]
    obj(v, f, m, M, .015)
    for i in range(holes):
        box(M @ R(i * 360 / holes), (r * .36, 0, t / 2), (r * .62, r * .1, t * .7), m, .01)
    cyl(M, r * .17, -.03, t + .05, m, 24)


def shop15(g):
    """時空アーカイブカフェ: 大時計と歯車の図書館。扉の先は別の時代。"""
    P = Plan(-4.8, X1, Y0, 4.8, CC)
    st = mat('#3a4a63', .6, var=.07, kind='plaster')
    LA = 4.8 + X1 - CC
    br, gd, cy = mat('#b5793c', .3, .95, var=.08), mat(GOLD_, .22, 1), '#5af0e0'
    h1 = even(LA, 3, 1.35, .5, 2.15, .3)
    A, B, C = storey(P, 0, 3.3, h1, h1, st, g, '#8a5a2c', 2, pattern=('stone', '#46587a', .2, 3.2), hb=[(CC * .707, .1, 1.4, 2.35)])
    prism(P.poly(.15), 0, .24, mat('#5d6a80', .8, var=.1, bump=.3))
    door(B[0] @ T((0, 0, .06)), B[1] / 2, 1.4, 2.3, '#1f7f7a', double=True, frame='#8a5a2c')
    steps(B, '#7d889c')
    prism(P.poly(.22), 3.2, 3.42, br, I, .03)
    for F, L in (A, C):
        sign(F @ T((0, -.2, 0)), L, 3.02, .44, '#ffe6b0', 2.5, plate='#26324a', w=2.4)
        for x in (L / 3, L * 2 / 3):
            wall_lamp(F, x, 2.2, 2.4 * g, '#8a5a2c')
    P2 = Plan(-4.6, .9, -.9, 4.6, 0)
    h2 = even(5.5, 4, .75, .25, 1.75, .3)
    A2, _, C2 = storey(P2, 3.42, 2.3, h2, h2, st, g, '#8a5a2c', 2, inn=None, trimc='#b98a4a')
    # 2階は一面の書架
    prism(P2.poly(-.5), 3.42, 5.7, mat('#5a3420', .7), I, 0)
    prism(P2.poly(-.1), 5.6, 5.7, mat('#5a3420', .7), I, 0)
    for F, L in (A2, C2):
        for r in range(4):
            x = .2
            while x < L - .2:
                w_, h_ = random.uniform(.06, .12), random.uniform(.32, .46)
                box(F, (x, .42, .3 + r * .52 + h_ / 2), (w_, .16, h_), mat(random.choice(['#b5483a', '#2f7f86', '#d9a24a', '#6a4a8a', '#e6d6b0', '#3f7a52']), .7, emit=.5 * (g > 2)), .006)
                x += w_ + .02
        o = lamp((0, 0, 0), '#ffc98a', 420, L, 'AREA', shape=.4)
        o.matrix_world = F @ T((L / 2, .3, 2.15))
    cornice(P2.poly, 5.7, '#b98a4a', True, .36, .24, P2.faces(0)[::2])
    # 大時計（角の正面）と歯車
    N = T((DOOR[0] - .55, DOOR[1] + .55, 3.42)) @ R(45)
    box(N, (0, .5, 1.95), (3.0, 1.5, 3.9), st, .05)
    for s in (-1, 1):
        box(N, (s * 1.5, .5, 1.95), (.26, 1.7, 3.9), br, .04)
    box(N, (0, .5, 3.95), (3.5, 2.0, .2), br, .04)
    lathe(N @ T((0, .5, 4.05)) @ R(45), [(2.1, 0), (1.9, .1), (.9, .9), (.2, 1.4), (0, 1.45)], mat('#1f7f7a', .35, coat=.4), 4)
    ball(N @ T((0, .5, 5.6)), .18, gd, 3)
    W = N @ T((0, -.3, 2.2)) @ R(90, 'X')
    cyl(W, 1.42, 0, .12, gd, 72)
    cyl(W, 1.26, .08, .15, mat('#fff0c8', .5, emit=1.7), 72)
    k = mat('#26324a', .4, .5)
    for q in range(60):
        box(W @ R(q * 6), (0, 1.12, .17), (.02 if q % 5 else .07, .1 if q % 5 else .22, .02), k, 0)
    gear(W @ T((0, 0, .15)), .5, .04, br, 14)
    box(W @ R(-55), (0, .36, .21), (.09, .78, .03), k, .01)
    box(W @ R(62), (0, .5, .24), (.06, 1.08, .03), k, .01)
    cyl(W, .1, .2, .3, gd, 20)
    for x, z, r, m in ((-1.75, .7, .75, br), (-1.1, -.15, .5, gd), (1.7, .8, .7, gd), (1.95, 1.9, .5, br), (-1.95, 1.9, .5, gd)):
        gear(N @ T((x, -.42, z)) @ R(90, 'X') @ R(random.uniform(0, 20)), r, .12, m)
    # 屋上に開いた時の門と、吸い込まれる本
    G = T((-2.6, 2.6, 6.0)) @ R(45) @ S(.8)
    cyl(G, 1.3, 0, .2, br, 40)
    V = G @ T((0, 0, 1.75)) @ R(90, 'X')
    ring(V, 1.45, .17, gd, 72)
    for i in range(12):
        box(V @ R(i * 30), (0, 1.45, 0), (.2, .3, .42), br, .03)
    for i, c in enumerate(('#d8fffa', '#8af5ea', cy, '#2fb8c8', '#1f7fa8')):
        cyl(V, .28 + i * .26, -.02 - i * .012, .0 - i * .012, mat(c, .4, emit=3.4 - i * .5), 48)
    for i in range(9):
        a = i * .7
        H_ = G @ T((math.cos(a) * (1.9 + .1 * i), -.6 - .25 * i % 1.4, 1.2 + .28 * i)) @ R(i * 50) @ R(30, 'X')
        box(H_, (0, 0, 0), (.34, .44, .09), mat(('#b5483a', '#d9a24a', '#6a4a8a')[i % 3], .6), .012)
        box(H_, (.015, 0, 0), (.33, .41, .06), mat('#fff3d6', .8), .005)
    for p in ((-5.4, 5.6), (4.4, 7.0)):
        tree(T((*p, 0)), 1.0, TEAL, '#6d5a4c')
    lantern_p = ((-6.6, -3.0), (3.0, 6.4))
    for p in lantern_p:
        stage.streetlamp(T((*p, 0)), g * 1.4, 2.6, '#8a5a2c')


def shop16(g):
    """Java Café 永遠の殿堂: 白い大理石と金の神殿。天に輝く黄金のカップ。"""
    ma = mat('#f6efe2', .28, var=.07, scale=1.6, coat=.35)
    gd = mat(GOLD_, .2, 1)
    P = Plan(-4.9, X1, Y0, 4.9, CC)
    LA = 4.9 + X1 - CC
    for i, d in enumerate((.75, .5, .25)):
        prism(P.poly(d), i * .1, (i + 1) * .1, ma, I, .02)
    h1 = even(LA, 4, 1.0, .5, 2.1, .35)
    A, B, C = storey(P, .15, 3.05, h1, h1, ma, g, GOLD_, 2, hb=[(CC * .707, .1, 1.5, 2.45)], sill=False)
    door(B[0] @ T((0, 0, .02)), B[1] / 2, 1.5, 2.4, '#e6c67a', double=True, frame='#c99a3c')
    steps(B, '#f0e6d2', 2.0)
    for F, L in (A, C):
        for i in range(5):
            x = min(max(L * i / 4, .2), L - .2)
            N = F @ T((x, -.32, .12))
            lathe(N, [(0, 0), (.28, 0), (.28, .1), (.22, .18)], gd, 28)
            lathe(N, [(.22, .16), (.2, .24), (.165, 2.5), (.2, 2.56)], ma, 28)
            for q in range(10):
                tube([(.2 * math.cos(q * .628), .2 * math.sin(q * .628), .3), (.17 * math.cos(q * .628), .17 * math.sin(q * .628), 2.45)], .018, ma, N, res=1)
            lathe(N, [(.18, 2.52), (.3, 2.68), (.3, 2.82), (0, 2.82)], gd, 28)
        sign(F @ T((0, -.62, 0)), L, 3.36, .52, '#8a5a16', w=2)
    prism(P.poly(.55), 3.0, 3.6, ma, I, .03)
    prism(P.poly(.6), 3.6, 3.71, gd, I, .02)
    prism(P.poly(.57), 2.95, 3.02, gd, I, .02)
    M = T((-1.3, 1.3, 3.71))
    # 円堂
    cyl(M, 3.0, 0, .25, ma, 72)
    cyl(M, 2.15, .25, 2.2, mat('#ffe2a8', .8, emit=.5 * g), 64)
    for i in range(16):
        N = M @ R(i * 22.5) @ T((0, -2.65, .25))
        lathe(N, [(0, 0), (.19, 0), (.19, .07), (.13, .14), (.115, 1.75), (.19, 1.88), (.19, 1.97), (0, 1.97)], ma, 20)
        lathe(N, [(.2, .02), (.2, .07)], gd, 20)
    for z, r, m in ((2.2, 2.95, ma), (2.36, 3.05, gd), (2.42, 2.75, ma)):
        cyl(M @ T((0, 0, z)), r, 0, .16, m, 72)
    lathe(M @ T((0, 0, 2.56)), [(2.45 * math.cos(a), 1.25 * math.sin(a)) for a in [i * math.pi / 2 / 12 for i in range(13)]], mat('#f3ead8', .3, coat=.4), 64)
    for i in range(16):
        tube([(2.46 * math.cos(a), 0, 1.26 * math.sin(a)) for a in [j * math.pi / 2 / 12 for j in range(13)]], .035, gd, M @ T((0, 0, 2.56)) @ R(i * 22.5))
    cyl(M @ T((0, 0, 3.78)), .55, 0, .2, gd, 32)
    cup(M @ T((0, 0, 3.98)) @ R(30), 1.55, GOLD_, '#3a1a0a', metal=1, seg=56)
    # 光の輪と月桂
    for r, t_, z in ((2.25, .03, 5.0), (2.6, .02, 5.25)):
        ring(M @ T((0, 0, z)) @ R(12, 'X'), r, t_, mat('#fff0b8', .4, emit=6), 96)
    for i in range(12):
        a = i * 30
        ball(M @ T((0, 0, 5.0)) @ R(12, 'X') @ R(a) @ T((2.25, 0, 0)), .08, mat('#fff6d6', .4, emit=8), 2)
    for p in ((-4.4, -1.8), (1.8, 4.4)):
        N = T((*p, 3.71))
        cyl(N, .32, 0, .35, ma, 24)
        cup(N @ T((0, 0, .35)) @ R(30), .55, GOLD_, metal=1, saucer=False)
    # 殿堂の後光: 見る側へ正対する光の輪と放射
    e = math.radians(stage.CAM['elev'])
    v = Vector((math.cos(e) / math.sqrt(2), -math.cos(e) / math.sqrt(2), math.sin(e)))
    H = Matrix.Translation(Vector((-3.4, 3.4, 5.2))) @ v.to_track_quat('Z', 'Y').to_matrix().to_4x4() @ S(.84)
    ry = mat('#ffd27a', .4, emit=2.2)
    for r_, t_ in ((4.3, .05), (4.6, .02), (5.7, .025)):
        ring(H, r_, t_, ry, 128)
    boxes([((r0 * math.cos(q), r0 * math.sin(q), 0), (ln, .035, .02), R(math.degrees(q))) for i in range(48) for q, r0, ln in ((i * math.pi / 24, 5.15 if i % 2 else 5.3, .5 if i % 2 else .95),)], ry, H, 0)
    # 四隅の灯火台と、床の金の象嵌
    for p in ((-6.7, -6.2), (6.2, 6.7), (-6.7, 6.2)):
        N = T((*p, 0))
        lathe(N, [(0, 0), (.42, 0), (.42, .12), (.22, .25), (.17, 1.2), (.3, 1.35), (.42, 1.6), (.36, 1.6), (0, 1.45)], gd, 28)
        ball(N @ T((0, 0, 1.78)), .22, mat('#ffe2a0', .4, emit=6), 3, (1, 1, 1.35))
    N = T((3.55, -3.55, .078)) @ R(45)
    for r_ in (1.5, 1.3):
        ring(N, r_, .02, gd, 72)
    for i in range(8):
        k = 1.25 if i % 2 == 0 else .8
        obj([(0, 0, .01), (.16, .16 * (1 if i % 2 else .8), .01), (0, k, .01), (-.16, .16 * (1 if i % 2 else .8), .01)], [(0, 1, 2, 3)], gd, N @ R(i * 45))
    for p in ((-5.6, 5.8), (4.6, 7.0), (-6.6, 1.6), (.8, 6.7)):
        tree(T((*p, 0)), .95, GOLD, '#c9a878')
