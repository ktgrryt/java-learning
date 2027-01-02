"""店の飾り。コインで買って、決まった場所に1つずつ置く。

外の場所は「看板」「くつろぎ」「庭」の3つ。どのランクの店の前でも空いている所を選んである
（設備の数で自動的に増える花や街灯＝props.py の内装とも重ならない）。
店内の場所は「壁」「足もと」「フロア」の3つ。どの間取り（interiors.py）でもここは空けてある。
ITEMS の名前は CafeCatalog.DECOR の id と同じにする。decor-<光>.webp と decor-icons.webp になる。
"""
import math
import random

import kit
import props
import rooms
from kit import *  # noqa: F401,F403
from props import at, gold

SIGN, SEAT, YARD = (-.1, -4.95), (4.95, .75), (-3.35, -4.95)
DECK, IRON = '#8a5b3a', '#35302d'


# ---- 看板: 入口の左
def boardsign(g):
    """黒板の立て看板。"""
    M = at(*SIGN) @ kit.S(1.3)
    aboard(M, 'Coffee')
    pot(M @ T((.62, -.02, 0)), .62, ['#f49ab0', '#fff', '#ffd95e'])


def cupsign(g):
    """大きなカップを載せた看板の柱。"""
    M = at(*SIGN)
    st = mat('#b9b2a6', .8, var=.08, bump=.2)
    box(M, (0, 0, .11), (1.15, 1.15, .22), st, .04)
    box(M, (0, 0, .95), (.3, .3, 1.5), wood(DECK, 'z'), .03)
    box(M, (0, 0, 1.72), (.8, .8, .1), wood('#5b3823', 'x'), .02)
    cup(M @ T((0, 0, 1.78)) @ R(35), .95)
    N = M @ T((0, -.17, 1.0))
    box(N, (0, 0, 0), (1.25, .07, .5), wood('#5b3823', 'x'), .03)
    text(N @ T((0, -.05, -.02)), 'Java Café', .3, mat('#ffe9b8', .5, emit=.3 * g), .008)
    for s in (-1, 1):
        bush(M @ T((s * .42, -.34, .2)), .17, (GREEN, FRESH)[s > 0], ['#fff', '#f49ab0'])


def neonsign(g):
    """光るネオンの看板。"""
    M = at(*SIGN)
    k = mat('#26222a', .4, .3, coat=.4)
    box(M, (0, 0, .07), (1.7, .6, .14), k, .03)
    for s in (-1, 1):
        box(M, (s * .7, 0, .5), (.08, .08, .8), k, .01)
    box(M, (0, 0, 1.5), (1.75, .14, 1.5), k, .06)
    e = 1.6 + .9 * g
    pk, cy, am = (mat(c, .4, emit=e) for c in ('#ff5f8f', '#4fd8e8', '#ffc45a'))
    F = M @ T((0, -.09, 1.5))
    P = [(-.78, .66), (.78, .66), (.78, -.66), (-.78, -.66)]
    tube([(x, 0, z) for x, z in P], .022, pk, F, True, 1)
    # カップと湯気を1本の光る管で描く
    tube([(-.36, 0, .16), (-.3, 0, -.16), (-.16, 0, -.28), (.16, 0, -.28), (.3, 0, -.16), (.36, 0, .16)], .026, am, F, True)
    tube([(.34, 0, .08), (.52, 0, .06), (.52, 0, -.12), (.29, 0, -.14)], .022, am, F)
    for x in (-.15, .05, .25):
        tube([(x - .05, 0, .26), (x + .02, 0, .34), (x - .05, 0, .43), (x + .02, 0, .52)], .018, cy, F)
    text(F @ T((0, 0, -.5)), 'Open', .42, cy, .01)


# ---- くつろぎ: 入口の右
def woodbench(g):
    """木のベンチと、鉢植え。"""
    M = at(*SEAT, 90)
    bench(M @ kit.S(1.12), '#b0743f')
    for s, f in ((-1, ['#f49ab0', '#fff']), (1, ['#ffd95e', '#fff'])):
        pot(M @ T((s * 1.18, .02, 0)), .85, f)
    cup(M @ T((.3, -.02, .53)) @ R(30), .15, seg=20)


def terrace(g):
    """パラソルのテラス席。"""
    M = at(*SEAT, 90)
    boxes([((-1.05 + i * .21, 0, .03), (.19, 2.1, .06)) for i in range(11)], wood('#b98050', 'y', .5), M, .01, .12)
    table(M @ T((0, 0, .06)) @ R(20), ('#2f7f78', '#fdf1da', 1.2, 2.45))


def swing(g):
    """ゆりかごのブランコ。"""
    M = at(*SEAT, 90)
    w = wood('#e9e1d0', 'z')
    for s in (-1, 1):
        for q in (-1, 1):
            tube([(s * 1.05, q * .62, 0), (s * 1.05, 0, 2.15)], .05, w, M)
        box(M, (s * 1.05, 0, .55), (.07, .85, .07), wood('#e9e1d0', 'y'), .012)
    box(M, (0, 0, 2.17), (2.4, .12, .12), wood('#e9e1d0', 'x'), .02)
    awning(M @ T((0, .42, 0)), 0, 2.42, 2.5, .85, .14, '#d9694f', '#fdf1da', .25)
    for i in range(4):
        box(M, (0, -.22 + i * .15, .52), (1.6, .13, .045), wood('#b98050', 'x'), .012)
        if i < 3:
            box(M, (0, .33 + i * .03, .68 + i * .15), (1.6, .035, .12), wood('#b98050', 'x'), .012)
    for s in (-1, 1):
        for y in (-.24, .3):
            tube([(s * .76, y, .52), (s * .76, 0, 2.12)], .014, mat(IRON, .45, .7), M)
        box(M @ T((s * .48, .12, .66)) @ R(-18, 'X'), (0, 0, 0), (.38, .13, .34), mat(('#4f86a8', '#e0a24c')[s > 0], .9, var=.1), .05)


