"""店内の家具。店のランクごとに、木箱の席から殿堂の客席まで格を上げていく（使うのは rooms.py）。

いすは原点に置き、座る人は手前（-y）を向く。座面の高さは .47、テーブルの天板は .76。
"""
import math

import kit
from kit import *  # noqa: F401,F403

# ランク → いす, テーブル, 卓上の飾り
SETS = {
    1: ('stool', 'crate', None), 2: ('stool', 'wood', None), 3: ('wood', 'wood', 'vase'), 4: ('cushion', 'wood', 'vase'),
    5: ('metal', 'iron', 'vase'), 6: ('cushion', 'marble', 'vase'), 7: ('tub', 'marble', 'cake'), 8: ('shell', 'slim', 'light'),
    9: ('tub', 'cloth', 'candle'), 10: ('lattice', 'lacquer', 'lantern'), 11: ('tub', 'neon', 'light'), 12: ('egg', 'tulip', 'light'),
    13: ('egg', 'copper', 'light'), 14: ('wing', 'star', 'candle'), 15: ('wing', 'walnut', 'candle'), 16: ('royal', 'royal', 'candle'),
    17: ('cushion', 'iron', 'lantern'),
}


def gold():
    return mat('#e6b04e', .3, .45, coat=.5)


def marble(c='#f3ecde'):
    return mat(c, .25, var=.09, coat=.45)


def cloth(c):
    return mat(c, .85, var=.07)


def glow(t, e=3):
    return mat(t['lamp'], .4, emit=e)