# ---- 庭: 店の左手前
def flowerbed(g):
    """煉瓦で囲った花壇。"""
    M = at(*YARD)
    b = mat('#b0654a', .85, var=.16, scale=6)
    w, d = 2.5, 1.15
    n = 11
    boxes([((-w / 2 + (i + .5) * w / n, s * d / 2, .13), (w / n - .02, .16, .26)) for i in range(n) for s in (-1, 1)] +
          [((s * w / 2, -d / 2 + (i + .5) * d / 5, .13), (.16, d / 5 - .02, .26)) for i in range(5) for s in (-1, 1)], b, M, .02, .16)
    box(M, (0, 0, .12), (w - .1, d - .1, .2), mat('#5a3d2a', .95, var=.2, scale=8, bump=.4), 0)
    cs = (['#e9604a', '#ff9a7a'], ['#ffd95e', '#fff3b0'], ['#f49ab0', '#fff'], ['#b79be8', '#e8dcff'], ['#fff', '#ffe08a'])
    for i in range(5):
        for j in range(2):
            bush(M @ T((-.96 + i * .48, -.24 + j * .48, .26)), .25 + .05 * j, (GREEN, FRESH)[(i + j) % 2], cs[(i + j * 2) % 5])
            for n in range(15):      # 遠目にも花と分かるよう、大きめの花を茂みの上に散らす
                a, r = random.uniform(0, 6.28), random.uniform(.02, .27)
                ball(M @ T((-.96 + i * .48 + r * math.cos(a), -.24 + j * .48 + r * math.sin(a), .66 + .07 * j - r * .75)),
                     random.uniform(.055, .08), mat(cs[(i + j * 2) % 5][n % 2], .7), 1, (1, 1, .7))


def fountain(g):
    """二段の小さな噴水。"""
    M = at(*YARD)
    st = mat('#d8d0c0', .6, var=.08, bump=.15)
    wt = mat('#8fd3e6', .08, coat=1, emit=.06 * g)
    fo = mat('#eefaff', .25, emit=.25)
    lathe(M, [(0, 0), (1.05, 0), (1.08, .06), (1.0, .12), (1.0, .36), (1.08, .4), (1.08, .47), (.9, .47), (.9, .2), (0, .2)], st, 40)
    lathe(M, [(0, .37), (.9, .37)], wt, 40)
    lathe(M, [(0, .2), (.22, .2), (.16, .34), (.12, .8), (.18, .92), (.5, 1.04), (.56, 1.12), (.48, 1.12), (.14, 1.02), (0, 1.02)], st, 32)
    lathe(M, [(0, 1.09), (.49, 1.09)], wt, 32)
    lathe(M, [(0, 1.05), (.09, 1.05), (.06, 1.3), (.1, 1.36), (0, 1.38)], st, 20)
    for i in range(10):
        a = i * math.pi / 5
        c, s = math.cos(a), math.sin(a)
        tube([(.02 * c, .02 * s, 1.36), (.14 * c, .14 * s, 1.68), (.3 * c, .3 * s, 1.55), (.38 * c, .38 * s, 1.1)], .017, fo, M)
        tube([(.55 * c, .55 * s, 1.12), (.66 * c, .66 * s, .98), (.72 * c, .72 * s, .38)], .017, fo, M)


def doghouse(g):
    """赤い屋根の犬小屋と、店番の犬。"""
    M = at(*YARD)
    H = M @ T((-.55, .1, 0))
    wl = mat('#f3e6cd', .8, var=.06)
    box(H, (0, 0, .5), (1.05, 1.0, .9), wl, .02)
    boxes([((0, -.51, .12 + i * .15), (1.07, .03, .135)) for i in range(6)], wl, H, .008, .06)
    dk = mat('#3a2a22', .9)
    cyl(H @ T((0, -.5, .44)) @ R(90, 'X'), .24, 0, .038, dk, 28)      # 下の板と厚みを変える。面が重なると、半円が裏返って見える
    box(H, (0, -.52, .25), (.48, .044, .38), dk, 0)
    gable(H, 1.05, 1.0, .95, .5, '#c0503c', .14, wl)
    sig = H @ T((0, -.4, 1.2)) @ R(-45, 'X')      # 屋根の斜面に載せる。壁に付けると屋根に埋まる
    box(sig, (0, 0, 0), (.5, .04, .16), wood('#5b3823', 'x'), .015)
    text(sig @ T((0, -.03, -.01)), 'Java', .15, mat('#ffe9b8', .5, emit=.3), .004)
    # 柴犬。おすわりして店の前を見ている
    D = M @ T((.62, -.12, 0)) @ R(22)
    br, wh, bk = mat('#d08a45', .85, var=.08), mat('#fbf1df', .85), mat('#2a1c16', .3)
    ball(D @ T((0, .12, .27)), .26, br, 3, (.95, 1.1, 1))
    ball(D @ T((0, -.04, .44)), .2, br, 3, (.95, .85, 1.25))
    ball(D @ T((0, -.13, .42)), .15, wh, 3, (.85, .7, 1.25))
    ball(D @ T((0, -.1, .78)), .2, br, 3, (1.08, .95, .95))
    ball(D @ T((0, -.25, .73)), .1, wh, 3, (1.05, 1.05, .78))
    ball(D @ T((0, -.35, .76)), .03, bk, 2)
    for s in (-1, 1):
        lathe(D @ T((s * .12, -.06, .92)) @ R(s * 12, 'Y'), [(.075, 0), (.05, .1), (0, .17)], br, 12)
        ball(D @ T((s * .08, -.275, .82)), .024, bk, 2)
        ball(D @ T((s * .11, -.2, .72)), .07, wh, 2)
        ball(D @ T((s * .1, -.2, .14)), .065, br, 2, (1, 1, 2.1))
        ball(D @ T((s * .1, -.24, .035)), .07, wh, 2, (1, 1.3, .55))
        ball(D @ T((s * .2, .04, .09)), .12, br, 2, (.8, 1.5, .8))
    ball(D @ T((.04, .38, .42)), .1, br, 2, (.8, .8, 1.3))
    ring(D @ T((0, -.05, .6)), .16, .028, mat('#c03a30', .6), 28)
    ball(D @ T((0, -.21, .55)), .035, gold(), 2)
    B = M @ T((1.15, -.3, 0))
    lathe(B, [(0, 0), (.17, 0), (.14, .1), (.11, .1), (.1, .04), (0, .04)], mat('#4f86a8', .35, coat=.4), 24)
    ball(B @ T((0, 0, .05)), .09, mat('#8a5a34', .9, var=.2, scale=20), 2, (1, 1, .5))


# ---- 店内。床の高さは rooms.Z。奥行きの基準点は、壁の物と敷物では一番奥（ほかの物がすべて手前に重なる）
WALL, RUG, FLOOR, BACK = (-rooms.A, 3.95), (.65, -1.6), (-2.2, 2.35), (-rooms.A, rooms.A)


def on_wall(z=2.12):
    """左奥の壁の座標系。手前が -y。"""
    return T((*WALL, rooms.Z + z)) @ R(90)


def painting(g):
    """夕暮れの港を描いた、額入りの絵。"""
    F = on_wall()
    w, h = 1.75, 1.2
    for q, d, m in ((.16, .07, wood('#7a4a2c', 'x', .35)), (.03, .09, gold())):
        boxes([((0, -d / 2, s * (h / 2 + q / 2 - (.0 if q > .1 else .02))), (w + 2 * q, d, q)) for s in (-1, 1)] + [((s * (w / 2 + q / 2 - (.0 if q > .1 else .02)), -d / 2, 0), (q, d, h)) for s in (-1, 1)], m, F, .012)
    sky = ('#f2b36a', '#f0986a', '#d97a78', '#a8688e', '#6f5f9a')
    for i, c in enumerate(sky):
        box(F, (0, -.02, .02 + (i + .5) * .116), (w, .02, .118), mat(c, .8, var=.08), 0)
    for i, c in enumerate(('#2f5f7a', '#3a7288', '#4a8494', '#6a96a0')):
        box(F, (0, -.02, -.6 + (i + .5) * .156), (w, .02, .158), mat(c, .8, var=.12), 0)
    cyl(F @ T((.28, -.03, .1)) @ R(90, 'X'), .15, 0, .008, mat('#fff0c0', .6, emit=.35), 36)
    boxes([((.28 + .03 * (i % 2), -.033, -.02 - i * .09), (.26 - .03 * i, .006, .022)) for i in range(6)], mat('#ffdf9a', .6, emit=.2), F, 0)
    obj([(-.9, -.034, .02), (-.2, -.034, .02), (-.42, -.034, .2), (-.6, -.034, .13), (-.75, -.034, .3)], [(0, 1, 2, 3, 4)], mat('#5a4a72', .8), F)
    for x, z, k in ((-.4, -.24, 1), (.62, -.38, .75)):     # 帆かけ舟
        N = F @ T((x, -.04, z)) @ kit.S(k)
        obj([(-.2, 0, 0), (.22, 0, 0), (.15, 0, -.09), (-.13, 0, -.09)], [(0, 3, 2, 1)], mat('#5a2f20', .8), N)
        obj([(.01, 0, .03), (.01, 0, .46), (.2, 0, .03)], [(0, 1, 2)], mat('#fff6e2', .8), N)
        obj([(-.02, 0, .03), (-.02, 0, .38), (-.17, 0, .03)], [(0, 1, 2)], mat('#e9604a', .8), N)


def cuckoo(g):
    """小鳥の出てくるからくり時計。"""
    F = on_wall(2.35)
    wd, dk = wood('#8a5230', 'z', .4), wood('#5b3420', 'x', .4)
    box(F, (0, -.17, 0), (.86, .34, .9), wd, .02)
    for s in (-1, 1):
        box(F @ T((s * .3, -.2, .6)) @ R(s * 38, 'Y'), (0, 0, 0), (.86, .5, .07), dk, .015)
    prism([(-.4, .44), (.4, .44), (0, .78)], -.02, .3, wd, F @ R(90, 'X'), .004)
    for i in range(9):      # 葉の彫り物
        a = math.radians(-20 + i * 27.5)
        ball(F @ T((.47 * math.cos(a), -.36, .06 + .47 * math.sin(a))) @ R(-math.degrees(a), 'Y'), .11, mat('#5f8a4a', .6), 2, (1.2, .35, .6))
    cyl(F @ T((0, -.34, -.02)) @ R(90, 'X'), .31, 0, .03, mat('#fbf1dc', .5), 44)
    ring(F @ T((0, -.375, -.02)) @ R(90, 'X'), .31, .025, gold(), 44)
    for i in range(12):
        box(F @ T((0, -.375, -.02)) @ R(i * 30, 'Y'), (0, 0, .24), (.022, .01, .06), mat('#4a2a1a', .5), 0)
    for a, l in ((-50, .15), (60, .22)):
        box(F @ T((0, -.385, -.02)) @ R(a, 'Y'), (0, 0, l / 2), (.028, .012, l), mat('#4a2a1a', .5), .003)
    box(F, (0, -.345, .46), (.2, .02, .22), mat('#2a1a12', .8), .004)
    B = F @ T((0, -.46, .44))
    ball(B, .075, mat('#4f8fc0', .7), 2, (.9, 1.2, 1))
    ball(B @ T((0, -.05, .075)), .055, mat('#4f8fc0', .7), 2)
    lathe(B @ T((0, -.1, .075)) @ R(90, 'X'), [(.02, 0), (0, .06)], mat('#f2b84a', .5), 10)
    tube([(0, -.2, -.45), (.12, -.2, -1.0)], .014, gold(), F)      # 振り子とおもり
    cyl(F @ T((.13, -.18, -1.05)) @ R(90, 'X'), .12, 0, .04, gold(), 32)
    for x, z in ((-.24, -.95), (-.1, -1.2)):
        tube([(x, -.2, -.45), (x, -.2, z)], .007, gold(), F)
        lathe(F @ T((x, -.2, z - .24)), [(0, 0), (.04, .04), (.055, .16), (.03, .26), (0, .27)], mat('#7a4a2c', .5), 14)


def stainedglass(g):
    """カップを描いた、光るステンドグラス。"""
    F = on_wall()
    e = .55 + .2 * g
    lead = gold()
    n, r = 16, .95
    disc = lambda q, z, c, d: cyl(F @ T((0, -d, z)) @ R(90, 'X'), q, 0, .012, mat(c, .25, emit=e, coat=.6), 60)
    cs = ('#e9604a', '#f2b84a', '#4fa39a', '#5f7fd0')
    for i in range(n):
        a, b = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        P = [(q * math.cos(u), -.05, q * math.sin(u)) for q, u in ((.66, a), (r, a), (r, (a + b) / 2), (r, b), (.66, b), (.66, (a + b) / 2))]
        obj(P, [tuple(range(6))], mat(cs[i % 4], .25, emit=e, coat=.6), F)
        tube([(.66 * math.cos(a), -.06, .66 * math.sin(a)), (r * math.cos(a), -.06, r * math.sin(a))], .014, lead, F)
    disc(.66, 0, '#ffe6ae', .035)
    for q, t in ((r, .05), (.66, .025)):
        ring(F @ T((0, -.06, 0)) @ R(90, 'X'), q, t, lead, 64)
    C = F @ T((-.05, -.065, -.12))
    obj([(-.36, 0, .2), (.36, 0, .2), (.32, 0, -.05), (.2, 0, -.24), (-.2, 0, -.24), (-.32, 0, -.05)], [(0, 5, 4, 3, 2, 1)], mat('#a8402f', .25, emit=e, coat=.6), C)
    tube([(-.36, 0, .2), (.36, 0, .2), (.32, 0, -.05), (.2, 0, -.24), (-.2, 0, -.24), (-.32, 0, -.05)], .016, lead, C, True)
    tube([(.35, 0, .13), (.52, 0, .1), (.5, 0, -.08), (.3, 0, -.1)], .02, lead, C)
    for x in (-.16, .02, .2):
        tube([(x, 0, .27), (x + .07, 0, .36), (x - .03, 0, .45), (x + .04, 0, .56)], .016, lead, C)