# ---- いす
def chair_(M, n, t):
    k = SETS[n][0]
    gd, dk, sc = gold(), mat('#2b2a2e', .4, .6), cloth(t['seat'])
    if k == 'stool':         # 木の丸いす
        cyl(M, .18, .43, .475, wood('#b98552', 'x', .4), 22)
        for a in range(3):
            tube([(.09, 0, .43), (.17, 0, 0)], .02, wood('#8a5b3a', 'z'), M @ R(a * 120 + 30), res=1)
    elif k == 'wood':
        chair(M)
    elif k == 'cushion':     # 布の座面と背当て
        w = '#6b3f26' if n < 6 else '#4a2f22'
        chair(M, w)
        box(M, (0, .02, .5), (.42, .4, .07), sc, .03)
        box(M @ T((0, .205, .75)) @ R(-7, 'X'), (0, 0, 0), (.36, .06, .24), sc, .025)
    elif k == 'metal':       # 鉄の脚と厚い木の座面
        box(M, (0, .02, .465), (.42, .4, .045), wood('#a5683c', 'x', .4), .015)
        for sx in (-1, 1):
            tube([(sx * .18, -.17, 0), (sx * .18, -.15, .45), (sx * .18, .19, .45), (sx * .18, .25, .92)], .016, dk, M, res=1)
            tube([(sx * .18, .22, 0), (sx * .18, .19, .45)], .016, dk, M, res=1)
        box(M @ T((0, .235, .8)) @ R(-7, 'X'), (0, 0, 0), (.42, .03, .17), wood('#a5683c', 'x', .4), .012)
    elif k == 'tub':         # 背が丸く包む、ビロードの一人掛け
        base = glow(t) if n == 11 else gd
        for a in range(4):
            cyl(M @ R(45 + a * 90) @ T((.22, 0, 0)), .016, 0, .28, gd, 10, .024)
        if n == 11:
            ring(M @ T((0, .02, .27)), .27, .014, base, 34)
        cyl(M @ T((0, .02, 0)), .285, .27, .42, sc, 30)
        cyl(M @ T((0, 0, 0)), .245, .41, .485, cloth(blend_(t['seat'], '#ffffff', .15)), 30)
        for i in range(11):      # 縦にふくらんだ背もたれ
            a = math.radians(-8 + i * 19.6)
            h = .3 + .12 * math.sin(a)
            box(M @ T((.285 * math.cos(a), .02 + .285 * math.sin(a), .4 + h / 2)) @ R(math.degrees(a)), (0, 0, 0), (.075, .105, h), sc, .034)
    elif k == 'shell':       # 一体成型の貝殻いす
        w = mat('#eef1f2', .25, coat=.5, var=.02)
        box(M, (0, .0, .46), (.44, .42, .04), w, .02)
        box(M @ T((0, .22, .68)) @ R(-12, 'X'), (0, 0, 0), (.42, .035, .42), w, .017)
        box(M, (0, 0, .49), (.36, .34, .03), sc, .014)
        for a in range(4):
            tube([(.05, 0, .44), (.23, 0, 0)], .014, dk, M @ R(a * 90 + 45), res=1)
        ring(M @ T((0, 0, .2)), .145, .008, glow(t), 26)
    elif k == 'lattice':     # 黒塗りに赤い座布団、組子の背
        k_ = mat('#241a1a', .2, coat=.8, var=.03)
        for sx in (-1, 1):
            box(M, (sx * .2, -.18, .22), (.04, .04, .44), k_, .006)
            box(M, (sx * .2, .2, .5), (.04, .04, 1.0), k_, .006)
        box(M, (0, .01, .45), (.45, .43, .04), k_, .008)
        box(M, (0, 0, .5), (.4, .37, .07), sc, .03)
        box(M, (0, .2, .97), (.5, .045, .05), k_, .01)
        boxes([((0, .2, .62), (.38, .02, .025)), ((0, .2, .8), (.38, .02, .025))] + [((x, .2, .74), (.022, .02, .42)) for x in (-.1, 0, .1)], k_, M, .003)
        for sx in (-1, 1):
            ball(M @ T((sx * .25, .2, .97)), .026, gd, 1)
    elif k == 'egg':         # 卵を割った形のカプセルいす
        w = mat('#f4f6f8', .2, coat=.6, var=.02) if n == 12 else mat('#c57f4e', .24, .7)
        cyl(M, .2, 0, .025, w, 28)
        cyl(M, .03, 0, .3, w, 12)
        lathe(M @ T((0, .02, .26)), [(0, 0), (.2, .04), (.29, .18), (.31, .3), (.29, .3), (.25, .2), (0, .16)], w, 32)
        cyl(M @ T((0, .02, 0)), .25, .42, .49, sc, 28)
        v, f, q = [], [], 24     # 後ろへ行くほど高く、ふくらんだ背
        for i in range(q + 1):
            a = math.radians(-8 + i * 196 / q)
            h = max(0, math.sin(a)) ** .7 * .5
            for k_ in range(4):
                b = k_ / 3
                rr = .3 + .035 * math.sin(math.pi * b) - .05 * b * b
                v.append((rr * math.cos(a), .02 + rr * math.sin(a), .54 + h * b))
        for i in range(q):
            f += [(i * 4 + k_, i * 4 + 4 + k_, i * 4 + 5 + k_, i * 4 + 1 + k_) for k_ in range(3)]
        o = obj(v, f, w, M, 0, True).modifiers.new('s', 'SOLIDIFY')
        o.thickness, o.offset = .035, -1
        ring(M @ T((0, .02, .555)), .305, .01, glow(t), 36)
    elif k == 'wing':        # 背の高い革張り
        for x in (-.2, .2):
            for y in (-.2, .22):
                cyl(M @ T((x, y, 0)), .02, 0, .2, gd, 10, .03)
        box(M, (0, .02, .29), (.56, .5, .2), sc, .04)
        box(M, (0, -.02, .44), (.42, .42, .1), cloth(blend_(t['seat'], '#ffffff', .15)), .04)
        box(M @ T((0, .25, .78)) @ R(-7, 'X'), (0, 0, 0), (.54, .1, .8), sc, .045)
        for s in (-1, 1):
            box(M, (s * .26, 0, .46), (.09, .46, .28), sc, .035)
            box(M @ T((s * .26, .16, .86)) @ R(-7, 'X'), (0, 0, 0), (.07, .17, .5), sc, .03)
            cyl(M @ T((s * .26, -.232, .53)) @ R(90, 'X'), .035, 0, .012, gd, 16)
        for i in range(4):
            ball(M @ T(((-.12, .12)[i % 2], .2 + .02 * (i // 2), .76 + .2 * (i // 2))), .014, gd, 1)
    elif k == 'royal':       # 金の枠と紫のビロード
        for x in (-.21, .21):
            for y in (-.2, .22):
                lathe(M @ T((x, y, 0)), [(0, 0), (.025, 0), (.03, .1), (.018, .2), (.035, .38), (0, .4)], gd, 12)
        box(M, (0, .01, .41), (.52, .5, .06), gd, .015)
        box(M, (0, 0, .47), (.45, .42, .1), sc, .04)
        B = M @ T((0, .24, .5)) @ R(-6, 'X')
        box(B, (0, .02, .38), (.52, .05, .76), gd, .02)
        box(B, (0, -.012, .38), (.41, .05, .62), sc, .022)
        cyl(B @ T((0, .045, .76)) @ R(90, 'X'), .15, 0, .05, gd, 28)
        ball(B @ T((0, -.012, .8)), .04, mat('#d05a8a', .1, coat=1, emit=.5), 2)
        for s in (-1, 1):
            ball(B @ T((s * .25, .02, .8)), .04, gd, 2)
            tube([(s * .245, .22, .68), (s * .255, -.14, .68), (s * .245, -.2, .46)], .02, gd, M, res=1)


def blend_(a, b, k):
    p, q = ([int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in (a, b))
    return '#%02x%02x%02x' % tuple(round(x + (y - x) * k) for x, y in zip(p, q))


# ---- テーブル
def table_(M, n, t, food=True):
    k, deco = SETS[n][1:]
    gd, dk = gold(), mat('#2b2a2e', .4, .6)
    disc = lambda r, m, h=.045: lathe(M, [(0, .76 - h), (r - .02, .76 - h), (r, .76 - h + .012), (r, .748), (r - .015, .76), (0, .76)], m, 40)
    if k == 'crate':         # 木箱を重ねて板を渡した席
        w = wood('#b48a5c', 'x', .7)
        for z in (.18, .54):
            boxes([((0, s * .24, z - .13 + j * .13), (.6, .025, .11)) for s in (-1, 1) for j in range(3)], w, M, .004, .2)
            boxes([((s * .29, 0, z - .13 + j * .13), (.025, .46, .11)) for s in (-1, 1) for j in range(3)], wood('#a87c50', 'y', .7), M, .004, .2)
        boxes([((0, -.32 + i * .16, .74), (.86, .15, .04)) for i in range(5)], wood('#c29a6c', 'x', .6), M, .006, .2)
    elif k == 'wood':
        lathe(M, [(0, 0), (.26, 0), (.27, .03), (.05, .07), (.04, .4), (.06, .72), (0, .72)], wood('#6b3f26', 'z') if n >= 4 else dk, 26)
        disc(.52, wood(('#a5764a', '#a5683c', '#8a4f2e')[n - 2], 'x', .4))
    elif k == 'iron':        # 鉄の脚と、耳付きの厚い天板
        for a in range(3):
            tube([(.32, 0, 0), (.04, 0, .36), (.3, 0, .7)], .018, dk, M @ R(a * 120), res=1)
        ring(M @ T((0, 0, .36)), .07, .015, gd, 20)
        disc(.54, wood('#a5683c', 'x', .35), .075)
        ring(M @ T((0, 0, .72)), .54, .012, dk, 44)
    elif k in ('marble', 'cloth'):
        lathe(M, [(0, 0), (.27, 0), (.27, .025), (.1, .06), (.045, .12), (.035, .4), (.05, .62), (.12, .7), (0, .7)], gd, 30)
        disc(.54, marble())
        ring(M @ T((0, 0, .737)), .541, .013, gd, 48)
        if k == 'cloth':     # 白いクロスに紺の重ね
            pts = 24
            for z0, z1, r, c, w in ((.3, .765, .555, '#f6f3ea', .035), (.62, .772, .56, t['seat'], .02)):
                v, f = [], []
                for i in range(pts):
                    a = 2 * math.pi * i / pts
                    q = r + (w if i % 2 else -.0)
                    v += [(r * math.cos(a), r * math.sin(a), z1), (q * 1.04 * math.cos(a), q * 1.04 * math.sin(a), z0)]
                for i in range(pts):
                    j = (i + 1) % pts
                    f.append((2 * i, 2 * i + 1, 2 * j + 1, 2 * j))
                obj(v, f, cloth(c), M, 0, True)
                cyl(M, r, z1 - .004, z1 + .001, cloth(c), 40)
    elif k == 'slim':        # 黒いガラスと光る縁
        cyl(M, .25, 0, .02, dk, 34)
        cyl(M, .03, 0, .72, mat('#c9ccce', .24, .9), 14)
        disc(.53, mat('#232c33', .08, coat=1, var=.02), .03)
        ring(M @ T((0, 0, .745)), .532, .011, glow(t, 4), 50)
    elif k == 'lacquer':     # 朱と黒の漆
        bl, rd = mat('#241a1a', .15, coat=.9, var=.03), mat('#a8281e', .15, coat=.9, var=.03)
        for a in range(4):
            tube([(.36, 0, 0), (.3, 0, .1), (.34, 0, .66)], .03, bl, M @ R(a * 90 + 45), res=1)
        lathe(M, [(0, .64), (.42, .64), (.46, .71), (0, .71)], bl, 40)
        disc(.54, rd, .05)
        ring(M @ T((0, 0, .735)), .541, .012, gd, 48)
        ring(M @ T((0, 0, .761)), .42, .006, gd, 44)
    elif k == 'neon':
        lathe(M, [(0, 0), (.3, 0), (.26, .05), (.08, .3), (.08, .45), (.22, .7), (0, .7)], mat('#241d3c', .2, coat=.7), 34)
        ring(M @ T((0, 0, .03)), .3, .013, glow(t, 4), 44)
        disc(.54, mat('#3d2f66', .1, coat=1, var=.05), .035)
        ring(M @ T((0, 0, .742)), .542, .013, glow(t, 4), 50)
    elif k in ('tulip', 'copper'):
        m = mat('#f4f6f8', .2, coat=.6, var=.02) if k == 'tulip' else mat('#c57f4e', .24, .7)
        lathe(M, [(0, 0), (.3, 0), (.28, .025), (.09, .09), (.045, .25), (.05, .5), (.2, .71), (0, .72)], m, 36)
        disc(.55, m if k == 'tulip' else marble('#fbe6d4'), .035)
        ring(M @ T((0, 0, .742)), .552, .011, glow(t, 4), 50)
        ring(M @ T((0, 0, .762)), .3, .006, glow(t, 2), 40)
    elif k in ('star', 'walnut', 'royal'):
        body = {'star': mat('#2c2768', .25, coat=.7, var=.06), 'walnut': wood('#4a2c1e', 'z', .3), 'royal': marble()}[k]
        lathe(M, [(0, 0), (.3, 0), (.3, .05), (.14, .1), (.08, .2), (.13, .36), (.07, .52), (.2, .68), (0, .7)], body if k != 'walnut' else gd, 34)
        for z, r in ((.05, .3), (.36, .13)):
            ring(M @ T((0, 0, z)), r, .014, gd, 40)
        disc(.57, {'star': mat('#2c2768', .12, coat=1, var=.06), 'walnut': wood('#5a3524', 'x', .22), 'royal': marble()}[k], .055)
        ring(M @ T((0, 0, .735)), .572, .018, gd, 52)
        ring(M @ T((0, 0, .761)), .43, .008, gd, 48)
        if k == 'star':
            for i in range(9):
                ball(M @ R(i * 40) @ T((.5, 0, .76)), .014, mat('#ffe9a8', .4, emit=5), 1)
    # 卓上
    z = .772 if k == 'cloth' else .76
    top = n >= 9
    for x, y, a in ((.22, -.18, 40), (-.24, .14, 190)):
        cup(M @ T((x, y, z)) @ R(a), .15, '#e2b04a' if n >= 14 else ('#fbf4e6', '#fff')[top], metal=1 if n >= 14 else 0, seg=20)
    D = M @ T((.0, .0, z)) if deco else M
    if deco == 'vase':
        lathe(D, [(0, 0), (.035, 0), (.05, .05), (.025, .12), (.03, .15), (0, .14)], mat('#fbf4e6' if n < 5 else '#3f7f86', .25, coat=.5), 16)
        bush(D @ T((0, 0, .2)), .075, GREEN, ['#fff', '#f2b8c6', '#ffd95e'])
    elif deco == 'cake':     # 2段のスイーツ皿
        cyl(D, .012, 0, .34, gd, 8)
        for q, r in ((.02, .17), (.2, .12)):
            lathe(D @ T((0, 0, q)), [(0, 0), (r, .01), (r, .018), (0, .012)], mat('#fff', .2, coat=.5), 26)
            for i in range(5 if r > .15 else 4):
                P = D @ R(i * (72 if r > .15 else 90)) @ T((r * .68, 0, q + .015))
                cyl(P, .034, 0, .04, mat(('#f49ab0', '#8a4a2a', '#fbf4e6', '#e6b56a')[i % 4], .5), 10)
        ring(D @ T((0, 0, .36)) @ R(90, 'X'), .025, .006, gd, 14)
    elif deco == 'light':
        cyl(D, .05, 0, .02, dk, 18)
        ball(D @ T((0, 0, .1)), .06, glow(t, 3), 3)
        ring(D @ T((0, 0, .1)) @ R(25, 'X'), .095, .005, gd if n != 8 else dk, 26)
    elif deco == 'lantern':
        box(D, (0, 0, .1), (.11, .11, .17), mat('#ffd9a0', .5, emit=2), .01)
        boxes([((sx * .055, sy * .055, .1), (.014, .014, .2)) for sx in (-1, 1) for sy in (-1, 1)] + [((0, 0, .2), (.15, .15, .02)), ((0, 0, .01), (.14, .14, .02))], mat('#241a1a', .2, coat=.8), D, .003)
    elif deco == 'candle':   # 金の燭台。最上位は3本
        lathe(D, [(0, 0), (.06, 0), (.02, .03), (.015, .13), (0, .13)], gd, 16)
        for x in ((0,) if n < 14 else (-.09, 0, .09)):
            h = .15 if x else .19
            if x:
                tube([(0, 0, .08), (x, 0, .08), (x, 0, h)], .008, gd, D, res=1)
            lathe(D @ T((x, 0, h - .06)), [(0, 0), (.028, .05), (0, .05)], gd, 12)
            cyl(D @ T((x, 0, h)), .014, -.01, .07, mat('#fff8ea', .6), 10)
            ball(D @ T((x, 0, h + .095)), .018, mat('#ffc66a', .4, emit=9), 2, (1, 1, 1.7))


# ---- 壁ぎわの長いす
def bench_(M, n, t, w):
    gd, sc = gold(), cloth(t['seat'])
    if n <= 2:               # 板のベンチ
        boxes([((0, -.2 + i * .15, .45), (w, .14, .045)) for i in range(4)], wood('#b98552', 'x', .5), M, .008)
        for x in (-w / 2 + .15, 0, w / 2 - .15):
            box(M, (x, 0, .21), (.07, .5, .42), wood('#8a5b3a', 'z'), .01)
        if n == 2:
            for i in range(3):
                box(M, (-w / 3 + i * w / 3, -.02, .5), (.5, .46, .07), sc, .03)
        return
    box(M, (0, 0, .2), (w, .62, .36), wood(t['trim'], 'x'), .02)
    seats = 1 if n <= 4 else 3
    for i in range(seats):
        x, s = -w / 2 + w / seats * (i + .5), w / seats
        box(M, (x, -.02, .44), (s - .03, .6, .16), sc, .05)
        box(M, (x, .27, .82 + .04 * (n >= 7)), (s - .03, .16, .62 + .08 * (n >= 7)), sc, .06)
        if n >= 7:           # くるみボタン
            for j in range(4):
                ball(M @ T((x + (-.17, .17)[j % 2], .19, .74 + .2 * (j // 2))), .02, gd, 1)
    if n >= 6:
        box(M, (0, -.315, .35), (w, .012, .025), glow(t, 3) if n in (8, 11, 12, 13) else gd, .003)
        box(M, (0, -.315, .05), (w, .012, .03), gd, .003)
    if n >= 9:
        for s in (-1, 1):    # 丸い肘掛け
            box(M, (s * (w / 2 - .02), -.02, .52), (.16, .6, .34), sc, .06)
            cyl(M @ T((s * (w / 2 - .02), -.322, .6)) @ R(90, 'X'), .055, 0, .012, gd, 18)
    if n >= 4:
        for i, x in enumerate((-w * .33, w * .36)):
            box(M @ T((x, .1, .66)) @ R(-18, 'X') @ R(8 - 16 * i, 'Y'), (0, 0, 0), (.32, .11, .3), cloth(('#e6b04e', '#f0e4cc')[i]), .05)


# ---- 敷物・照明・鉢
def rug_(M, n, t, r=None, size=None):
    """丸（r）か四角（size）の敷物。ランクが上がると縁取りと模様が付く。"""
    m, e = mat(t['rug'], .95, scale=26, bump=.5), mat('#e6c98a', .8) if n < 9 else gold()
    if r:
        lathe(M, [(0, 0), (r, 0), (r, .02), (r - .14, .028), (r - .18, .02), (0, .02)], m, 64)
        if n >= 4:
            ring(M @ T((0, 0, .022)), r - .12, .014, e, 64)
        if n >= 7:
            ring(M @ T((0, 0, .02)), r - .3, .009, e, 60)
            for i in range(16):
                box(M @ R(i * 22.5) @ T((r - .21, 0, .022)) @ R(45), (0, 0, 0), (.07, .07, .008), e, 0)
        return
    w, d = size
    box(M, (0, 0, .012), (w, d, .024), m, .01)
    for k, q in enumerate((.12, .26)):
        if n >= (4, 7)[k]:
            a, b = w / 2 - q, d / 2 - q
            boxes([((0, s * b, .026), (2 * a + .03, .03 - .01 * k, .006)) for s in (-1, 1)] + [((s * a, 0, .026), (.03 - .01 * k, 2 * b + .03, .006)) for s in (-1, 1)], e, M, 0)


def pendant_(x, y, z, top, n, t, g):
    """吊り照明。裸電球 → かさ → 工場灯 → ガラス球 → 小さなシャンデリア。"""
    N = T((x, y, z))
    wire = mat('#2b2522', .5) if n < 6 else gold()
    lit = mat('#ffe0b0', .4, emit=4 + 2 * g)
    tube([(0, 0, .2), (0, 0, top - z)], .012, wire, N)
    if n == 1:
        cyl(N, .03, .1, .2, mat('#2b2522', .5), 10)
        ball(N @ T((0, 0, .04)), .075, lit, 2, (1, 1, 1.2))
    elif n <= 5:
        r = .24 if n < 5 else .27
        m = mat(t['lamp'], .4, coat=.4) if n < 5 else mat('#2f2b29', .35, .5)
        lathe(N, [(r, 0), (r * .9, .1), (r * .3, .26), (0, .28)], m, 24)
        ball(N @ T((0, 0, .02)), r * .45, lit, 2)
        if n >= 4:
            ring(N, r, .012, gold(), 30)
    elif n in (8, 11, 12, 13):   # 光る輪
        for i, r in enumerate((.3, .19)):
            Q = N @ T((0, 0, .02 + .13 * i)) @ R(9 - 18 * i, 'X')
            ring(Q, r, .02, glow(t, 4), 44)
        ball(N @ T((0, 0, .16)), .035, gold(), 1)
    elif n == 10:
        lantern(N @ T((0, 0, -.1)), .9, t['lamp'], 2.4)
    else:                    # 金の腕にガラス球。上位ほど灯が多い
        k = {6: 3, 7: 4, 9: 5}.get(n, 6)
        gd = gold()
        lathe(N, [(0, 0), (.05, .03), (.03, .1), (.05, .16), (0, .22)], gd, 18)
        for i in range(k):
            Q = N @ R(i * 360 / k)
            tube([(.03, 0, .06), (.16, 0, 0), (.25, 0, .05)], .012, gd, Q, res=1)
            lathe(Q @ T((.25, 0, .05)), [(0, 0), (.04, .01), (.03, .02), (0, .02)], gd, 12)
            ball(Q @ T((.25, 0, .115)), .058, lit, 2)
        if n >= 14:
            ring(N @ T((0, 0, .03)), .25, .012, gd, 40)
            for i in range(12):
                ball(N @ R(i * 30) @ T((.25, 0, -.03)), .018, glass('#eaf4ff'), 1, (1, 1, 1.6))


def plant_(M, s, n):
    """観葉植物。鉢が、素焼き → 白い陶器 → 金の縁取りへ変わる。"""
    pot(M, s, None, col='#bf6b45' if n < 5 else '#efe9dd' if n < 14 else '#e2b04a', topiary=n >= 9)