def fringe(M, w, d, col):
    boxes([((s * (w / 2 + .05), -d / 2 + (i + .5) * d / 22, .012), (.12, d / 22 - .035, .014)) for i in range(22) for s in (-1, 1)], mat(col, .95), M, 0, .1)


def striperug(g):
    """しましまの敷物。"""
    M = T((*RUG, rooms.Z))
    w, d = 2.5, 1.8
    cs = ('#c9543c', '#f6ead0', '#e0a24c', '#f6ead0', '#4f8f86', '#f6ead0')
    for i in range(12):
        box(M, (-w / 2 + (i + .5) * w / 12, 0, .014), (w / 12 + .002, d, .026), mat(cs[i % 6], .95, var=.12, scale=26, bump=.5), 0)
    fringe(M, w, d, '#f6ead0')


def persian(g):
    """細かな模様を織り込んだ、大きな絨毯。"""
    M = T((*RUG, rooms.Z))
    w, d = 2.7, 1.95
    c = lambda h: mat(h, .95, var=.12, scale=26, bump=.5)
    for i, (q, h) in enumerate(((0, '#7a1f26'), (.1, '#e2c07a'), (.14, '#24365e'), (.36, '#e2c07a'), (.4, '#9a2a2f'))):
        box(M, (0, 0, .012 + .002 * i), (w - 2 * q, d - 2 * q, .024), c(h), 0)
    it = []
    for i in range(18):     # 縁の菱形
        it += [((-w / 2 + .25 + i * (w - .5) / 17, s * (d / 2 - .25), .031), (.085, .085, .006), R(45)) for s in (-1, 1)]
    for i in range(1, 12):
        it += [((s * (w / 2 - .25), -d / 2 + .25 + i * (d - .5) / 12, .031), (.085, .085, .006), R(45)) for s in (-1, 1)]
    boxes(it, c('#e2c07a'), M, 0)
    for r, h, z in ((.5, '#e2c07a', .034), (.46, '#24365e', .036), (.3, '#e2c07a', .038), (.26, '#9a2a2f', .04), (.1, '#f6ead0', .042)):
        o = lathe(M @ kit.Matrix.Diagonal((1.35, 1, 1, 1)), [(0, z)] + [(r, z)], c(h), 8)
    for sx in (-1, 1):      # 四隅の花
        for sy in (-1, 1):
            N = M @ T((sx * .72, sy * .36, .034))
            for i in range(6):
                ball(N @ R(i * 60) @ T((.085, 0, 0)), .05, c('#f0b0a0'), 2, (1, 1, .12))
            ball(N, .05, c('#e2c07a'), 2, (1, 1, .2))
    fringe(M, w, d, '#e9d9b0')


def starrug(g):
    """星座を織り込んだ、夜空の丸い敷物。"""
    M = T((*RUG, rooms.Z))
    c = lambda h, e=0: mat(h, .95, var=.1, scale=26, bump=.5, emit=e)
    gd = mat('#f2c860', .6, emit=.35 + .15 * g)
    r = 1.28
    lathe(M, [(0, .026), (r, .026), (r, 0)], c('#1f2a5a'), 72)
    for q, t in ((r - .05, .022), (r - .16, .01)):
        ring(M @ T((0, 0, .026)), q, t, gd, 72)
    lathe(M, [(0, .029), (r * .62, .029)], c('#33407f'), 60)
    P = M @ T((0, 0, .032))         # 三日月
    a = [math.radians(50 + i * 13) for i in range(21)]
    out, inn = [(.42 * math.cos(q), .42 * math.sin(q), 0) for q in a], [(.1 + .33 * math.cos(q * 1.0), .33 * math.sin(q), 0) for q in a]
    obj(out + inn, [(i, i + 1, 22 + i, 21 + i) for i in range(20)], gd, P)
    grand_star = lambda N, s: obj([(s * (1 if i % 2 == 0 else .42) * math.sin(i * math.pi / 5), s * (1 if i % 2 == 0 else .42) * math.cos(i * math.pi / 5), 0) for i in range(10)], [tuple(range(9, -1, -1))], gd, N)
    grand_star(P @ T((.3, .06, 0)), .15)
    pts = [(.95 * math.cos(q), .95 * math.sin(q)) for q in (.2, .75, 1.25, 1.9, 2.5, 3.1, 3.75, 4.3, 4.95, 5.6)]
    for i, (x, y) in enumerate(pts):
        k = .86 + .14 * (i % 2)
        grand_star(P @ T((x * k, y * k, 0)) @ R(i * 31), .075 + .03 * (i % 3 == 0))
    tube([(x * (.86 + .14 * (i % 2)), y * (.86 + .14 * (i % 2)), 0) for i, (x, y) in enumerate(pts[:4])], .006, gd, P, res=1)
    tube([(x * (.86 + .14 * ((i + 5) % 2)), y * (.86 + .14 * ((i + 5) % 2)), 0) for i, (x, y) in enumerate(pts[5:9])], .006, gd, P, res=1)


def gramophone(g):
    """花びら形のラッパの蓄音機。"""
    M = T((*FLOOR, rooms.Z)) @ R(20)
    wd = wood('#6b3a22', 'x', .35)
    box(M, (0, 0, .42), (.95, .62, .72), wd, .02)
    for s in (-1, 1):
        box(M, (s * .235, -.315, .42), (.42, .02, .58), wood('#8a5230', 'z', .35), .01)
        ball(M @ T((s * .05, -.34, .45)), .022, gold(), 1)
        for y in (-1, 1):
            box(M, (s * .42, y * .25, .04), (.07, .07, .1), wd, .01)
    box(M, (0, 0, .8), (1.02, .69, .05), wd, .015)
    box(M, (0, 0, .9), (.62, .56, .16), wood('#8a5230', 'x', .3), .02)
    cyl(M @ T((0, 0, .98)), .24, 0, .025, mat('#17151a', .2, coat=1), 44)
    cyl(M @ T((0, 0, 1.005)), .08, 0, .006, mat('#c9402f', .5), 28)
    tube([(.0, .3, .92), (.0, .34, 1.2), (-.02, .2, 1.36), (-.04, .1, 1.42)], .035, gold(), M)
    tube([(.1, -.08, 1.03), (.22, .15, 1.06), (.02, .32, 1.1)], .014, gold(), M)
    H = M @ T((-.04, .12, 1.4)) @ R(52, 'X')
    n, v, f = 32, [], []
    prof = [(.04, 0), (.06, .18), (.1, .34), (.19, .5), (.34, .62), (.5, .67)]
    for j, (r, z) in enumerate(prof):
        for i in range(n):
            q = r * (1 + (.09 * abs(math.sin(i * math.pi / 4)) - .04) * (j / 5) ** 2)
            v.append((q * math.cos(2 * math.pi * i / n), q * math.sin(2 * math.pi * i / n), z))
    for j in range(5):
        f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
    obj(v, f, mat('#e6b04e', .28, .6, coat=.5), H, 0, True).modifiers.new('s', 'SOLIDIFY').thickness = .012
    tube([(.32, -.1, .9), (.45, -.1, .9), (.45, -.1, .8)], .014, gold(), M)


def aquarium(g):
    """熱帯魚の泳ぐ、大きな水そう。"""
    M = T((*FLOOR, rooms.Z))
    w, d, h = 1.65, .62, .85
    box(M, (0, 0, .3), (w + .06, d + .06, .58), wood('#4a2c1e', 'x', .35), .02)
    boxes([((-w / 3 + i * w / 3, -d / 2 - .035, .3), (w / 3 - .05, .02, .46)) for i in range(3)], wood('#6b3f26', 'x', .35), M, .008)
    N = M @ T((0, 0, .6))
    box(N, (0, .28, h / 2), (w - .04, .02, h - .04), mat('#1f7fa8', .4, emit=.5 + .1 * g), 0)
    box(N, (0, 0, .05), (w - .03, d - .03, .09), mat('#e6cf9a', .9, var=.2, scale=20), 0)
    for i, (x, y, s, c) in enumerate(((-.6, .05, .2, '#ff8a7a'), (.55, .1, .22, '#b98ae0'), (.2, .12, .13, '#ffb060'))):
        for j in range(5):
            tube([(0, 0, 0), (.1 * math.cos(j * 1.3), .06 * math.sin(j * 1.3), s), (.16 * math.cos(j * 1.3), .08 * math.sin(j * 1.3), s * 1.7)], .028, mat(c, .6, emit=.25), N @ T((x, y, .08)), res=1)
    for x, k in ((-.25, .5), (-.12, .62), (.72, .55), (-.76, .6)):
        tube([(x + .04 * math.sin(i * 1.1), .1, .08 + i * k / 8) for i in range(9)], .022, mat('#4fae6a', .6, emit=.15), N)
    for i, (x, y, z, c, a) in enumerate(((-.45, -.12, .55, '#ffb030', 0), (.1, -.1, .4, '#ff6a4a', 180), (.42, -.14, .62, '#ffe05a', 0), (-.1, -.05, .68, '#5ad0ff', 180), (.62, -.12, .34, '#ff8ac0', 180), (-.62, -.14, .32, '#ffffff', 0))):
        P = N @ T((x, y, z)) @ R(a)
        m = mat(c, .4, emit=.45)
        ball(P, .075, m, 2, (1.35, .45, 1))
        obj([(-.08, 0, 0), (-.18, 0, .075), (-.18, 0, -.075)], [(0, 1, 2)], m, P).modifiers.new('s', 'SOLIDIFY').thickness = .01
        ball(P @ T((.06, -.03, .015)), .013, mat('#1a1414', .3), 1)
    for i in range(9):
        ball(N @ T((-.68 + .03 * (i % 2), -.02, .2 + i * .065)), .016, mat('#eefaff', .2, emit=.6), 1)
    boxes([((sx * w / 2, sy * d / 2, h / 2), (.03, .03, h)) for sx in (-1, 1) for sy in (-1, 1)], mat('#2b2522', .4), N, .004)
    box(N, (0, -d / 2, h / 2), (w - .03, .008, h - .03), glass('#e8fbff'), 0)
    box(N, (w / 2, 0, h / 2), (.008, d - .03, h - .03), glass('#e8fbff'), 0)
    box(N, (0, 0, h + .04), (w + .06, d + .06, .1), wood('#4a2c1e', 'x', .35), .015)
    lamp((*(M @ T((0, -.05, 1.3))).translation,), '#bff0ff', 14, .3)


def grandpiano(g):
    """黒く光るグランドピアノ。"""
    M = T((*FLOOR, rooms.Z)) @ T((-.05, .1, 0))
    bk = mat('#17141a', .38, coat=.25, var=.02)
    gd = gold()
    P = [(-.78, -.45), (.78, -.45), (.78, .1), (.62, .42), (.3, .62), (.05, .9), (-.22, 1.12), (-.55, 1.15), (-.78, .95)]
    prism(P, .62, .88, bk, M, .02)
    prism([(x * .93, y * .95 + .01) for x, y in P], .875, .89, mat('#b98a4a', .35, .3, var=.1), M, 0)
    for i in range(11):
        box(M, (-.66 + i * .105, .3 - .03 * i, .897), (.01, 1.1 - .085 * i, .006), gd, 0)
    L = M @ T((-.78, .3, .9)) @ R(-50, 'Y') @ T((.78, -.3, 0))      # 開けた屋根
    prism([(-.78, -.1), (.78, -.1), (.78, .1), (.62, .42), (.3, .62), (.05, .9), (-.22, 1.12), (-.55, 1.15), (-.78, .95)], 0, .03, bk, L, .008)
    tube([(.62, .05, .9), (.2, .05, 1.98)], .014, gd, M)
    box(M, (0, -.56, .66), (1.56, .26, .07), bk, .015)                 # 鍵盤
    box(M, (0, -.57, .71), (1.36, .2, .03), mat('#fbf6ea', .3), .004)
    boxes([((-.62 + i * .0915, -.53, .735), (.045, .12, .03)) for i in range(14) if i % 7 not in (2, 6)], mat('#17141a', .2), M, .003)
    for s in (-1, 1):
        box(M, (s * .74, -.57, .72), (.09, .26, .12), bk, .015)
    box(M @ T((0, -.38, 1.0)) @ R(-14, 'X'), (0, 0, 0), (.62, .025, .26), bk, .008)
    box(M @ T((0, -.4, 1.0)) @ R(-14, 'X'), (0, 0, .01), (.44, .01, .22), mat('#fffaf0', .8), .002)
    for x, y in ((-.62, -.32), (.62, -.32), (-.4, .85)):
        lathe(M @ T((x, y, 0)), [(0, .06), (.035, .06), (.05, .3), (.075, .62), (0, .62)], bk, 16)
        ball(M @ T((x, y, .035)), .035, gd, 2)
    tube([(0, -.3, .1), (0, -.3, .62)], .02, gd, M)
    B = M @ T((0, -1.05, 0))
    box(B, (0, 0, .46), (.72, .34, .1), mat('#8a2f38', .7), .035)
    boxes([((sx * .3, sy * .12, .2), (.045, .045, .42)) for sx in (-1, 1) for sy in (-1, 1)], bk, B, .008)


# ---- 全問制覇のあとのお楽しみ。6か所に1つずつ。同じ場所のほかの飾りより広くしない（広げると、客の道＝seats.json が変わる）
def balloonsign(g):
    """しま模様の気球をつないだ看板。"""
    M = at(*SIGN)
    cs = ('#e0604a', '#fbf0d8', '#2f8f86', '#fbf0d8', '#e6b04e', '#fbf0d8')
    n, r = 24, .74
    prof = [(.13, 1.62), (.3, 1.82), (.55, 2.12), (.7, 2.42), (.74, 2.66), (.68, 2.94), (.5, 3.18), (.26, 3.32), (.02, 3.37)]
    for k in range(6):          # 縦の布を、6色のくり返しで張る
        v, f = [], []
        for p in range(2):
            b = len(v)
            for a in range(5):
                u = math.radians((k + 6 * p) * 30 + a * 7.5)
                puff = 1 + .035 * math.sin(math.pi * a / 4)
                v += [(q * puff * math.cos(u), q * puff * math.sin(u), z) for q, z in prof]
            m = len(prof)
            f += [(b + a * m + j, b + (a + 1) * m + j, b + (a + 1) * m + j + 1, b + a * m + j + 1) for a in range(4) for j in range(m - 1)]
        obj(v, f, mat(cs[k], .7, emit=.12 * g, var=.05), M, 0, True)
    ring(M @ T((0, 0, 1.64)), .15, .025, gold(), 30)
    ring(M @ T((0, 0, 2.62)), .745, .018, gold(), 60)
    w = mat('#b98a52', .9, var=.2, scale=22, bump=.8)
    for i in range(4):
        a = math.radians(45 + i * 90)
        tube([(.27 * math.cos(a), .27 * math.sin(a), .98), (.14 * math.cos(a), .14 * math.sin(a), 1.64)], .012, mat('#6b4a32', .8), M, res=1)
    box(M, (0, 0, .74), (.52, .52, .5), w, .05)
    boxes([((0, s * .265, .98), (.58, .05, .06)) for s in (-1, 1)] + [((s * .265, 0, .98), (.05, .58, .06)) for s in (-1, 1)], wood('#7a4a2c', 'x'), M, .015)
    ball(M @ T((0, 0, 1.28)), .07, mat('#ffb04a', .4, emit=2 + g), 2, (1, 1, 1.5))
    box(M, (0, 0, .07), (1.1, 1.1, .14), mat('#b9b2a6', .8, var=.08, bump=.2), .03)
    cyl(M, .1, .14, .5, wood(DECK, 'z'), 20)
    N = M @ T((0, -.33, .76))
    box(N, (0, 0, 0), (1.12, .06, .4), wood('#5b3823', 'x'), .03)
    text(N @ T((0, -.045, -.02)), 'Java Café', .25, mat('#ffe9b8', .5, emit=.4 * g), .008)
    for s in (-1, 1):
        bush(M @ T((s * .4, -.36, .12)), .16, (GREEN, FRESH)[s > 0], ['#fff', '#ffd95e'])


def rosearbor(g):
    """つるバラの巻きついた、白いあずまや。"""
    M = at(*SEAT, 90)
    w = mat('#f6f0e2', .5, var=.04)
    boxes([((-.95 + i * .19, 0, .05), (.175, 1.9, .1)) for i in range(11)], wood('#c79a68', 'y', .5), M, .01, .12)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(M, (sx * .92, sy * .8, 1.1), (.09, .09, 2.1), w, .012)
            ball(M @ T((sx * .92, sy * .8, 2.2)), .065, gold(), 2)
    boxes([((0, s * .8, 2.08), (2.0, .08, .09)) for s in (-1, 1)] + [((s * .92, 0, 2.02), (.07, 1.7, .08)) for s in (-1, 1)], w, M, .012)
    for y in (-.8, -.27, .27, .8):      # 弓形の屋根の骨
        tube([(.95 * math.cos(math.radians(a)), y, 2.1 + .5 * math.sin(math.radians(a))) for a in range(0, 181, 12)], .03, w, M)
    for a in range(20, 161, 20):
        box(M, (.95 * math.cos(math.radians(a)), 0, 2.1 + .5 * math.sin(math.radians(a))), (.045, 1.72, .03), w, .006)
    boxes([((-.62 + i * .31, .8, 1.3), (.025, .03, 1.5)) for i in range(5)] + [((0, .8, .7 + i * .3), (1.8, .03, .025)) for i in range(5)], w, M, .004)
    box(M, (0, .5, .46), (1.5, .42, .07), wood('#c79a68', 'x', .5), .015)
    boxes([((s * .66, .5, .26), (.07, .36, .34)) for s in (-1, 1)], w, M, .01)
    for s in (-1, 1):
        box(M @ T((s * .42, .62, .66)) @ R(-16, 'X'), (0, 0, 0), (.36, .12, .33), mat(('#e9a0b0', '#f6ead0')[s > 0], .9, var=.1), .05)
    rose = ('#f08aa4', '#fbd0da', '#e9607e')
    it = [(sx * .92, sy * .8, z) for sx in (-1, 1) for sy in (-1, 1) for z in (.35, .8, 1.25, 1.7)]
    it += [(.97 * math.cos(math.radians(a)), y, 2.14 + .52 * math.sin(math.radians(a))) for y in (-.72, -.1, .5) for a in range(8, 175, 26)]
    it += [(x, .8, 2.02) for x in (-.55, 0, .55)]
    link(bpy.data.objects.new('lf', leaves([((x, y, z), .2 if z > 1.9 else .14) for x, y, z in it], FRESH, .05, 420)), M)
    for x, y, z in it:          # 遠目にもバラと分かるよう、大きめの花を葉の外へ出す
        for j in range(5 if z > 1.9 else 3):
            d = kit.Vector((random.gauss(0, 1), random.gauss(-.5, 1), random.gauss(.5, .8))).normalized() * (.21 if z > 1.9 else .15)
            ball(M @ T((x + d.x, y + d.y, z + d.z)), random.uniform(.045, .07), mat(rose[j % 3], .7), 2, (1, 1, .8))
    lantern(M @ T((0, 0, 2.06)), .55, '#ffd9a0', 2.2)


def carousel(g):
    """木馬が3頭まわる、小さな回転木馬。"""
    M = at(*YARD)
    gd, cr = gold(), mat('#fbf0d8', .5, var=.04)
    lathe(M, [(0, 0), (1.06, 0), (1.08, .05), (1.08, .2), (1.0, .24), (0, .24)], mat('#b5483c', .5, coat=.3), 48)
    ring(M @ T((0, 0, .2)), 1.085, .022, gd, 60)
    lathe(M, [(0, .245), (1.0, .245)], wood('#d3a672', 'x', .5), 48)
    lathe(M, [(0, .24), (.24, .24), (.22, .34), (.18, .5), (.18, 1.6), (.26, 1.75), (0, 1.75)], cr, 28)
    for i in range(6):
        box(M @ R(i * 60) @ T((.185, 0, 1.02)), (0, 0, 0), (.02, .1, .8), mat('#9fd3d8', .15, .4, emit=.1 * g), .01)
    n = 12                      # 縞の屋根
    for i in range(n):
        v = []
        for a in range(4):
            u = math.radians(i * 30 + a * 10)
            v += [(q * math.cos(u), q * math.sin(u), z) for q, z in ((.03, 2.52), (.34, 2.2), (.74, 1.95), (1.1, 1.8), (1.1, 1.66 - .05 * math.sin(math.pi * a / 3)))]
        o = obj(v, [(a * 5 + j, a * 5 + j + 1, a * 5 + j + 6, a * 5 + j + 5) for a in range(3) for j in range(4)], mat(('#d9584a', '#fbf0d8')[i % 2], .7, var=.05), M, 0, True)
        o.modifiers.new('s', 'SOLIDIFY').thickness = .015
        ball(M @ R(i * 30) @ T((1.1, 0, 1.8)), .035, mat('#ffe2a0', .4, emit=2 + 2 * g), 2)
    ring(M @ T((0, 0, 1.8)), 1.1, .022, gd, 60)
    ball(M @ T((0, 0, 2.56)), .07, gd, 2)
    obj([(0, 0, 2.6), (0, 0, 2.9), (.26, 0, 2.8)], [(0, 1, 2)], mat('#2f8f86', .8), M @ R(-45)).modifiers.new('s', 'SOLIDIFY').thickness = .012
    for i, (c, mane, sad, up) in enumerate((('#fbf4e8', '#e6b04e', '#d9584a', .12), ('#f3d9c2', '#8a4f34', '#2f8f86', 0), ('#dfe4f2', '#7a6fb0', '#e6a23c', .06), ('#fbf4e8', '#e88aa0', '#5f7fc0', .1))):
        a = -75 + i * 90
        H = M @ R(a) @ T((.68, 0, .62 + up)) @ R(90) @ S(.9)      # 輪に沿って進む向き
        m, hm, sm = mat(c, .35, coat=.4), mat(mane, .6), mat(sad, .5, coat=.3)
        cyl(M @ R(a) @ T((.68, 0, 0)), .02, .24, 1.75, gd, 12)
        ball(H, .17, m, 3, (1.55, .85, .95))
        tube([(.2, 0, .04), (.3, 0, .2), (.34, 0, .33)], .085, m, H)
        ball(H @ T((.41, 0, .36)) @ R(28, 'Y'), .09, m, 3, (1.55, .85, .9))
        for s in (-1, 1):
            ball(H @ T((.35, s * .045, .47)), .03, m, 2, (.7, .7, 1.8))
            ball(H @ T((.42, s * .07, .385)), .016, mat('#2a1c16', .3), 1)
        for j in range(5):
            ball(H @ T((.17 + .04 * j, 0, .14 + .075 * j)), .055, hm, 2, (1, .7, 1))
        tube([(-.24, 0, .06), (-.36, 0, .02), (-.4, 0, -.14)], .04, hm, H)
        ball(H @ T((0, 0, .1)), .13, sm, 2, (1.15, 1.05, .55))
        for x, k in ((.17, 1), (-.17, -1)):
            for s in (-1, 1):
                tube([(x, s * .07, -.06), (x + .1 * k, s * .075, -.2), (x + (.02 if s > 0 else .12) * k, s * .075, -.33)], .032, m, H)


def astroclock(g):
    """星座の輪がめぐる、大きな天文時計。"""
    F = on_wall(2.2)
    gd, nv = gold(), mat('#1f2c5c', .4, coat=.4, var=.08)
    lit = mat('#ffe6a8', .4, emit=.9 + .4 * g)
    X = F @ R(90, 'X')
    cyl(X, .98, 0, .07, wood('#5b3420', 'x', .4), 72)
    cyl(X, .9, .07, .085, nv, 72)
    for r, t in ((.96, .04), (.9, .018), (.64, .014)):
        ring(X @ T((0, 0, .085)), r, t, gd, 80)
    for i in range(12):         # 外の輪に12の星座
        a = math.radians(i * 30 + 15)
        for j, (u, v) in enumerate(((-.055, .03), (0, -.035), (.06, .02), (.02, .055))[:3 + i % 2]):
            c, s = math.cos(a), math.sin(a)
            ball(F @ T(((.77 + v) * c - u * s, -.095, (.77 + v) * s + u * c)), .017 if j else .024, lit, 1)
        box(F @ T((0, -.09, 0)) @ R(i * 30, 'Y'), (0, 0, .77), (.01, .012, .25), gd, 0)
    cyl(X, .63, .085, .1, mat('#33457f', .4, coat=.4), 60)
    for i in range(12):
        box(F @ T((0, -.105, 0)) @ R(i * 30, 'Y'), (0, 0, .55), (.035 if i % 3 == 0 else .02, .012, .1), gd, .003)
    for r, a, q, c in ((.24, 200, .05, '#e07a5a'), (.36, 65, .07, '#8fd0d8'), (.46, 310, .05, '#d8b0e8')):     # めぐる惑星
        ring(X @ T((0, 0, .102)), r, .006, gd, 50)
        ball(F @ T((r * math.cos(math.radians(a)), -.13, r * math.sin(math.radians(a)))), q, mat(c, .4, emit=.25 * g, coat=.4), 3)
    ball(F @ T((0, -.14, 0)), .12, mat('#ffc24a', .4, emit=1.0 + .5 * g), 3, (1, .6, 1))
    for i in range(8):
        box(F @ T((0, -.11, 0)) @ R(i * 45, 'Y'), (0, 0, .16), (.03, .02, .08), gd, .004)
    for a, l, w in ((-58, .36, .04), (34, .54, .028)):
        box(F @ T((0, -.16, 0)) @ R(a, 'Y'), (0, 0, l / 2), (w, .014, l), mat('#fbf0d8', .4), .004)
    # 三日月。いちばん外の星の輪に載せる（枠の外に丸い玉で付けると、外れた部品に見える）
    L = F @ T((.46 * math.cos(2.3), -.12, .46 * math.sin(2.3))) @ R(-25, 'Y')
    arc = [(.13 * math.cos(q), .13 * math.sin(q)) for q in (math.radians(50 + i * 26) for i in range(11))]
    inner = [(.0585 + .1025 * math.cos(q), .1025 * math.sin(q)) for q in (math.radians(283 - i * 20.6) for i in range(1, 10))]
    prism(arc + inner, -.012, .012, mat('#fbeec2', .4, emit=.3 * g), L @ R(90, 'X'), .003)


def mosaicfloor(g):
    """コーヒー豆とカップの模様を敷きつめた、石のモザイク床。"""
    M = T((*RUG, rooms.Z)) @ kit.Matrix.Diagonal((1.35, 1, 1, 1))
    r = .96
    lathe(M, [(0, .02), (r, .02), (r + .02, 0)], mat('#8a7c6c', .9), 72)
    c = lambda h: mat(h, .3, coat=.5, var=.1)
    tiles = {}
    step = .062
    k = int(r / step) + 1
    for ring_ in range(1, k):
        q = ring_ * step
        n = max(6, round(2 * math.pi * q / step))
        for i in range(n):
            a = 2 * math.pi * (i + .5 * (ring_ % 2)) / n
            x, y = q * math.cos(a), q * math.sin(a)
            if q > r - .075:
                col = '#d9a441'
            elif q > r - .2:
                col = ('#1f4f5c', '#2f8f86')[int(a / (math.pi / 12)) % 2]
            elif q > r - .26:
                col = '#f4e8cc'
            else:               # 中は、斜めに置いた大きな豆
                u, v = (x + y) * .7071, (y - x) * .7071
                bean = (u / .56) ** 2 + (v / .38) ** 2
                if bean < 1:
                    col = '#f0d3a0' if abs(v - .07 * math.sin(u * 7.5)) < .034 else ('#6a3820', '#7d4528', '#5a2e1a')[(i * 7 + ring_ * 3) % 3]
                else:
                    col = ('#f2c48a', '#f6d8a8', '#ecb478')[(i * 5 + ring_) % 3]
            tiles.setdefault(col, []).append(((x, y, .026), (step - .008, step - .008, .016), R(math.degrees(a))))
    for col, it in tiles.items():
        boxes(it, c(col), M, .003, .16)


def bigtree(g):
    """天窓へ枝を広げる、室内の大きな木。まるいベンチで囲む。"""
    M = T((*FLOOR, rooms.Z))
    st, sl = wood('#8a5636', 'z', .5), wood('#c79a68', 'x', .5)
    lathe(M, [(0, 0), (.5, 0), (.54, .04), (.54, .5), (.48, .56), (0, .56)], mat('#e9dfcc', .6, var=.08, bump=.2), 40)
    lathe(M, [(.5, .36), (.7, .36), (.72, .39), (.7, .43), (.5, .43)], sl, 40)
    for i in range(6):
        box(M @ R(i * 60 + 30) @ T((.62, 0, .18)), (0, 0, 0), (.06, .1, .36), st, .01)
    lathe(M, [(0, .57), (.47, .57)], mat('#5a3d2a', .95, var=.2, scale=8, bump=.4), 30)
    for i in range(7):
        bush(M @ R(i * 51) @ T((.36, 0, .5)), .13, (GREEN, FRESH)[i % 2], (['#fff', '#ffe08a'], ['#f49ab0', '#fff'])[i % 2])
    tree(M @ T((0, 0, .5)), .78, FRESH)
    for i in range(9):          # 枝に下げた、小さな灯り
        a = i * 2.4
        x, y, z = .66 * math.cos(a), .66 * math.sin(a), 1.72 + .1 * (i % 4)
        tube([(x * .8, y * .8, z + .5), (x, y, z + .3), (x, y, z + .08)], .006, mat('#4a3426', .8), M, res=1)
        ball(M @ T((x, y, z)), .05, mat('#ffe2a0', .4, emit=2.4 + g), 2)


ITEMS = dict(boardsign=(boardsign, SIGN), cupsign=(cupsign, SIGN), neonsign=(neonsign, SIGN),
             woodbench=(woodbench, SEAT), terrace=(terrace, SEAT), swing=(swing, SEAT),
             flowerbed=(flowerbed, YARD), fountain=(fountain, YARD), doghouse=(doghouse, YARD),
             painting=(painting, BACK, None), cuckoo=(cuckoo, BACK, None), stainedglass=(stainedglass, BACK, None),
             striperug=(striperug, BACK, rooms.Z), persian=(persian, BACK, rooms.Z), starrug=(starrug, BACK, rooms.Z),
             gramophone=(gramophone, FLOOR, rooms.Z), aquarium=(aquarium, FLOOR, rooms.Z), grandpiano=(grandpiano, FLOOR, rooms.Z),
             balloonsign=(balloonsign, SIGN), rosearbor=(rosearbor, SEAT), carousel=(carousel, YARD),
             astroclock=(astroclock, BACK, None), mosaicfloor=(mosaicfloor, BACK, rooms.Z), bigtree=(bigtree, FLOOR, rooms.Z))
INSIDE = [k for k, v in ITEMS.items() if len(v) > 2]        # 店内の明かりで描く物
